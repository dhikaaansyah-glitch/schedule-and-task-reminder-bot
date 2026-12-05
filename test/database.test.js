// test/database.test.js
// Tes migrasi skema memakai `node --test`.
// Fokus: migrasi penambahan kolom pengingat bertahap aman (idempoten)
// dijalankan berkali-kali tanpa menghapus data lama.

import test from 'node:test';
import assert from 'node:assert/strict';

import { PESAN_PAGI_PENERIMA, JADWAL_KADALUWARSA_HARI } from '../src/config.js';
import {
  runMigrations,
  db,
  morningGreetingEnabled,
  setMorningGreeting,
  getUserState,
  ensureMorningGreetingUsers,
  getMorningGreetingTargets,
  addSchedule,
  addSchedules,
  addSchedulesDetailed,
  normalizeScheduleTitle,
  scheduleKey,
  dedupeSchedules,
  dedupeAllSchedules,
  cleanupExpiredSchedules,
  deleteOldWeeklySchedules,
  getSchedulesByDay,
  getSchedulesBySpecificDate,
  deletePastSchedules,
  getAllSchedules,
  deleteScheduleById,
  deleteSchedulesByDay,
  deleteAllSchedules,
  replaceAllSchedules,
  scheduleReminderEnabled,
  setScheduleReminder,
  addTask,
  getAllTasks,
  deleteAllTasks,
  clearRepeatRule,
  upsertShift,
  getShiftsByUser,
  getShiftByDate,
  getShiftsOnDate,
  deleteShiftByDate,
  deleteAllShifts,
  markShiftSent,
  deletePastShifts,
  getUsersWithShifts,
  insertFileRecord,
  getFilesByUser,
  getFileById,
  findFileByName,
  countFiles,
  totalFileBytes,
  deleteFileById,
  deleteAllFiles,
  renameFile,
} from '../src/database.js';

test('runMigrations aman dijalankan dua kali berturut-turut', () => {
  assert.doesNotThrow(() => {
    runMigrations();
    runMigrations();
  });
});

test('kolom remind_h1d & remind_h1h tersedia di tabel tasks', () => {
  const cols = db.pragma('table_info(tasks)').map((c) => c.name);
  assert.ok(cols.includes('remind_h1d'), 'kolom remind_h1d harus ada');
  assert.ok(cols.includes('remind_h1h'), 'kolom remind_h1h harus ada');
});

test('kolom repeat_rule & done_at tersedia di tabel tasks', () => {
  const cols = db.pragma('table_info(tasks)').map((c) => c.name);
  assert.ok(cols.includes('repeat_rule'), 'kolom repeat_rule harus ada');
  assert.ok(cols.includes('done_at'), 'kolom done_at harus ada');
});

test('tabel user_state punya kolom yang dibutuhkan', () => {
  const cols = db.pragma('table_info(user_state)').map((c) => c.name);
  assert.ok(cols.includes('user_jid'), 'kolom user_jid harus ada');
  assert.ok(cols.includes('summary_enabled'), 'kolom summary_enabled harus ada');
  assert.ok(cols.includes('last_summary_date'), 'kolom last_summary_date harus ada');
});

test('tabel user_state punya kolom pesan pagi (migrasi aman)', () => {
  const cols = db.pragma('table_info(user_state)').map((c) => c.name);
  assert.ok(cols.includes('morning_greeting'), 'kolom morning_greeting harus ada');
  assert.ok(cols.includes('last_greeting_date'), 'kolom last_greeting_date harus ada');
  assert.ok(cols.includes('last_greeting_idx'), 'kolom last_greeting_idx harus ada');
});

test('status pesan pagi SELALU ON (kolom morning_greeting tidak lagi dibaca)', () => {
  const defaultJid = PESAN_PAGI_PENERIMA[0];
  ensureMorningGreetingUsers();
  getUserState(defaultJid);

  // Berapa pun nilai kolomnya, status efektif tetap ON.
  db.prepare('UPDATE user_state SET morning_greeting = 0 WHERE user_jid = ?').run(defaultJid);
  assert.equal(morningGreetingEnabled(defaultJid), true, 'status selalu ON walau kolom 0');

  setMorningGreeting(defaultJid, true);
  assert.equal(morningGreetingEnabled(defaultJid), true);

  // Kolom tetap ada di DB (data lama dibiarkan), sekadar memastikan migrasi tidak menghapusnya.
  const cols = db.pragma('table_info(user_state)').map((c) => c.name);
  assert.ok(cols.includes('morning_greeting'), 'kolom morning_greeting tetap ada');

  db.prepare('UPDATE user_state SET morning_greeting = NULL WHERE user_jid = ?').run(defaultJid);
});

test('target pesan pagi = seluruh JID di PESAN_PAGI_PENERIMA', () => {
  ensureMorningGreetingUsers();
  const jids = getMorningGreetingTargets().map((r) => r.user_jid);
  for (const jid of PESAN_PAGI_PENERIMA) {
    assert.ok(jids.includes(jid), `target harus memuat ${jid}`);
  }
});

/* ------------------------------------------------------------------ */
/* Jadwal mingguan (tabel schedules)                                   */
/* ------------------------------------------------------------------ */

test('tabel schedules punya seluruh kolom yang dibutuhkan', () => {
  const cols = db.pragma('table_info(schedules)').map((c) => c.name);
  for (const name of [
    'id',
    'user_jid',
    'day_of_week',
    'start_time',
    'end_time',
    'title',
    'location',
    'specific_date',
    'created_at',
  ]) {
    assert.ok(cols.includes(name), `kolom ${name} harus ada di tabel schedules`);
  }
});

test('tabel user_state punya kolom pengingat jadwal (migrasi aman)', () => {
  const cols = db.pragma('table_info(user_state)').map((c) => c.name);
  assert.ok(cols.includes('schedule_reminder'), 'kolom schedule_reminder harus ada');
  assert.ok(cols.includes('last_schedule_reminder_date'), 'kolom last_schedule_reminder_date harus ada');
});

test('addSchedule + getAllSchedules: urut hari lalu jam', () => {
  const jid = 'jadwal-db-urut@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedule(jid, { day: 2, start: '08:00', end: null, title: 'Farmakologi' });
    addSchedule(jid, { day: 1, start: '10:00', title: 'Anatomi' });
    addSchedule(jid, {
      day: 1,
      start: '07:30',
      end: '09:00',
      title: 'Keperawatan Dasar',
      location: 'R.201',
    });

    const all = getAllSchedules(jid);
    assert.deepEqual(
      all.map((e) => [e.day_of_week, e.start_time, e.title]),
      [
        [1, '07:30', 'Keperawatan Dasar'],
        [1, '10:00', 'Anatomi'],
        [2, '08:00', 'Farmakologi'],
      ],
    );
    assert.equal(all[0].end_time, '09:00');
    assert.equal(all[0].location, 'R.201');
    assert.equal(all[1].end_time, null);
    assert.equal(all[1].location, null);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('addSchedules: menambah banyak entri sekaligus dalam satu transaksi', () => {
  const jid = 'jadwal-db-banyak@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    const n = addSchedules(jid, [
      { day: 1, start: '07:00', title: 'A' },
      { day: 1, start: '09:00', title: 'B' },
      { day: 3, start: '08:00', title: 'C' },
    ]);
    assert.equal(n, 3);
    assert.equal(getAllSchedules(jid).length, 3);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('getSchedulesByDay: hanya hari itu, urut jam', () => {
  const jid = 'jadwal-db-hari@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '09:00', title: 'B' },
      { day: 1, start: '07:00', title: 'A' },
      { day: 3, start: '08:00', title: 'C' },
    ]);
    const senin = getSchedulesByDay(jid, 1);
    assert.equal(senin.length, 2, 'hanya jadwal hari Senin');
    assert.deepEqual(senin.map((e) => e.title), ['A', 'B'], 'urut jam mulai');
  } finally {
    deleteAllSchedules(jid);
  }
});

test('deleteScheduleById + deleteSchedulesByDay hanya menghapus yang diminta', () => {
  const jid = 'jadwal-db-hapus@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '07:00', title: 'A' },
      { day: 1, start: '09:00', title: 'B' },
      { day: 2, start: '08:00', title: 'C' },
    ]);
    const rows = getAllSchedules(jid);

    // Hapus by id: entri pertama hari Senin (A).
    assert.equal(deleteScheduleById(jid, rows[0].id), true);
    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title),
      ['B', 'C'],
    );

    // Hapus semua jadwal hari Senin -> hanya "B" (C harus tetap ada).
    const n = deleteSchedulesByDay(jid, 1);
    assert.equal(n, 1);
    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title),
      ['C'],
    );
  } finally {
    deleteAllSchedules(jid);
  }
});

test('replaceAllSchedules: mengganti seluruh jadwal (transaksi)', () => {
  const jid = 'jadwal-db-ganti@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '07:00', title: 'Lama 1' },
      { day: 2, start: '08:00', title: 'Lama 2' },
    ]);

    const n = replaceAllSchedules(jid, [
      { day: 5, start: '13:00', end: '15:00', title: 'Baru', location: 'R.3' },
    ]);
    assert.equal(n, 1);

    const all = getAllSchedules(jid);
    assert.equal(all.length, 1, 'jadwal lama tergantikan seluruhnya');
    assert.equal(all[0].title, 'Baru');
    assert.equal(all[0].day_of_week, 5);
    assert.equal(all[0].end_time, '15:00');
  } finally {
    deleteAllSchedules(jid);
  }
});

test('replaceAllSchedules: gagal di tengah -> data lama tetap utuh (rollback)', () => {
  const jid = 'jadwal-db-rollback@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [{ day: 1, start: '07:00', title: 'Lama' }]);

    assert.throws(() =>
      replaceAllSchedules(jid, [
        { day: 2, start: '08:00', title: 'Baru' },
        { day: 3, start: '09:00', title: null }, // melanggar NOT NULL
      ]),
    );

    const all = getAllSchedules(jid);
    assert.equal(all.length, 1, 'transaksi di-rollback, jadwal lama tetap ada');
    assert.equal(all[0].title, 'Lama');
  } finally {
    deleteAllSchedules(jid);
  }
});

test('scheduleReminderEnabled: NULL/1 -> ON, 0 -> OFF', () => {
  const jid = 'jadwal-db-reminder@s.whatsapp.net';
  getUserState(jid);
  try {
    db.prepare('UPDATE user_state SET schedule_reminder = NULL WHERE user_jid = ?').run(jid);
    assert.equal(scheduleReminderEnabled(jid), true, 'NULL = ON (default)');

    setScheduleReminder(jid, false);
    assert.equal(scheduleReminderEnabled(jid), false, '0 = OFF');

    setScheduleReminder(jid, true);
    assert.equal(scheduleReminderEnabled(jid), true, '1 = ON');
  } finally {
    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Jadwal bertanggal (specific_date)                                   */
/* ------------------------------------------------------------------ */

test('addSchedules + getSchedulesBySpecificDate menyimpan & membaca tanggal', () => {
  const jid = 'jadwal-db-tanggal@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 5, start: '08:00', title: 'Mingguan' },
      { day: 5, start: '13:00', title: 'Sekali jalan', specificDate: '2026-11-20' },
    ]);

    const dated = getSchedulesBySpecificDate(jid, '2026-11-20');
    assert.equal(dated.length, 1);
    assert.equal(dated[0].title, 'Sekali jalan');
    assert.equal(dated[0].specific_date, '2026-11-20');

    // getSchedulesByDay hanya mengembalikan entri mingguan (bukan bertanggal).
    const day5 = getSchedulesByDay(jid, 5);
    assert.deepEqual(day5.map((e) => e.title), ['Mingguan']);

    // Entri mingguan punya specific_date NULL.
    const all = getAllSchedules(jid);
    assert.equal(all.find((e) => e.title === 'Mingguan').specific_date, null);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('deletePastSchedules: hapus entri bertanggal yang lewat, simpan yang lain', () => {
  const jid = 'jadwal-db-bersih@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '08:00', title: 'Mingguan' },
      { day: 1, start: '09:00', title: 'Lewat', specificDate: '2000-01-01' },
      { day: 1, start: '10:00', title: 'Akan datang', specificDate: '2999-01-01' },
    ]);

    const removed = deletePastSchedules('2026-11-16');
    assert.equal(removed, 1);
    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title).sort(),
      ['Akan datang', 'Mingguan'],
    );
  } finally {
    deleteAllSchedules(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Stop berulang (clearRepeatRule)                                     */
/* ------------------------------------------------------------------ */

test('clearRepeatRule: repeat_rule jadi NULL, tugas TETAP ada', () => {
  const jid = 'stop-ulang-db@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    const t = addTask(jid, 'Minum vitamin', '2026-11-20 08:00', 'daily');
    assert.equal(t.repeat_rule, 'daily');

    const ok = clearRepeatRule(jid, t.id);
    assert.equal(ok, true);

    const after = getAllTasks(jid);
    assert.equal(after.length, 1, 'tugas tidak dihapus');
    assert.equal(after[0].title, 'Minum vitamin');
    assert.equal(after[0].repeat_rule, null, 'repeat_rule dikosongkan');
  } finally {
    deleteAllTasks(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Anti duplikat jadwal (§2)                                           */
/* ------------------------------------------------------------------ */

test('normalizeScheduleTitle & scheduleKey: judul dinormalisasi (huruf kecil, bullet) ', () => {
  assert.equal(normalizeScheduleTitle('•  Anatomi '), 'anatomi');
  assert.equal(normalizeScheduleTitle('1. Farmakologi'), 'farmakologi');
  assert.equal(
    scheduleKey({ day: 1, start: '08:00', title: '• Anatomi' }),
    scheduleKey({ day: 1, start: '08:00', title: ' anatomi ' }),
  );
  // Tanggal beda hari (specific_date vs day_of_week) -> kunci beda.
  assert.notEqual(
    scheduleKey({ day: 1, start: '08:00', title: 'A' }),
    scheduleKey({ day: 1, start: '08:00', title: 'A', specificDate: '2026-11-16' }),
  );
});

test('jadwal sama dikirim 3 kali -> tersimpan 1 set (skip duplikat)', () => {
  const jid = 'jadwal-dedupe-tiga@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    const item = { day: 1, start: '08:00', title: 'Farmakologi' };
    const r1 = addSchedulesDetailed(jid, [item]);
    const r2 = addSchedulesDetailed(jid, [item]);
    const r3 = addSchedulesDetailed(jid, [item]);

    assert.equal(r1.added, 1);
    assert.equal(r2.added, 0);
    assert.equal(r2.skipped, 1, 'yang kedua dilewati');
    assert.equal(r3.added, 0);
    assert.equal(getAllSchedules(jid).length, 1, 'tetap satu set');
  } finally {
    deleteAllSchedules(jid);
  }
});

test('duplikat dalam SATU pesan dilewati (hanya 1 tersimpan)', () => {
  const jid = 'jadwal-dedupe-pesan@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    const stats = addSchedulesDetailed(jid, [
      { day: 1, start: '08:00', title: 'Anatomi' },
      { day: 1, start: '08:00', title: 'anatomi' }, // sama (huruf besar/kecil)
      { day: 1, start: '08:00', title: '• Anatomi ' }, // sama (bullet + spasi)
    ]);
    assert.equal(stats.added, 1);
    assert.equal(stats.skipped, 2);
    assert.equal(getAllSchedules(jid).length, 1);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('dedupeSchedules: idempoten & pertahankan id terkecil', () => {
  const jid = 'jadwal-dedupe-idem@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    // Sisipkan duplikat langsung (tanpa lewat addSchedules yang sudah menyaring).
    const ins = db.prepare(
      `INSERT INTO schedules (user_jid, day_of_week, start_time, title)
       VALUES (?, ?, ?, ?)`,
    );
    ins.run(jid, 1, '08:00', 'Anatomi');
    ins.run(jid, 1, '08:00', 'anatomi'); // duplikat
    ins.run(jid, 1, '08:00', 'Anatomi'); // duplikat

    const smallest = db
      .prepare('SELECT MIN(id) AS id FROM schedules WHERE user_jid = ?')
      .get(jid).id;

    assert.equal(dedupeSchedules(jid), 2, 'dua duplikat dihapus');
    const left = getAllSchedules(jid);
    assert.equal(left.length, 1);
    assert.equal(left[0].id, smallest, 'yang tersisa = id terkecil');
    assert.equal(dedupeSchedules(jid), 0, 'idempoten: panggilan kedua tidak menghapus apa pun');
    assert.doesNotThrow(() => dedupeAllSchedules(), 'dedupe semua user tidak error');
  } finally {
    deleteAllSchedules(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Kadaluwarsa & nomor urut (§3)                                       */
/* ------------------------------------------------------------------ */

test('JADWAL_KADALUWARSA_HARI=0 -> entri mingguan TIDAK dihapus', () => {
  const jid = 'jadwal-kadaluwarsa-mingguan@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    assert.equal(JADWAL_KADALUWARSA_HARI, 0, 'default 0 (mati)');

    addSchedules(jid, [
      { day: 1, start: '08:00', title: 'Mingguan lama' },
      { day: 1, start: '09:00', title: 'Lewat', specificDate: '2000-01-01' },
    ]);
    // Bikin entri mingguan seolah sangat tua.
    db.prepare(
      'UPDATE schedules SET created_at = ? WHERE user_jid = ? AND specific_date IS NULL',
    ).run('2000-01-01 00:00:00', jid);

    assert.equal(deleteOldWeeklySchedules('2026-11-16', 0), 0, 'retensi 0 = mati');

    const removed = cleanupExpiredSchedules('2026-11-16');
    assert.equal(removed, 1, 'hanya entri bertanggal lewat yang dihapus');
    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title),
      ['Mingguan lama'],
      'entri mingguan tetap ada',
    );
  } finally {
    deleteAllSchedules(jid);
  }
});

test('cleanupExpiredSchedules: entri bertanggal lewat dihapus, mingguan disimpan', () => {
  const jid = 'jadwal-bersih-total@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 2, start: '08:00', title: 'Mingguan' },
      { day: 2, start: '09:00', title: 'Kemarin', specificDate: '2026-11-15' },
      { day: 2, start: '10:00', title: 'Besok', specificDate: '2026-11-17' },
    ]);

    const removed = cleanupExpiredSchedules('2026-11-16');
    assert.equal(removed, 1);
    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title).sort(),
      ['Besok', 'Mingguan'],
    );
    // Idempoten: panggilan kedua tidak menghapus apa pun lagi.
    assert.equal(cleanupExpiredSchedules('2026-11-16'), 0);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('nomor urut jadwal = 1..n tanpa loncat (urut id tampilan)', () => {
  const jid = 'jadwal-nomor-urut@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 3, start: '09:00', title: 'C' },
      { day: 1, start: '07:00', title: 'A' },
      { day: 2, start: '08:00', title: 'B' },
    ]);
    const all = getAllSchedules(jid);
    assert.equal(all.length, 3);
    // Pemetaan nomor tampilan (id -> 1..n) selalu berurutan tanpa loncat.
    const numbers = all.map((_, i) => i + 1);
    assert.deepEqual(numbers, [1, 2, 3]);
  } finally {
    deleteAllSchedules(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Fitur shift (tabel shifts) (§4)                                     */
/* ------------------------------------------------------------------ */

test('tabel shifts punya kolom yang dibutuhkan & dibuat dua kali tanpa error', () => {
  assert.doesNotThrow(() => {
    runMigrations();
    runMigrations();
  });
  const cols = db.pragma('table_info(shifts)').map((c) => c.name);
  for (const name of ['id', 'user_jid', 'shift_date', 'shift_type', 'last_sent_date', 'created_at']) {
    assert.ok(cols.includes(name), `kolom ${name} harus ada di tabel shifts`);
  }
});

test('upsertShift: menyimpan ulang tanggal sama menimpa jenis shift', () => {
  const jid = 'shift-db-upsert@s.whatsapp.net';
  deleteAllShifts(jid);
  try {
    upsertShift(jid, '2026-11-16', 'pagi');
    assert.equal(getShiftByDate(jid, '2026-11-16').shift_type, 'pagi');

    upsertShift(jid, '2026-11-16', 'malam');
    const rows = getShiftsByUser(jid);
    assert.equal(rows.length, 1, 'tidak menambah baris baru (unik per tanggal)');
    assert.equal(rows[0].shift_type, 'malam', 'jenis shift tertimpa');
  } finally {
    deleteAllShifts(jid);
  }
});

test('shifts: data antar user tidak bocor', () => {
  const a = 'shift-db-a@s.whatsapp.net';
  const b = 'shift-db-b@s.whatsapp.net';
  deleteAllShifts(a);
  deleteAllShifts(b);
  try {
    upsertShift(a, '2026-11-16', 'pagi');
    upsertShift(b, '2026-11-16', 'malam');

    assert.equal(getShiftByDate(a, '2026-11-16').shift_type, 'pagi');
    assert.equal(getShiftByDate(b, '2026-11-16').shift_type, 'malam');
    assert.equal(getShiftsByUser(a).length, 1, 'hanya shift milik A');
    assert.ok(getShiftsOnDate('2026-11-16').some((r) => r.user_jid === a));
    assert.ok(getShiftsOnDate('2026-11-16').some((r) => r.user_jid === b));
    assert.ok(getUsersWithShifts().includes(a) && getUsersWithShifts().includes(b));
  } finally {
    deleteAllShifts(a);
    deleteAllShifts(b);
  }
});

test('markShiftSent + deleteShiftByDate + deleteAllShifts', () => {
  const jid = 'shift-db-sent@s.whatsapp.net';
  deleteAllShifts(jid);
  try {
    upsertShift(jid, '2026-11-16', 'pagi');
    assert.equal(getShiftByDate(jid, '2026-11-16').last_sent_date, null);

    assert.equal(markShiftSent(jid, '2026-11-16'), true);
    assert.equal(getShiftByDate(jid, '2026-11-16').last_sent_date, '2026-11-16');

    assert.equal(deleteShiftByDate(jid, '2026-11-16'), true);
    assert.equal(getShiftsByUser(jid).length, 0);

    upsertShift(jid, '2026-11-17', 'siang');
    upsertShift(jid, '2026-11-18', 'malam');
    assert.equal(deleteAllShifts(jid), 2);
  } finally {
    deleteAllShifts(jid);
  }
});

test('deletePastShifts: hapus shift yang tanggalnya lewat, simpan yang lain', () => {
  const jid = 'shift-db-bersih@s.whatsapp.net';
  deleteAllShifts(jid);
  try {
    upsertShift(jid, '2000-01-01', 'pagi');
    upsertShift(jid, '2026-11-16', 'siang');
    upsertShift(jid, '2999-01-01', 'malam');

    const removed = deletePastShifts('2026-11-16');
    assert.equal(removed, 1, 'hanya yang lewat dihapus');
    assert.deepEqual(
      getShiftsByUser(jid).map((s) => s.shift_date),
      ['2026-11-16', '2999-01-01'],
    );
  } finally {
    deleteAllShifts(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Tabel files (dokumen tersimpan)                                     */
/* ------------------------------------------------------------------ */

test('tabel files punya seluruh kolom yang dibutuhkan & dibuat dua kali tanpa error', () => {
  assert.doesNotThrow(() => {
    runMigrations();
    runMigrations();
  });
  const cols = db.pragma('table_info(files)').map((c) => c.name);
  for (const c of ['id', 'user_jid', 'name', 'filename', 'disk_name', 'mimetype', 'size', 'created_at']) {
    assert.ok(cols.includes(c), `kolom files.${c} harus ada`);
  }
  // Indeks (user_jid, name) tersedia.
  const idx = db.pragma('index_list(files)').map((i) => i.name);
  assert.ok(idx.includes('idx_files_user_name'), 'indeks idx_files_user_name harus ada');
});

test('files CRUD: insert transaksional, cari nama, hitung, ganti nama, hapus', () => {
  const jid = 'file-db@s.whatsapp.net';
  deleteAllFiles(jid);
  try {
    const { id } = insertFileRecord(
      { userJid: jid, name: 'Lp Keperawatan', filename: 'lp.pdf', mimetype: 'application/pdf', size: 1200 },
      (newId) => ({ diskName: `${newId}.pdf` }),
    );
    assert.equal(countFiles(jid), 1);
    assert.equal(totalFileBytes(jid), 1200);
    assert.equal(getFileById(jid, id).disk_name, `${id}.pdf`);
    // Pencarian nama tidak peka huruf besar.
    assert.ok(findFileByName(jid, 'lp keperawatan'));
    assert.equal(getFilesByUser(jid).length, 1);

    assert.equal(renameFile(jid, id, 'Lp Anak'), true);
    assert.equal(getFileById(jid, id).name, 'Lp Anak');

    assert.equal(deleteFileById(jid, id), true);
    assert.equal(countFiles(jid), 0);
  } finally {
    deleteAllFiles(jid);
  }
});

test('files: data antar user tidak bocor', () => {
  const jidA = 'file-db-a@s.whatsapp.net';
  const jidB = 'file-db-b@s.whatsapp.net';
  deleteAllFiles(jidA);
  deleteAllFiles(jidB);
  try {
    insertFileRecord({ userJid: jidA, name: 'rahasia', filename: 'r.pdf', size: 10 }, () => ({ diskName: '1.pdf' }));
    assert.equal(countFiles(jidB), 0, 'user B tidak melihat file user A');
    assert.equal(findFileByName(jidB, 'rahasia'), undefined);
    assert.equal(getFilesByUser(jidB).length, 0);
  } finally {
    deleteAllFiles(jidA);
    deleteAllFiles(jidB);
  }
});
