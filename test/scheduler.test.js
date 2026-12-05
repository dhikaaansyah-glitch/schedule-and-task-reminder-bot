// test/scheduler.test.js
// Tes logika pengingat bertahap (§4) memakai `node --test`.
// Fokus: fungsi MURNI `dueStages` (menerima waktu acuan + data tugas) dan
// teks pengingat `buildReminderText` yang wajib memuat sapaan mesra.

import test from 'node:test';
import assert from 'node:assert/strict';

import dayjs, { TIMEZONE, dateKey } from '../src/utils/time.js';
import {
  PANGGILAN,
  SELAMAT_PAGI,
  PESAN_PAGI_PENERIMA,
  PESAN_PAGI_AKTIF,
  SHIFT_PAGI,
  SHIFT_SIANG,
  SHIFT_MALAM,
  SHIFT_LIBUR,
  SHIFT_LABEL,
  SHIFT_POLA_MINGGUAN,
} from '../src/config.js';
import {
  dueStages,
  buildReminderText,
  buildSummaryText,
  shouldSendSummary,
  shouldSendMorningGreeting,
  isMorningCatchUpTime,
  pickGreetingIndex,
  runMorningGreetingCheck,
  shouldSendScheduleReminder,
  isScheduleCatchUpTime,
  buildScheduleReminderText,
  runScheduleReminderCheck,
  shiftSendAllowed,
  shiftSendAt,
  buildShiftText,
  runShiftCheck,
  applyShiftPattern,
} from '../src/scheduler.js';
import {
  db,
  getUserState,
  setMorningGreeting,
  setLastSummaryDate,
  addSchedules,
  deleteAllSchedules,
  setScheduleReminder,
  upsertShift,
  getShiftByDate,
  getShiftsByUser,
  getShiftTextIndex,
  setShiftTextIndex,
  deleteAllShifts,
} from '../src/database.js';

// Waktu acuan tetap agar hasil tes deterministik (Kamis, 12 Nov 2026, 10:00 WIB).
const REF = dayjs.tz('2026-11-12 10:00', 'YYYY-MM-DD HH:mm', TIMEZONE);

/** Helper: buat objek tugas meniru baris dari tabel tasks. */
function task(remindAt, over = {}) {
  return {
    id: 1,
    user_jid: 'u@s.whatsapp.net',
    title: 'Ipa',
    remind_at: remindAt,
    is_reminded: 0,
    remind_h1d: 0,
    remind_h1h: 0,
    ...over,
  };
}

/**
 * Jalankan `fn` dengan penerima default (PESAN_PAGI_PENERIMA) dimatikan sementara,
 * lalu pulihkan datanya seperti semula. Mencegah tes mengubah data nyata saat
 * `runMorningGreetingCheck` memproses semua target.
 */
async function withDefaultRecipientsMuted(fn) {
  const snapshots = PESAN_PAGI_PENERIMA.map((jid) => ({
    jid,
    row: db.prepare('SELECT * FROM user_state WHERE user_jid = ?').get(jid) ?? null,
  }));

  for (const { jid } of snapshots) {
    getUserState(jid); // pastikan baris ada
    db.prepare('UPDATE user_state SET morning_greeting = 0 WHERE user_jid = ?').run(jid);
  }

  try {
    return await fn();
  } finally {
    for (const { jid, row } of snapshots) {
      if (row) {
        db.prepare(
          `UPDATE user_state
           SET summary_enabled = ?, last_summary_date = ?, morning_greeting = ?,
               last_greeting_date = ?, last_greeting_idx = ?
           WHERE user_jid = ?`,
        ).run(
          row.summary_enabled,
          row.last_summary_date,
          row.morning_greeting,
          row.last_greeting_date,
          row.last_greeting_idx,
          jid,
        );
      } else {
        db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* dueStages: pemilihan tahap pengingat                                */
/* ------------------------------------------------------------------ */

test('dueStages: sisa 23 jam -> hanya tahap h1d', () => {
  assert.deepEqual(dueStages(task('2026-11-13 09:00'), REF), ['h1d']);
});

test('dueStages: sisa tepat 24 jam -> tetap h1d', () => {
  assert.deepEqual(dueStages(task('2026-11-13 10:00'), REF), ['h1d']);
});

test('dueStages: sisa <= 12 jam -> h1d TIDAK memicu', () => {
  assert.deepEqual(dueStages(task('2026-11-12 21:30'), REF), []);
});

test('dueStages: sisa tepat 12 jam -> h1d TIDAK memicu', () => {
  assert.deepEqual(dueStages(task('2026-11-12 22:00'), REF), []);
});

test('dueStages: sisa 30 menit -> tahap h1h', () => {
  assert.deepEqual(dueStages(task('2026-11-12 10:30'), REF), ['h1h']);
});

test('dueStages: deadline sudah tiba -> tahap utama', () => {
  assert.deepEqual(dueStages(task('2026-11-12 09:00'), REF), ['main']);
});

test('dueStages: penanda yang sudah 1 tidak memicu ulang', () => {
  assert.deepEqual(dueStages(task('2026-11-12 09:00', { is_reminded: 1 }), REF), []);
  assert.deepEqual(dueStages(task('2026-11-13 09:00', { remind_h1d: 1 }), REF), []);
  assert.deepEqual(dueStages(task('2026-11-12 10:30', { remind_h1h: 1 }), REF), []);
});

test('dueStages: task selalu menerima waktu acuan (bisa diuji tanpa DB)', () => {
  // Data tugas "mentah" (string) tetap aman diproses.
  const t = { remind_at: '2026-11-13 09:00', is_reminded: 0, remind_h1d: 0, remind_h1h: 0 };
  assert.deepEqual(dueStages(t, REF), ['h1d']);
});

/* ------------------------------------------------------------------ */
/* buildReminderText: sapaan mesra di tiap tahap (§1 & §4)             */
/* ------------------------------------------------------------------ */

test('buildReminderText memuat salah satu panggilan di PANGGILAN untuk tiap tahap', () => {
  for (const stage of ['main', 'h1d', 'h1h']) {
    for (let i = 0; i < 40; i += 1) {
      const out = buildReminderText(task('2026-11-13 20:00'), stage).toLowerCase();
      const ok = PANGGILAN.some((p) => out.includes(p.toLowerCase()));
      assert.ok(ok, `tahap ${stage} tidak memuat panggilan manis`);
    }
  }
});

test('buildReminderText menyertakan pesan semangat (tidak hanya sapaan)', () => {
  const out = buildReminderText(task('2026-11-13 20:00'), 'main');
  assert.ok(out.split('\n\n').length >= 2, 'pengingat harus punya bagian pesan semangat');
});

/* ------------------------------------------------------------------ */
/* Ringkasan pagi (§3)                                                 */
/* ------------------------------------------------------------------ */

test('buildSummaryText: tidak ada tugas sama sekali -> null (jangan kirim)', () => {
  assert.equal(buildSummaryText([], REF), null);
  assert.equal(buildSummaryText([{ id: 1, title: 'Ipa', remind_at: '2026-11-12 20:00', is_done: 1 }]), null);
});

test('buildSummaryText: tugas hari ini ditampilkan urut jam + jumlah mendatang', () => {
  const rows = [
    { id: 1, title: 'Alfa', remind_at: '2026-11-12 18:00', is_done: 0 },
    { id: 2, title: 'Zeta', remind_at: '2026-11-12 08:00', is_done: 0 },
    { id: 3, title: 'Besok', remind_at: '2026-11-13 09:00', is_done: 0 },
  ];
  const out = buildSummaryText(rows, REF);
  assert.ok(out, 'harus ada ringkasan');
  assert.ok(out.includes('Alfa') && out.includes('Zeta'), 'kedua tugas hari ini tampil');
  // urut jam: Zeta (08:00) sebelum Alfa (18:00), walau alfabet kebalikannya.
  assert.ok(out.indexOf('Zeta') < out.indexOf('Alfa'));
  assert.match(out, /1 tugas mendatang/);
});

test('buildSummaryText: tanpa tugas hari ini -> sebut tugas terdekat', () => {
  const rows = [{ id: 1, title: 'Laporan', remind_at: '2026-11-15 09:00', is_done: 0 }];
  const out = buildSummaryText(rows, REF);
  assert.match(out, /Laporan/);
  assert.match(out, /terdekat/i);
});

test('buildSummaryText memuat salah satu panggilan di PANGGILAN', () => {
  const rows = [{ id: 1, title: 'Ipa', remind_at: '2026-11-12 20:00', is_done: 0 }];
  for (let i = 0; i < 40; i += 1) {
    const out = buildSummaryText(rows, REF).toLowerCase();
    const ok = PANGGILAN.some((p) => out.includes(p.toLowerCase()));
    assert.ok(ok, 'ringkasan pagi tidak memuat panggilan manis');
  }
});

test('shouldSendSummary: cegah kirim ganda di hari yang sama', () => {
  const today = dateKey(REF);
  assert.equal(shouldSendSummary(today, REF), false, 'sudah kirim hari ini -> jangan kirim lagi');
  assert.equal(shouldSendSummary('2026-11-11', REF), true, 'belum kirim hari ini -> boleh kirim');
  assert.equal(shouldSendSummary(null, REF), true, 'belum pernah kirim -> boleh kirim');
});

/* ------------------------------------------------------------------ */
/* Pesan semangat pagi otomatis (masa praktik)                         */
/* ------------------------------------------------------------------ */

test('SELAMAT_PAGI: minimal 12 variasi, tiap variasi memuat kalimat wajib', () => {
  assert.ok(SELAMAT_PAGI.length >= 12, 'butuh minimal 12 variasi pesan pagi');
  for (const variasi of SELAMAT_PAGI) {
    const low = variasi.toLowerCase();
    assert.ok(low.includes('i lovee u moree'), `variasi tidak memuat "i lovee u moree": ${variasi}`);
    assert.ok(low.includes('aku sayang kamuu'), `variasi tidak memuat "aku sayang kamuu": ${variasi}`);
  }
});

test('shouldSendMorningGreeting: cegah ganda hari ini, boleh lagi besok', () => {
  const ref = dayjs.tz('2026-12-01 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
  assert.equal(shouldSendMorningGreeting(dateKey(ref), ref), false, 'sudah kirim hari ini');
  assert.equal(shouldSendMorningGreeting('2026-11-30', ref), true, 'kemarin -> boleh kirim lagi');
  assert.equal(shouldSendMorningGreeting(null, ref), true, 'belum pernah -> boleh kirim');
});

test('isMorningCatchUpTime: jam 09.00 diterima, jam 12.00 ditolak', () => {
  const jam09 = dayjs.tz('2026-12-01 09:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  const jam12 = dayjs.tz('2026-12-01 12:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  const jam05 = dayjs.tz('2026-12-01 05:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  assert.equal(isMorningCatchUpTime(jam09), true, 'jam 09.00 masih boleh catch-up');
  assert.equal(isMorningCatchUpTime(jam12), false, 'jam 12.00 sudah lewat batas');
  assert.equal(isMorningCatchUpTime(jam05), false, 'sebelum jam kirim belum boleh');
});

test('pickGreetingIndex: variasi tidak sama dua hari berturut-turut', () => {
  const count = SELAMAT_PAGI.length;
  for (let last = 0; last < count; last += 1) {
    for (let i = 0; i < 50; i += 1) {
      const idx = pickGreetingIndex(last, count);
      assert.ok(idx >= 0 && idx < count, 'indeks di luar rentang');
      assert.notEqual(idx, last, 'indeks harus berbeda dari hari sebelumnya');
    }
  }
});

test('pesan pagi lama: PESAN_PAGI_AKTIF=false -> tidak kirim apa pun', async () => {
  await withDefaultRecipientsMuted(async () => {
    assert.equal(PESAN_PAGI_AKTIF, false, 'default config harus false');

    const jid = PESAN_PAGI_PENERIMA[0];
    getUserState(jid);
    db.prepare('UPDATE user_state SET last_greeting_date = NULL WHERE user_jid = ?').run(jid);

    const terkirim = [];
    const send = async (targetJid, text) => {
      terkirim.push({ targetJid, text });
    };

    const ref = dayjs.tz('2026-12-01 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    const n = await runMorningGreetingCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });
    assert.equal(n, 0, 'saat false tidak ada yang terkirim');
    assert.equal(terkirim.length, 0, 'tidak ada pesan masuk ke penerima');
    assert.equal(getUserState(jid).last_greeting_date, null, 'penanda tidak diubah');
  });
});

test('pesan pagi: tidak terkirim ganda di hari yang sama, terkirim lagi besok', async () => {
  await withDefaultRecipientsMuted(async () => {
    const jid = PESAN_PAGI_PENERIMA[0];
    getUserState(jid);
    db.prepare('UPDATE user_state SET last_greeting_date = NULL, last_greeting_idx = NULL WHERE user_jid = ?').run(jid);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    // 2026-12-01 = Selasa, 2026-12-02 = Rabu (dua-duanya hari kerja).
    const ref1 = dayjs.tz('2026-12-01 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runMorningGreetingCheck(send, ref1, { minDelayMs: 0, maxDelayMs: 0, aktif: true });
    assert.equal(terkirim.length, 1, 'terkirim sekali di hari pertama');

    await runMorningGreetingCheck(send, ref1, { minDelayMs: 0, maxDelayMs: 0, aktif: true });
    assert.equal(terkirim.length, 1, 'tidak boleh terkirim ganda di hari yang sama');

    await runMorningGreetingCheck(send, ref1.add(1, 'day'), { minDelayMs: 0, maxDelayMs: 0, aktif: true });
    assert.equal(terkirim.length, 2, 'terkirim lagi besok');
    assert.notEqual(terkirim[0], terkirim[1], 'variasi dua hari berturut tidak sama');
  });
});

test('pesan pagi hanya Senin-Jumat (Sabtu/Minggu dilewati)', async () => {
  await withDefaultRecipientsMuted(async () => {
    const jid = PESAN_PAGI_PENERIMA[0];
    getUserState(jid);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    // 2026-12-05 = Sabtu, 2026-12-06 = Minggu.
    const sabtu = dayjs.tz('2026-12-05 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    const minggu = dayjs.tz('2026-12-06 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);

    assert.equal(await runMorningGreetingCheck(send, sabtu, { minDelayMs: 0, maxDelayMs: 0, aktif: true }), 0);
    assert.equal(await runMorningGreetingCheck(send, minggu, { minDelayMs: 0, maxDelayMs: 0, aktif: true }), 0);
    assert.equal(terkirim.length, 0, 'akhir pekan tidak dikirimi');
  });
});

test('pesan pagi memakai penanda tanggal sendiri (tidak menyentuh ringkasan)', async () => {
  await withDefaultRecipientsMuted(async () => {
    const jid = PESAN_PAGI_PENERIMA[0];
    getUserState(jid);
    setLastSummaryDate(jid, '2000-01-01');
    db.prepare('UPDATE user_state SET last_greeting_date = NULL, last_greeting_idx = NULL WHERE user_jid = ?').run(jid);

    // 2026-12-07 = Senin (hari kerja).
    const ref = dayjs.tz('2026-12-07 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runMorningGreetingCheck(async () => {}, ref, { minDelayMs: 0, maxDelayMs: 0, aktif: true });

    const st = getUserState(jid);
    assert.equal(st.last_greeting_date, dateKey(ref), 'pesan pagi menandai tanggalnya sendiri');
    assert.equal(st.last_summary_date, '2000-01-01', 'penanda ringkasan tidak ikut tersentuh');
  });
});

/* ------------------------------------------------------------------ */
/* Pengingat jadwal H-1 (jam 19.00 WIB)                                */
/* ------------------------------------------------------------------ */

/**
 * Jalankan `fn` dengan tabel `schedules` & kolom pengingat jadwal dikosongkan
 * sementara, lalu seluruh data dipulihkan seperti semula. Mencegah
 * `runScheduleReminderCheck` (yang memproses SEMUA user) mengubah data nyata.
 */
async function withCleanSchedules(fn) {
  const scheduleRows = db.prepare('SELECT * FROM schedules').all();
  const stateRows = db
    .prepare('SELECT user_jid, schedule_reminder, last_schedule_reminder_date FROM user_state')
    .all();

  db.prepare('DELETE FROM schedules').run();
  for (const r of stateRows) {
    db.prepare(
      'UPDATE user_state SET schedule_reminder = NULL, last_schedule_reminder_date = NULL WHERE user_jid = ?',
    ).run(r.user_jid);
  }

  try {
    return await fn();
  } finally {
    db.prepare('DELETE FROM schedules').run();
    const ins = db.prepare(
      `INSERT INTO schedules (id, user_jid, day_of_week, start_time, end_time, title, location, specific_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of scheduleRows) {
      ins.run(
        r.id,
        r.user_jid,
        r.day_of_week,
        r.start_time,
        r.end_time,
        r.title,
        r.location,
        r.specific_date,
        r.created_at,
      );
    }
    const upd = db.prepare(
      'UPDATE user_state SET schedule_reminder = ?, last_schedule_reminder_date = ? WHERE user_jid = ?',
    );
    for (const r of stateRows) {
      upd.run(r.schedule_reminder, r.last_schedule_reminder_date, r.user_jid);
    }
  }
}

test('shouldSendScheduleReminder: cegah kirim ganda di hari yang sama', () => {
  const ref = dayjs.tz('2026-12-01 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  assert.equal(shouldSendScheduleReminder(dateKey(ref), ref), false, 'sudah kirim hari ini');
  assert.equal(shouldSendScheduleReminder('2026-11-30', ref), true, 'kemarin -> boleh kirim lagi');
  assert.equal(shouldSendScheduleReminder(null, ref), true, 'belum pernah -> boleh kirim');
});

test('isScheduleCatchUpTime: jam 21.00 diterima, jam 23.30 ditolak', () => {
  const jam21 = dayjs.tz('2026-12-01 21:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  const jam2330 = dayjs.tz('2026-12-01 23:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
  const jam18 = dayjs.tz('2026-12-01 18:00', 'YYYY-MM-DD HH:mm', TIMEZONE);

  assert.equal(isScheduleCatchUpTime(jam21), true, 'jam 21.00 masih boleh catch-up');
  assert.equal(isScheduleCatchUpTime(jam2330), false, 'jam 23.30 sudah lewat batas');
  assert.equal(isScheduleCatchUpTime(jam18), false, 'sebelum jam kirim belum boleh');
});

test('buildScheduleReminderText: besok kosong -> null (jangan kirim)', () => {
  assert.equal(buildScheduleReminderText([], REF), null);
  assert.equal(buildScheduleReminderText(null, REF), null);
});

test('buildScheduleReminderText: header jadwal besok + panggilan manis + urut jam', () => {
  const entries = [
    { day_of_week: 5, start_time: '10:00', end_time: null, title: 'Anatomi', location: null },
    { day_of_week: 5, start_time: '08:00', end_time: '09:00', title: 'Farmakologi', location: 'R.3' },
  ];

  for (let i = 0; i < 40; i += 1) {
    const out = buildScheduleReminderText(entries, REF);
    assert.ok(out, 'harus ada teks pengingat');
    // REF = Kamis 12 Nov 2026 -> besok Jumat 13 November 2026.
    assert.match(out, /Jadwal besok, Jumat, 13 November 2026/);
    const low = out.toLowerCase();
    assert.ok(
      PANGGILAN.some((p) => low.includes(p.toLowerCase())),
      'pengingat jadwal tidak memuat panggilan manis',
    );
  }

  const text = buildScheduleReminderText(entries, REF);
  assert.ok(text.indexOf('08:00') < text.indexOf('10:00'), 'entri diurutkan per jam mulai');
  assert.match(text, /Farmakologi/);
  assert.match(text, /📍R\.3/);
});

test('pengingat jadwal: terkirim sekali, tidak ganda di hari yang sama', async () => {
  await withCleanSchedules(async () => {
    const jid = 'jadwal-h1@s.whatsapp.net';
    getUserState(jid);
    setScheduleReminder(jid, true);
    db.prepare('UPDATE user_state SET last_schedule_reminder_date = NULL WHERE user_jid = ?').run(jid);

    // REF = Kamis 12 Nov 2026 -> besok Jumat (5).
    addSchedules(jid, [{ day: 5, start: '08:00', title: 'Farmakologi' }]);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-12 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runScheduleReminderCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });
    assert.equal(terkirim.length, 1, 'terkirim sekali');
    assert.match(terkirim[0], /Farmakologi/);
    assert.equal(getUserState(jid).last_schedule_reminder_date, dateKey(ref), 'penanda tanggal diset');

    await runScheduleReminderCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });
    assert.equal(terkirim.length, 1, 'tidak boleh terkirim ganda di hari yang sama');

    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  });
});

test('pengingat jadwal: menyertakan entri tanpa jam & entri bertanggal besok', async () => {
  await withCleanSchedules(async () => {
    const jid = 'jadwal-h1-dated@s.whatsapp.net';
    getUserState(jid);
    setScheduleReminder(jid, true);
    db.prepare('UPDATE user_state SET last_schedule_reminder_date = NULL WHERE user_jid = ?').run(jid);

    // REF Kamis 12 Nov 2026 -> besok Jumat 13 Nov 2026 (5).
    addSchedules(jid, [
      { day: 5, start: '08:00', title: 'Farmakologi' },
      { day: 5, start: '', title: 'SP isos API' },
      { day: 5, start: '13:00', title: 'Teori dewasa', specificDate: '2026-11-13' },
    ]);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-12 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runScheduleReminderCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });

    assert.equal(terkirim.length, 1, 'terkirim sekali');
    assert.match(terkirim[0], /Farmakologi/);
    assert.match(terkirim[0], /• SP isos API/, 'entri mingguan tanpa jam ikut disertakan');
    assert.match(terkirim[0], /Teori dewasa/, 'entri specific_date = besok ikut disertakan');

    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  });
});

test('pengingat jadwal: besok tidak ada jadwal -> tidak kirim apa pun', async () => {
  await withCleanSchedules(async () => {
    const jid = 'jadwal-kosong@s.whatsapp.net';
    getUserState(jid);
    setScheduleReminder(jid, true);
    db.prepare('UPDATE user_state SET last_schedule_reminder_date = NULL WHERE user_jid = ?').run(jid);

    // Jadwal hanya hari Sabtu (6); besok Jumat (5) kosong.
    addSchedules(jid, [{ day: 6, start: '08:00', title: 'Sabtu santai' }]);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-12 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runScheduleReminderCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });

    assert.equal(terkirim.length, 0, 'tidak kirim bila besok kosong');
    assert.equal(getUserState(jid).last_schedule_reminder_date, null, 'penanda tidak diset');

    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  });
});

test('pengingat jadwal: dimatikan (off) -> tidak kirim', async () => {
  await withCleanSchedules(async () => {
    const jid = 'jadwal-off@s.whatsapp.net';
    getUserState(jid);
    setScheduleReminder(jid, false);
    db.prepare('UPDATE user_state SET last_schedule_reminder_date = NULL WHERE user_jid = ?').run(jid);

    addSchedules(jid, [{ day: 5, start: '08:00', title: 'Farmakologi' }]);

    const terkirim = [];
    const send = async (targetJid, text) => {
      if (targetJid === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-12 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    await runScheduleReminderCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 });

    assert.equal(terkirim.length, 0, 'pengingat nonaktif -> tidak kirim');

    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  });
});

test('buildScheduleReminderText: baris shift besok ditambahkan bila ada', () => {
  const entries = [
    { day_of_week: 5, start_time: '08:00', end_time: null, title: 'Farmakologi', location: null },
  ];
  const withShift = buildScheduleReminderText(entries, REF, 'pagi');
  assert.match(withShift, /Besok shift pagi/i);
  assert.ok(SHIFT_LABEL.pagi.includes('pagi'));

  for (const type of ['pagi', 'siang', 'malam', 'libur']) {
    const out = buildScheduleReminderText(entries, REF, type);
    assert.ok(out.includes(`Besok shift ${type}`), `baris shift ${type} harus ada`);
  }

  const noShift = buildScheduleReminderText(entries, REF, null);
  assert.equal(/Besok shift/i.test(noShift), false, 'tanpa shift -> tidak ada baris shift');
});

/* ------------------------------------------------------------------ */
/* Pesan shift otomatis (§4)                                           */
/* ------------------------------------------------------------------ */

/**
 * Jalankan `fn` dengan tabel `shifts` dikosongkan sementara, lalu seluruh data
 * dipulihkan. Mencegah tes mengubah data shift nyata saat memproses semua user.
 */
async function withCleanShifts(fn) {
  const rows = db.prepare('SELECT * FROM shifts').all();
  db.prepare('DELETE FROM shifts').run();
  try {
    return await fn();
  } finally {
    db.prepare('DELETE FROM shifts').run();
    const ins = db.prepare(
      `INSERT INTO shifts (id, user_jid, shift_date, shift_type, last_sent_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) {
      ins.run(r.id, r.user_jid, r.shift_date, r.shift_type, r.last_sent_date, r.created_at);
    }
  }
}

test('daftar teks shift: minimal 12 variasi, wajib memuat kedua kalimat, tanpa duplikat', () => {
  const lists = { SHIFT_PAGI, SHIFT_SIANG, SHIFT_MALAM, SHIFT_LIBUR };
  for (const [name, list] of Object.entries(lists)) {
    assert.ok(list.length >= 12, `${name} minimal 12 variasi`);
    assert.equal(new Set(list).size, list.length, `${name} tidak boleh ada variasi duplikat`);
    for (const variasi of list) {
      const low = variasi.toLowerCase();
      assert.ok(low.includes('i lovee u moree'), `${name} tidak memuat "i lovee u moree": ${variasi}`);
      assert.ok(low.includes('aku sayang kamuu'), `${name} tidak memuat "aku sayang kamuu": ${variasi}`);
    }
  }
  // Siang/malam/libur sama sekali tidak memakai kata "pagi".
  for (const list of [SHIFT_SIANG, SHIFT_MALAM, SHIFT_LIBUR]) {
    for (const variasi of list) {
      assert.ok(
        !/\bpagi\b/.test(variasi.toLowerCase()),
        `variasi tidak boleh memakai kata "pagi": ${variasi}`,
      );
    }
  }
});

test('shiftSendAllowed: hormati sakelar aktif & libur', () => {
  assert.equal(shiftSendAllowed('pagi'), true);
  assert.equal(shiftSendAllowed('libur'), true);
  assert.equal(shiftSendAllowed('pagi', { aktif: false }), false);
  assert.equal(shiftSendAllowed('libur', { liburAktif: false }), false);
  assert.equal(shiftSendAllowed('pagi', { liburAktif: false }), true, 'liburAktif tidak pengaruhi pagi');
});

test('shiftSendAt: jam kirim per jenis dari config', () => {
  assert.deepEqual(shiftSendAt('pagi'), { hour: 7, minute: 0 });
  assert.deepEqual(shiftSendAt('siang'), { hour: 14, minute: 0 });
  assert.deepEqual(shiftSendAt('malam'), { hour: 21, minute: 0 });
  assert.deepEqual(shiftSendAt('libur'), { hour: 9, minute: 0 });
});

test('buildShiftText: memilih dari daftar jenis yang benar', () => {
  for (let i = 0; i < 20; i += 1) {
    assert.ok(SHIFT_PAGI.includes(buildShiftText('pagi')));
    assert.ok(SHIFT_SIANG.includes(buildShiftText('siang')));
    assert.ok(SHIFT_MALAM.includes(buildShiftText('malam')));
    assert.ok(SHIFT_LIBUR.includes(buildShiftText('libur')));
  }
});

test('shift: terkirim sekali per tanggal & tidak ganda walau restart', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-kirim@s.whatsapp.net';
    upsertShift(jid, '2026-11-16', 'pagi'); // kirim 07:00

    const terkirim = [];
    const send = async (target, text) => {
      if (target === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-16 07:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 }), 1);
    assert.equal(terkirim.length, 1);
    assert.equal(getShiftByDate(jid, '2026-11-16').last_sent_date, '2026-11-16');

    // Panggilan ulang (simulasi restart / cron menit berikutnya) -> tidak ganda.
    assert.equal(await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 }), 0);
    assert.equal(terkirim.length, 1, 'tidak ganda setelah restart');
  });
});

test('shift: sebelum jam kirim -> tidak dikirim', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-belum@s.whatsapp.net';
    upsertShift(jid, '2026-11-16', 'pagi'); // kirim 07:00

    const terkirim = [];
    const send = async (target, text) => {
      if (target === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-16 06:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0 }), 0);
    assert.equal(terkirim.length, 0);
    assert.equal(getShiftByDate(jid, '2026-11-16').last_sent_date, null);
  });
});

test('shift: catch-up <3 jam diterima, >3 jam ditolak', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-catchup@s.whatsapp.net';
    upsertShift(jid, '2026-11-16', 'pagi'); // 07:00

    const terkirim = [];
    const send = async (target, text) => {
      if (target === jid) terkirim.push(text);
    };

    // 09:00 = 2 jam lewat jam kirim -> masih boleh catch-up.
    const refOk = dayjs.tz('2026-11-16 09:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(await runShiftCheck(send, refOk, { minDelayMs: 0, maxDelayMs: 0 }), 1);
    assert.equal(terkirim.length, 1);

    // Hari lain, 4 jam lewat jam kirim -> dilewati.
    upsertShift(jid, '2026-11-18', 'pagi');
    const refLate = dayjs.tz('2026-11-18 11:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(await runShiftCheck(send, refLate, { minDelayMs: 0, maxDelayMs: 0 }), 0);
    assert.equal(terkirim.length, 1, 'yang lewat 4 jam tidak dikirim');
  });
});

test('shift libur: dihormati sakelar SHIFT_LIBUR_KIRIM', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-libur@s.whatsapp.net';
    upsertShift(jid, '2026-11-16', 'libur'); // kirim 09:00

    const terkirim = [];
    const send = async (target, text) => {
      if (target === jid) terkirim.push(text);
    };
    const ref = dayjs.tz('2026-11-16 09:00', 'YYYY-MM-DD HH:mm', TIMEZONE);

    assert.equal(
      await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0, liburAktif: false }),
      0,
    );
    assert.equal(terkirim.length, 0, 'libur dimatikan -> tidak kirim');

    assert.equal(
      await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0, liburAktif: true }),
      1,
    );
    assert.equal(terkirim.length, 1);
  });
});

test('shift: SHIFT_PESAN_AKTIF=false -> tidak mengirim apa pun', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-off@s.whatsapp.net';
    upsertShift(jid, '2026-11-16', 'pagi');

    const terkirim = [];
    const send = async (target, text) => {
      if (target === jid) terkirim.push(text);
    };

    const ref = dayjs.tz('2026-11-16 07:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(await runShiftCheck(send, ref, { minDelayMs: 0, maxDelayMs: 0, aktif: false }), 0);
    assert.equal(terkirim.length, 0);
    assert.equal(getShiftByDate(jid, '2026-11-16').last_sent_date, null, 'penanda tidak diset');
  });
});

/* ------------------------------------------------------------------ */
/* Pola shift mingguan otomatis & variasi anti-ulang (§2 & §3)         */
/* ------------------------------------------------------------------ */

/** Bersihkan shift + baris state milik JID tes (agar tidak meninggalkan sampah). */
function cleanupShiftJid(jid) {
  db.prepare('DELETE FROM shifts WHERE user_jid = ?').run(jid);
  db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
}

/** Peta tanggal -> jenis shift milik user (biar mudah dibandingkan). */
function shiftMap(userJid) {
  const out = {};
  for (const row of getShiftsByUser(userJid)) out[row.shift_date] = row.shift_type;
  return out;
}

test('applyShiftPattern: mengisi 7 hari dari hari Senin sesuai pola', () => {
  const jid = 'pola-senin@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    // 2026-11-16 = Senin.
    const ref = dayjs.tz('2026-11-16 00:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid] }), 7);
    assert.deepEqual(shiftMap(jid), {
      '2026-11-16': 'pagi', // Senin
      '2026-11-17': 'pagi', // Selasa
      '2026-11-18': 'siang', // Rabu
      '2026-11-19': 'malam', // Kamis
      '2026-11-20': 'libur', // Jumat
      '2026-11-21': 'siang', // Sabtu
      '2026-11-22': 'libur', // Minggu
    });
  } finally {
    cleanupShiftJid(jid);
  }
});

test('applyShiftPattern: mengisi dari hari Minggu (pola membungkus ke depan)', () => {
  const jid = 'pola-minggu@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    // 2026-11-15 = Minggu.
    const ref = dayjs.tz('2026-11-15 08:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
    applyShiftPattern({ now: ref, recipients: [jid] });
    assert.deepEqual(shiftMap(jid), {
      '2026-11-15': 'libur', // Minggu
      '2026-11-16': 'pagi', // Senin
      '2026-11-17': 'pagi', // Selasa
      '2026-11-18': 'siang', // Rabu
      '2026-11-19': 'malam', // Kamis
      '2026-11-20': 'libur', // Jumat
      '2026-11-21': 'siang', // Sabtu
    });
  } finally {
    cleanupShiftJid(jid);
  }
});

test('applyShiftPattern: idempoten & TIDAK menimpa shift manual', () => {
  const jid = 'pola-manual@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    const ref = dayjs.tz('2026-11-16 00:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    // Shift manual pada Rabu (pola aslinya 'siang').
    upsertShift(jid, '2026-11-18', 'malam');

    assert.equal(applyShiftPattern({ now: ref, recipients: [jid] }), 6, 'rabu sudah ada -> 6 terisi');
    assert.equal(getShiftByDate(jid, '2026-11-18').shift_type, 'malam', 'manual menang');
    assert.equal(getShiftsByUser(jid).length, 7);

    // Idempoten: panggilan kedua tidak menambah/ubah apa pun.
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid] }), 0);
    assert.equal(getShiftsByUser(jid).length, 7);
    assert.equal(getShiftByDate(jid, '2026-11-18').shift_type, 'malam');
  } finally {
    cleanupShiftJid(jid);
  }
});

test('applyShiftPattern: penerima kosong / nonaktif / pola tidak valid -> tidak error', () => {
  const jid = 'pola-invalid@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    const ref = dayjs.tz('2026-11-16 00:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    assert.equal(applyShiftPattern({ now: ref, recipients: [] }), 0);
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid], aktif: false }), 0);
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid], pattern: {} }), 0);
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid], pattern: { 1: 'ngawur' } }), 0);
    assert.equal(applyShiftPattern({ now: ref, recipients: [jid], pattern: null }), 0);
    assert.equal(getShiftsByUser(jid).length, 0, 'tidak ada yang diisi');
  } finally {
    cleanupShiftJid(jid);
  }
});

test('applyShiftPattern: SHIFT_LIBUR_KIRIM=false -> hari libur tidak diisi', () => {
  const jid = 'pola-nolibur@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    const ref = dayjs.tz('2026-11-16 00:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    applyShiftPattern({ now: ref, recipients: [jid], liburKirim: false });
    const map = shiftMap(jid);
    assert.equal(Object.values(map).includes('libur'), false, 'tidak ada entri libur');
    assert.equal(map['2026-11-16'], 'pagi');
  } finally {
    cleanupShiftJid(jid);
  }
});

test('applyShiftPattern: pola kustom dipatuhi (bukan hanya default)', () => {
  const jid = 'pola-kustom@s.whatsapp.net';
  cleanupShiftJid(jid);
  try {
    const ref = dayjs.tz('2026-11-16 00:30', 'YYYY-MM-DD HH:mm', TIMEZONE);
    const pattern = { 1: 'malam', 2: 'malam', 3: 'libur', 4: 'pagi' };
    applyShiftPattern({ now: ref, recipients: [jid], pattern });
    const map = shiftMap(jid);
    assert.equal(map['2026-11-16'], 'malam'); // Senin
    assert.equal(map['2026-11-18'], 'libur'); // Rabu
    assert.equal(map['2026-11-19'], 'pagi'); // Kamis
    assert.equal(SHIFT_POLA_MINGGUAN[1], 'pagi', 'default config tetap utuh');
  } finally {
    cleanupShiftJid(jid);
  }
});

test('teks shift: variasi tidak sama dua hari berturut-turut (per user & jenis)', async () => {
  await withCleanShifts(async () => {
    const jid = 'shift-antiulang@s.whatsapp.net';
    cleanupShiftJid(jid);
    try {
      upsertShift(jid, '2026-11-16', 'pagi');
      upsertShift(jid, '2026-11-17', 'pagi');

      const terkirim = [];
      const send = async (target, text) => {
        if (target === jid) terkirim.push(text);
      };

      const d1 = dayjs.tz('2026-11-16 07:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
      const d2 = dayjs.tz('2026-11-17 07:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
      assert.equal(await runShiftCheck(send, d1, { minDelayMs: 0, maxDelayMs: 0 }), 1);
      assert.equal(await runShiftCheck(send, d2, { minDelayMs: 0, maxDelayMs: 0 }), 1);

      assert.equal(terkirim.length, 2);
      assert.notEqual(terkirim[0], terkirim[1], 'variasi hari ke-2 beda dari hari ke-1');
      assert.ok(SHIFT_PAGI.includes(terkirim[0]));
      assert.ok(SHIFT_PAGI.includes(terkirim[1]));
      assert.ok(Number.isInteger(getShiftTextIndex(jid, 'pagi')), 'indeks terakhir tersimpan');
    } finally {
      cleanupShiftJid(jid);
    }
  });
});

test('pickGreetingIndex: selalu beda dari indeks terakhir (dipakai shift juga)', () => {
  for (let last = 0; last < 12; last += 1) {
    const next = pickGreetingIndex(last, 12, () => 0.5);
    assert.notEqual(next, last);
    assert.ok(next >= 0 && next < 12);
  }
});

test('indeks variasi shift: data antar user tidak bocor', () => {
  const a = 'idx-a@s.whatsapp.net';
  const b = 'idx-b@s.whatsapp.net';
  cleanupShiftJid(a);
  cleanupShiftJid(b);
  try {
    setShiftTextIndex(a, 'pagi', 3);
    assert.equal(getShiftTextIndex(a, 'pagi'), 3);
    assert.equal(getShiftTextIndex(b, 'pagi'), null, 'user lain tidak ikut terisi');
    setShiftTextIndex(b, 'pagi', 7);
    assert.equal(getShiftTextIndex(a, 'pagi'), 3, 'user A tidak berubah');
    assert.equal(getShiftTextIndex(b, 'pagi'), 7);
  } finally {
    cleanupShiftJid(a);
    cleanupShiftJid(b);
  }
});


