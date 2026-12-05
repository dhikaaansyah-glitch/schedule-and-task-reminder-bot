// test/handler.test.js
// Tes untuk fungsi murni di src/handler.js memakai `node --test`.
// Jalankan: npm test   (atau: node --test)

import test from 'node:test';
import assert from 'node:assert/strict';

import dayjs, { TIMEZONE, dayNameID } from '../src/utils/time.js';
import { PANGGILAN, SEMANGAT, KANGEN, CAPE, SAYANG, GOODNIGHT } from '../src/config.js';
import {
  displayTitle,
  evaluateTaskLine,
  extractNumbers,
  parseSelection,
  findTasksByKeyword,
  buildListBody,
  planTaskLines,
  isListCommand,
  isRevisionIntent,
  parseRevision,
  parseSnooze,
  composeNewDate,
  isScheduleIntent,
  isShiftIntent,
  isFileIntent,
  parseStopRepeat,
  processText,
  replies,
} from '../src/handler.js';
import {
  addTask,
  getAllTasks,
  deleteAllTasks,
  addSchedules,
  getAllSchedules,
  deleteAllSchedules,
  getShiftsByUser,
  deleteAllShifts,
  scheduleReminderEnabled,
  db,
} from '../src/database.js';

// Waktu acuan tetap agar hasil tes deterministik (Kamis, 12 Nov 2026, 10:00 WIB).
const REF = dayjs.tz('2026-11-12 10:00', 'YYYY-MM-DD HH:mm', TIMEZONE);

/* ------------------------------------------------------------------ */
/* Parser pilihan nomor / rentang / "semua"                            */
/* ------------------------------------------------------------------ */

test('extractNumbers: "1,3,5"', () => {
  assert.deepEqual(extractNumbers('1,3,5'), [1, 3, 5]);
});

test('extractNumbers: "1 dan 3"', () => {
  assert.deepEqual(extractNumbers('1 dan 3'), [1, 3]);
});

test('extractNumbers: rentang "2-4"', () => {
  assert.deepEqual(extractNumbers('2-4'), [2, 3, 4]);
});

test('parseSelection hapus "1,3,5" -> nomor', () => {
  assert.deepEqual(parseSelection('hapus 1,3,5', 'delete'), {
    type: 'numbers',
    numbers: [1, 3, 5],
  });
});

test('parseSelection hapus "1 dan 3" -> nomor', () => {
  assert.deepEqual(parseSelection('hapus 1 dan 3', 'delete'), {
    type: 'numbers',
    numbers: [1, 3],
  });
});

test('parseSelection hapus "2-4" -> rentang', () => {
  assert.deepEqual(parseSelection('hapus 2-4', 'delete'), {
    type: 'numbers',
    numbers: [2, 3, 4],
  });
});

test('parseSelection hapus "semua" -> semua', () => {
  assert.deepEqual(parseSelection('hapus semua', 'delete'), { type: 'all' });
});

test('parseSelection "semua tugas selesai" -> semua (tanpa konfirmasi)', () => {
  assert.deepEqual(parseSelection('semua tugas selesai', 'complete'), { type: 'all' });
});

test('parseSelection "hapus yang sudah selesai" -> riwayat selesai', () => {
  assert.deepEqual(parseSelection('hapus yang sudah selesai', 'delete'), { type: 'done' });
});

test('parseSelection "hapus semua ipa" -> semua dengan kata kunci', () => {
  assert.deepEqual(parseSelection('hapus semua ipa', 'delete'), {
    type: 'all-keyword',
    keyword: 'ipa',
  });
});

/* ------------------------------------------------------------------ */
/* Pencocokan kata kunci + pembuangan kata pemicu                      */
/* ------------------------------------------------------------------ */

test('"tugas ipa selesai" -> kata kunci "ipa"', () => {
  const sel = parseSelection('tugas ipa selesai', 'complete');
  assert.deepEqual(sel, { type: 'keyword', keyword: 'ipa' });
});

test('kata kunci "ipa" cocok dengan judul "Ipa"', () => {
  const matches = findTasksByKeyword([{ id: 1, title: 'Ipa' }], 'ipa');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, 'Ipa');
});

/* ------------------------------------------------------------------ */
/* Batas panjang judul & pengabaian teks panjang tanpa pemicu          */
/* ------------------------------------------------------------------ */

test('displayTitle: judul panjang dipotong 60 + "…"', () => {
  const long = 'a'.repeat(90);
  const shown = displayTitle(long);
  assert.equal(shown.length, 61);
  assert.equal(shown.endsWith('…'), true);
  assert.equal(shown.slice(0, 60), 'a'.repeat(60));
});

test('displayTitle: judul pendek tidak diubah', () => {
  assert.equal(displayTitle('Ipa'), 'Ipa');
});

test('teks panjang (>150) tanpa kata pemicu tidak dianggap tugas', () => {
  const res = evaluateTaskLine('x'.repeat(200));
  assert.equal(res.ok, false);
  assert.equal(res.error, 'too-long');
});

/* ------------------------------------------------------------------ */
/* buildListBody: data dari database (remind_at berupa string)          */
/* ------------------------------------------------------------------ */

test('buildListBody tidak melempar error untuk data string dari DB', () => {
  // Baris meniru hasil SELECT dari tabel tasks (remind_at = string).
  const rows = [
    { id: 1, user_jid: 'u@s.whatsapp.net', title: 'Ipa', remind_at: '2020-01-01 10:00' },
    { id: 2, user_jid: 'u@s.whatsapp.net', title: 'Matematika', remind_at: '2099-01-01 20:00' },
    { id: 3, user_jid: 'u@s.whatsapp.net', title: 'Bahasa Indo', remind_at: '2099-01-01 09:00' },
  ];

  let body;
  assert.doesNotThrow(() => {
    body = buildListBody(rows, { done: false });
  });

  // Nomor berurutan global, tugas lewat tenggat ditandai (terlewat).
  assert.match(body, /1\. ⚠️ Ipa — 10:00 \(terlewat\)/);
  assert.match(body, /2\. ⏳ Matematika — 20:00/);
  assert.match(body, /3\. ⏳ Bahasa Indo — 09:00/);
  // Dikelompokkan per tanggal.
  assert.match(body, /📅 \*Rabu, 1 Januari 2020\*/);
  assert.match(body, /📅 \*Kamis, 1 Januari 2099\*/);
});

test('buildListBody mode riwayat (done) memakai ikon ✅', () => {
  const rows = [{ id: 1, title: 'Ipa', remind_at: '2020-01-01 10:00' }];
  const body = buildListBody(rows, { done: true });
  assert.match(body, /1\. ✅ Ipa — 10:00/);
});

/* ------------------------------------------------------------------ */
/* Intent revisi deadline / judul (§2)                                 */
/* ------------------------------------------------------------------ */

test('isRevisionIntent mengenali semua kata pemicu revisi', () => {
  for (const kata of ['revisi', 'ubah', 'ganti', 'geser', 'pindah', 'reschedule', 'undur', 'majukan']) {
    assert.equal(isRevisionIntent(`${kata} 2 besok jam 8 pagi`), true, `"${kata}" seharusnya intent revisi`);
  }
  assert.equal(isRevisionIntent('tugas matematika besok jam 8 pagi'), false);
});

test('parseRevision: "revisi 2 besok jam 8 pagi"', () => {
  const p = parseRevision('revisi 2 besok jam 8 pagi', REF);
  assert.deepEqual(p.selector, { type: 'numbers', numbers: [2] });
  assert.equal(p.hasDate, true);
  assert.equal(p.hasHour, true);
  assert.equal(p.date.format('YYYY-MM-DD HH:mm'), '2026-11-13 08:00');
});

test('parseRevision: "geser 2 ke lusa" (hanya tanggal)', () => {
  const p = parseRevision('geser 2 ke lusa', REF);
  assert.deepEqual(p.selector, { type: 'numbers', numbers: [2] });
  assert.equal(p.hasDate, true);
  assert.equal(p.hasHour, false);
  assert.equal(p.date.format('YYYY-MM-DD HH:mm'), '2026-11-14 23:59');
});

test('parseRevision: "pindah 2 jam 10 malam" (hanya jam)', () => {
  const p = parseRevision('pindah 2 jam 10 malam', REF);
  assert.deepEqual(p.selector, { type: 'numbers', numbers: [2] });
  assert.equal(p.hasDate, false);
  assert.equal(p.hasHour, true);
  assert.equal(p.date.format('YYYY-MM-DD HH:mm'), '2026-11-12 22:00');
});

test('parseRevision: "revisi 2 judul jadi Matematika Bab 3"', () => {
  const p = parseRevision('revisi 2 judul jadi Matematika Bab 3', REF);
  assert.deepEqual(p.selector, { type: 'numbers', numbers: [2] });
  assert.equal(p.newTitle, 'Matematika Bab 3');
});

test('parseRevision: "revisi matematika besok jam 8 pagi" (cari via nama)', () => {
  const p = parseRevision('revisi matematika besok jam 8 pagi', REF);
  assert.deepEqual(p.selector, { type: 'keyword', keyword: 'matematika' });
  assert.equal(p.hasDate, true);
  assert.equal(p.hasHour, true);
});

test('composeNewDate: tanggal baru mempertahankan jam lama', () => {
  const p = parseRevision('geser 2 ke lusa', REF);
  const d = composeNewDate('2026-11-13 20:00', p);
  assert.equal(d.format('YYYY-MM-DD HH:mm'), '2026-11-14 20:00');
});

test('composeNewDate: jam baru mempertahankan tanggal lama', () => {
  const p = parseRevision('pindah 2 jam 10 malam', REF);
  const d = composeNewDate('2026-11-13 20:00', p);
  assert.equal(d.format('YYYY-MM-DD HH:mm'), '2026-11-13 22:00');
});

/* ------------------------------------------------------------------ */
/* Perencanaan input multi-baris (§3 b & c)                            */
/* ------------------------------------------------------------------ */

test('planTaskLines: baris "Tugas" saja dilewati diam-diam (tanpa error)', () => {
  const { tasks, errors } = planTaskLines(['Tugas']);
  assert.equal(tasks.length, 0);
  assert.equal(errors.length, 0);
});

test('planTaskLines: baris pemicu di tengah tidak dihitung & tidak error', () => {
  const { tasks, errors } = planTaskLines(['ipa besok jam 6 sore', 'Tugas', 'mtk lusa jam 9 pagi']);
  assert.equal(tasks.length, 2);
  assert.equal(errors.length, 0);
});

test('planTaskLines: baris pertama "Tugas" -> baris berikutnya tugas meski tanpa pemicu', () => {
  const { tasks, errors } = planTaskLines([
    'Tugas',
    '\u2022 LP dewasa rinne, weber, swabach besok jam 7 malam',
    '- ipa lusa jam 9 pagi',
  ]);
  assert.equal(tasks.length, 2);
  assert.equal(errors.length, 0);
  assert.match(tasks[0].title, /LP dewasa rinne, weber, swabach/);
  assert.equal(tasks[1].title, 'Ipa');
});

/* ------------------------------------------------------------------ */
/* isListCommand (§3 e)                                                */
/* ------------------------------------------------------------------ */

test('isListCommand: perintah ringkas -> true', () => {
  assert.equal(isListCommand('list tugas'), true);
  assert.equal(isListCommand('lihat tugas'), true);
});

test('isListCommand: lebih dari 1 baris -> false (chat biasa)', () => {
  assert.equal(isListCommand('list tugas\nipa besok jam 6 sore'), false);
});

test('isListCommand: lebih dari 6 kata -> false (chat biasa)', () => {
  assert.equal(isListCommand('list tugas a b c d e f g'), false);
});

/* ------------------------------------------------------------------ */
/* Fitur baru: snooze (tunda pengingat) - parseSnooze                  */
/* ------------------------------------------------------------------ */

test('parseSnooze: "tunda 30 menit" dihitung dari SEKARANG', () => {
  const r = parseSnooze('tunda 30 menit', REF);
  assert.ok(r);
  assert.equal(r.number, null);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-12 10:30');
});

test('parseSnooze: "tunda 1 jam"', () => {
  const r = parseSnooze('tunda 1 jam', REF);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-12 11:00');
});

test('parseSnooze: "tunda besok"', () => {
  const r = parseSnooze('tunda besok', REF);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-13 10:00');
});

test('parseSnooze: "tunda 2 hari"', () => {
  const r = parseSnooze('tunda 2 hari', REF);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-14 10:00');
});

test('parseSnooze: "ingatkan lagi 15 menit"', () => {
  const r = parseSnooze('ingatkan lagi 15 menit', REF);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-12 10:15');
});

test('parseSnooze: "tunda 2 30 menit" -> nomor tugas 2', () => {
  const r = parseSnooze('tunda 2 30 menit', REF);
  assert.equal(r.number, 2);
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-12 10:30');
});

test('parseSnooze: tanpa kata pemicu tunda -> null', () => {
  assert.equal(parseSnooze('tugas ipa besok jam 6 sore', REF), null);
});

/* ------------------------------------------------------------------ */
/* Persona: SETIAP template balasan memuat salah satu PANGGILAN (§1)   */
/* ------------------------------------------------------------------ */

test('setiap template balasan memuat salah satu panggilan di PANGGILAN', () => {
  const args = {
    menu: [],
    menuTugas: [],
    menuJadwal: [],
    addOk: ['Ipa', 'besok'],
    addMany: [[{ title: 'Ipa', remind_at: '2026-11-13 20:00' }]],
    addRepeat: ['Minum vitamin', 'besok', 'setiap hari'],
    noTime: [],
    noTitle: [],
    past: ['besok'],
    emptyList: [],
    listHeader: [2],
    listFooter: [],
    historyEmpty: [],
    historyHeader: [1],
    doneOne: ['Ipa'],
    doneMany: [['Ipa', 'Mtk']],
    praiseEmpty: [],
    deletedOne: ['Ipa'],
    deletedMany: [['Ipa']],
    confirm: [2],
    cancelled: [],
    reviseOk: ['Ipa', 'from', 'to'],
    reviseTitle: ['Ipa', 'Baru'],
    revisePast: [],
    reviseNoTime: [],
    reviseChoose: [],
    reviseNotFound: ['x'],
    reviseNoNumber: [5, 2],
    reviseMultiple: ['x', 'list'],
    snoozeOk: ['Ipa', 'besok'],
    snoozeChoose: [],
    snoozeNoNumber: [5, 2],
    stat: [{ doneWeek: 3, doneMonth: 8, active: 2, overdue: 0, streak: 2 }],
    shiftSaved: [[{ shift_date: '2026-11-16', shift_type: 'pagi' }], 7],
    shiftList: [[{ shift_date: '2026-11-16', shift_type: 'pagi' }]],
    shiftEmpty: [],
    shiftGuide: [],
    shiftDeleted: [3],
    shiftConfirmDelete: [3],
    shiftChanged: ['Jumat', '🌙 malam'],
    shiftDayEmpty: [],
    scheduleHeader: [6],
    scheduleDayHeader: ['Senin', 2],
    scheduleEmpty: [],
    scheduleGuide: [],
    scheduleSaved: [3],
    scheduleSavedMixed: [2, 1],
    scheduleAllDuplicate: [2],
    scheduleFooter: [],
    scheduleConfirmReplace: [2, 3],
    scheduleConfirmReset: [3],
    scheduleConfirmDay: ['Senin', 2],
    scheduleDeleted: [2],
    scheduleDeletedDay: ['Senin', 2],
    scheduleDeletedAll: [3],
    scheduleNoNumber: ['5', 3],
    scheduleDayEmpty: ['Senin'],
    scheduleReminderOn: [],
    scheduleReminderOff: [],
    schedulePastNote: [],
    stopRepeatOk: ['Ipa'],
    stopRepeatNotRepeat: ['Ipa'],
    stopRepeatChoose: [],
    stopRepeatNoNumber: [5, 2],
    stopRepeatNotFound: ['x'],
    semangat: [],
    kangen: [],
    capek: [],
    sayang: [],
    goodnight: [],
    unknown: [],
    unknownComplete: ['x'],
    unknownDelete: ['x'],
    chooseTask: [],
    noNumber: ['5', 2],
    ambiguous: ['x', 'list', 'action'],
    menuFile: [],
    fileSaved: ['Lp Keperawatan', '1.2 MB'],
    fileReplaced: ['Lp Keperawatan', '1.2 MB'],
    fileNotDocument: [],
    fileBadExt: [],
    fileTooBig: [20],
    fileTooMany: [100],
    fileQuotaFull: [],
    fileSaveFailed: [],
    fileListHeader: [3],
    fileListEmpty: [],
    fileSearchNone: ['lp'],
    fileSearchMany: ['lp', '1. Lp A\n2. Lp B'],
    fileGuide: [],
    fileChooseNumber: [],
    fileNoNumber: [5, 2],
    fileDeleted: ['Lp Keperawatan'],
    fileDeleteConfirm: ['Lp Keperawatan'],
    fileRenameOk: ['Lp Lama', 'Lp Baru'],
    fileMissingOnDisk: ['Lp Keperawatan'],
    fileSent: ['Lp Keperawatan'],
  };

  for (const [name, fn] of Object.entries(replies)) {
    const a = args[name];
    assert.ok(Array.isArray(a), `argumen tes untuk replies.${name} belum didefinisikan`);
    // Jalankan berkali-kali agar semua varian acak ikut teruji.
    for (let i = 0; i < 40; i += 1) {
      const out = String(fn(...a)).toLowerCase();
      const hasPanggilan = PANGGILAN.some((p) => out.includes(p.toLowerCase()));
      assert.ok(hasPanggilan, `replies.${name} tidak memuat panggilan manis`);
      // Bahasa baku/formal dilarang (kata utuh, agar "tanda" tidak ikut tertangkap).
      assert.ok(!/\banda\b/.test(out), `replies.${name} memuat kata "anda"`);
      assert.ok(!/\bmohon\b/.test(out), `replies.${name} memuat kata "mohon"`);
      assert.ok(!/\bsilakan\b/.test(out), `replies.${name} memuat kata "silakan"`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* Intent jadwal mingguan (prioritas sebelum intent tugas)             */
/* ------------------------------------------------------------------ */

test('isScheduleIntent mengenali semua pemicu jadwal', () => {
  for (const t of [
    'jadwal',
    'jadwal minggu ini',
    'lihat jadwal',
    'jadwal besok',
    'jadwal senin',
    'jadwal baru',
    'hapus jadwal 1',
    'reset jadwal',
    'ganti jadwal',
    'pengingat jadwal off',
  ]) {
    assert.equal(isScheduleIntent(t), true, `"${t}" harus intent jadwal`);
  }
  assert.equal(isScheduleIntent('tugas ipa besok jam 6 sore'), false);
});

test('pesan jadwal TIDAK dibuat menjadi tugas (intent jadwal didahulukan)', async () => {
  const jid = 'jadwal-intent@s.whatsapp.net';
  deleteAllTasks(jid);
  deleteAllSchedules(jid);
  try {
    await processText({
      userJid: jid,
      text: 'jadwal baru\nSenin\n07.30 Keperawatan Dasar\n10.00 Anatomi',
      reply: async () => {},
    });

    assert.equal(getAllTasks(jid).length, 0, 'pesan jadwal tidak boleh menjadi tugas');
    assert.equal(getAllSchedules(jid).length, 2, 'jadwal tersimpan sebagai jadwal');
  } finally {
    deleteAllTasks(jid);
    deleteAllSchedules(jid);
  }
});

test('jadwal baru: menunggu konfirmasi lalu mengganti seluruh jadwal lama', async () => {
  const jid = 'jadwal-baru@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [{ day: 1, start: '07:00', title: 'Lama' }]);

    await processText({ userJid: jid, text: 'jadwal baru\nSelasa\n08.00 Baru', reply: async () => {} });
    // Belum dikonfirmasi -> jadwal lama masih utuh.
    assert.deepEqual(getAllSchedules(jid).map((e) => e.title), ['Lama']);

    await processText({ userJid: jid, text: 'ya', reply: async () => {} });
    const all = getAllSchedules(jid);
    assert.equal(all.length, 1, 'seluruh jadwal lama tergantikan');
    assert.equal(all[0].title, 'Baru');
    assert.equal(all[0].day_of_week, 2);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('hapus jadwal senin: hanya menghapus hari itu (setelah konfirmasi)', async () => {
  const jid = 'jadwal-hapus-senin@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '07:00', title: 'Senin A' },
      { day: 2, start: '08:00', title: 'Selasa B' },
    ]);

    await processText({ userJid: jid, text: 'hapus jadwal senin', reply: async () => {} });
    await processText({ userJid: jid, text: 'ya', reply: async () => {} });

    assert.deepEqual(getAllSchedules(jid).map((e) => e.title), ['Selasa B']);
  } finally {
    deleteAllSchedules(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Stop berulang                                                       */
/* ------------------------------------------------------------------ */

test('parseStopRepeat: "stop berulang 2" -> nomor 2', () => {
  assert.deepEqual(parseStopRepeat('stop berulang 2'), { type: 'number', number: 2 });
  assert.deepEqual(parseStopRepeat('hentikan berulang 3'), { type: 'number', number: 3 });
  assert.deepEqual(parseStopRepeat('berhenti ulang 1'), { type: 'number', number: 1 });
});

test('parseStopRepeat: "stop ulang ipa" -> kata kunci, bukan intent -> null', () => {
  const p = parseStopRepeat('stop ulang ipa');
  assert.equal(p.type, 'keyword');
  assert.equal(p.keyword, 'ipa');
  assert.equal(parseStopRepeat('tugas ipa besok jam 6 sore'), null);
});

test('stop berulang: mengosongkan repeat_rule tanpa menghapus tugas', async () => {
  const jid = 'stop-berulang@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    addTask(jid, 'Minum vitamin', '2099-11-20 08:00', 'daily');

    await processText({ userJid: jid, text: 'stop berulang 1', reply: async () => {} });

    const tasks = getAllTasks(jid);
    assert.equal(tasks.length, 1, 'tugas tetap ada (tidak dihapus)');
    assert.equal(tasks[0].title, 'Minum vitamin');
    assert.equal(tasks[0].repeat_rule, null, 'repeat_rule dikosongkan');
  } finally {
    deleteAllTasks(jid);
  }
});

test('stop berulang pada tugas tidak berulang: beri tahu bahwa tugas tidak berulang', async () => {
  const jid = 'stop-nonrepeat@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    addTask(jid, 'Beli galon', '2099-11-20 08:00', null);

    let text;
    await processText({ userJid: jid, text: 'stop berulang 1', reply: async (t) => { text = t; } });

    assert.match(text.toLowerCase(), /berulang/, 'balasan menyebut soal pengulangan');
    const tasks = getAllTasks(jid);
    assert.equal(tasks.length, 1, 'tugas tidak dihapus');
    assert.equal(tasks[0].repeat_rule, null, 'tetap tanpa aturan berulang');
  } finally {
    deleteAllTasks(jid);
  }
});

test('kata "stop" tidak bentrok dengan intent hapus atau selesai', async () => {
  const jid = 'stop-no-conflict@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    addTask(jid, 'Minum vitamin', '2099-11-20 08:00', 'daily');

    let text;
    await processText({ userJid: jid, text: 'stop berulang 1', reply: async (t) => { text = t; } });

    // Diproses sebagai stop berulang (balasan menyebut pengulangan), bukan hapus/selesai.
    assert.match(text.toLowerCase(), /pengulangan/);

    const tasks = getAllTasks(jid);
    assert.equal(tasks.length, 1, 'tidak ikut terhapus');
    assert.equal(Number(tasks[0].is_done), 0, 'tidak ikut ditandai selesai');
    assert.equal(tasks[0].repeat_rule, null, 'pengulangan dihentikan');
  } finally {
    deleteAllTasks(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Alur jadwal mingguan (tambah/ganti/hapus/tampil)                    */
/* ------------------------------------------------------------------ */

test('jadwal + isi menambah ke jadwal lama (tidak mengganti)', async () => {
  const jid = 'jadwal-tambah@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [{ day: 1, start: '07:00', title: 'Lama' }]);

    await processText({ userJid: jid, text: 'jadwal\nRabu\n09.00 Baru', reply: async () => {} });

    const all = getAllSchedules(jid);
    assert.equal(all.length, 2, 'jadwal lama tetap ada dan jadwal baru ditambahkan');
    assert.deepEqual(all.map((e) => e.title).sort(), ['Baru', 'Lama']);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('jadwal baru: "batal" tidak mengubah apa pun', async () => {
  const jid = 'jadwal-batal@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [{ day: 1, start: '07:00', title: 'Lama' }]);

    await processText({ userJid: jid, text: 'jadwal baru\nSelasa\n08.00 Baru', reply: async () => {} });
    await processText({ userJid: jid, text: 'batal', reply: async () => {} });

    assert.deepEqual(getAllSchedules(jid).map((e) => e.title), ['Lama']);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('jadwal baru: konfirmasi kedaluwarsa setelah 2 menit', async (t) => {
  const jid = 'jadwal-expire@s.whatsapp.net';
  deleteAllSchedules(jid);
  addSchedules(jid, [{ day: 1, start: '07:00', title: 'Lama' }]);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    await processText({ userJid: jid, text: 'jadwal baru\nSelasa\n08.00 Baru', reply: async () => {} });
    assert.deepEqual(getAllSchedules(jid).map((e) => e.title), ['Lama']);

    // Lewati 2 menit + 1 detik -> konfirmasi kedaluwarsa.
    t.mock.timers.tick(2 * 60 * 1000 + 1000);
    await processText({ userJid: jid, text: 'ya', reply: async () => {} });

    assert.deepEqual(
      getAllSchedules(jid).map((e) => e.title),
      ['Lama'],
      'konfirmasi kedaluwarsa -> jadwal lama tetap utuh',
    );
  } finally {
    t.mock.timers.reset();
    deleteAllSchedules(jid);
  }
});

test('jadwal kosong: balas panduan format', async () => {
  const jid = 'jadwal-kosong@s.whatsapp.net';
  deleteAllSchedules(jid);

  // Templat panduan memakai sapaan acak (`sapa()`), jadi samakan `Math.random`
  // saat menyusun ekspektasi dan saat memanggil handler agar hasilnya deterministik.
  const origRandom = Math.random;
  Math.random = () => 0;
  try {
    const expected = replies.scheduleEmpty();

    let text;
    await processText({ userJid: jid, text: 'jadwal', reply: async (t) => { text = t; } });

    assert.equal(text, expected, 'balasan harus panduan format jadwal kosong');
  } finally {
    Math.random = origRandom;
    deleteAllSchedules(jid);
  }
});

test('jadwal besok & jadwal senin menampilkan hari yang tepat', async () => {
  const jidBesok = 'jadwal-besok@s.whatsapp.net';
  const jidSenin = 'jadwal-senin@s.whatsapp.net';
  deleteAllSchedules(jidBesok);
  deleteAllSchedules(jidSenin);
  try {
    const tomNum = dayjs().tz(TIMEZONE).add(1, 'day').day() || 7;
    addSchedules(jidBesok, [{ day: tomNum, start: '07:00', title: 'Besok A' }]);
    addSchedules(jidSenin, [{ day: 1, start: '08:00', title: 'Senin A' }]);

    let besokText;
    await processText({ userJid: jidBesok, text: 'jadwal besok', reply: async (t) => { besokText = t; } });
    assert.match(besokText, new RegExp(`Jadwal ${dayNameID(tomNum)}`));
    assert.match(besokText, /Besok A/);

    let seninText;
    await processText({ userJid: jidSenin, text: 'jadwal senin', reply: async (t) => { seninText = t; } });
    assert.match(seninText, /Jadwal Senin/);
    assert.match(seninText, /Senin A/);
  } finally {
    deleteAllSchedules(jidBesok);
    deleteAllSchedules(jidSenin);
  }
});

test('hapus jadwal 3: hanya menghapus nomor 3', async () => {
  const jid = 'jadwal-hapus-nomor@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '07:00', title: 'A' },
      { day: 3, start: '08:00', title: 'B' },
      { day: 5, start: '09:00', title: 'C' },
      { day: 6, start: '10:00', title: 'D' },
    ]);

    await processText({ userJid: jid, text: 'hapus jadwal 3', reply: async () => {} });

    assert.deepEqual(getAllSchedules(jid).map((e) => e.title), ['A', 'B', 'D']);
  } finally {
    deleteAllSchedules(jid);
  }
});

test('reset jadwal (konfirmasi) hanya menyentuh data user itu', async () => {
  const jidA = 'jadwal-reset-a@s.whatsapp.net';
  const jidB = 'jadwal-reset-b@s.whatsapp.net';
  deleteAllSchedules(jidA);
  deleteAllSchedules(jidB);
  try {
    addSchedules(jidA, [
      { day: 1, start: '07:00', title: 'A1' },
      { day: 2, start: '08:00', title: 'A2' },
    ]);
    addSchedules(jidB, [{ day: 3, start: '09:00', title: 'B1' }]);

    await processText({ userJid: jidA, text: 'reset jadwal', reply: async () => {} });
    await processText({ userJid: jidA, text: 'ya', reply: async () => {} });

    assert.equal(getAllSchedules(jidA).length, 0, 'jadwal user A dihapus semua');
    assert.deepEqual(getAllSchedules(jidB).map((e) => e.title), ['B1'], 'jadwal user lain tidak tersentuh');
  } finally {
    deleteAllSchedules(jidA);
    deleteAllSchedules(jidB);
  }
});

test('jadwal: tampilkan entri tanggal tertentu (belum lewat) & entri tanpa jam', async () => {
  const jid = 'jadwal-tampil-tanggal@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '', title: 'SP isos API' },
      { day: 5, start: '07:00', title: 'Kuliah pagi' },
      { day: 5, start: '13:00', title: 'Teori dewasa', specificDate: '2099-10-07' },
      { day: 5, start: '09:00', title: 'Sudah lewat', specificDate: '2000-01-01' },
    ]);

    let text;
    await processText({ userJid: jid, text: 'jadwal', reply: async (t) => { text = t; } });

    assert.match(text, /📌 \*Jadwal tanggal tertentu\*/);
    assert.match(text, /Oktober 2099/);
    assert.match(text, /Teori dewasa/);
    assert.ok(!text.includes('Sudah lewat'), 'entri bertanggal yang sudah lewat tidak ditampilkan');
    assert.match(text, /• SP isos API/, 'entri tanpa jam tampil "• Judul"');
  } finally {
    deleteAllSchedules(jid);
  }
});

test('jadwal baru: catatan manis bila ada tanggal yang sudah lewat', async () => {
  const jid = 'jadwal-catatan-lewat@s.whatsapp.net';
  deleteAllSchedules(jid);

  const origRandom = Math.random;
  Math.random = () => 0;
  try {
    let text;
    await processText({
      userJid: jid,
      text: 'jadwal baru\nSenin 1 Januari 2000\n08.00 Lama',
      reply: async (t) => { text = t; },
    });

    assert.ok(
      text.includes(replies.schedulePastNote()),
      'balasan simpan harus memuat catatan tanggal sudah lewat',
    );
    assert.equal(getAllSchedules(jid).length, 1, 'entri bertanggal tetap tersimpan');
  } finally {
    Math.random = origRandom;
    deleteAllSchedules(jid);
  }
});

test('pengingat jadwal off mematikan & on menyalakan', async () => {
  const jid = 'pengingat-jadwal-test@s.whatsapp.net';
  try {
    await processText({ userJid: jid, text: 'pengingat jadwal off', reply: async () => {} });
    assert.equal(scheduleReminderEnabled(jid), false);

    await processText({ userJid: jid, text: 'pengingat jadwal on', reply: async () => {} });
    assert.equal(scheduleReminderEnabled(jid), true);
  } finally {
    // Bersihkan baris state milik JID uji agar database tidak terpolusi.
    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Menu ringkas & sub-menu                                             */
/* ------------------------------------------------------------------ */

test('menu utama <= 10 baris dan memuat contoh perintah', () => {
  const text = replies.menu();
  assert.ok(text.split('\n').length <= 10, 'menu utama maksimal 10 baris');
  assert.match(text, /tugas ipa besok jam 8 pagi/i);
  assert.match(text, /list tugas/i);
  assert.match(text, /jadwal besok/i);
  assert.match(text, /file lp keperawatan/i);
  assert.match(text, /menu tugas/i);
  assert.match(text, /menu jadwal/i);
  assert.match(text, /menu file/i);
});

test('menu tugas & menu jadwal berjalan; menu jadwal memuat kata "shift"', async () => {
  const jid = 'menu-sub@s.whatsapp.net';

  let tugasText;
  await processText({ userJid: jid, text: 'menu tugas', reply: async (t) => { tugasText = t; } });
  assert.match(tugasText, /tunda/i);
  assert.match(tugasText, /stop berulang/i);
  assert.ok(PANGGILAN.some((p) => tugasText.toLowerCase().includes(p.toLowerCase())));

  let jadwalText;
  await processText({ userJid: jid, text: 'menu jadwal', reply: async (t) => { jadwalText = t; } });
  assert.match(jadwalText, /shift/i);
  assert.ok(PANGGILAN.some((p) => jadwalText.toLowerCase().includes(p.toLowerCase())));

  // Menu file: memandu simpan/cari/daftar + memuat panggilan manis.
  let fileText;
  await processText({ userJid: jid, text: 'menu file', reply: async (t) => { fileText = t; } });
  assert.match(fileText, /simpan/i);
  assert.match(fileText, /daftar file/i);
  assert.ok(PANGGILAN.some((p) => fileText.toLowerCase().includes(p.toLowerCase())));

  // Menu utama juga satu pesan pendek.
  let menuText;
  await processText({ userJid: jid, text: 'menu', reply: async (t) => { menuText = t; } });
  assert.ok(menuText.split('\n').length <= 10);
});

/* ------------------------------------------------------------------ */
/* Daftar pesan manis: jumlah minimal & tanpa duplikat                 */
/* ------------------------------------------------------------------ */

test('daftar pesan manis memenuhi jumlah minimal & tanpa duplikat', () => {
  const lists = { SEMANGAT, KANGEN, CAPE, SAYANG, GOODNIGHT };
  assert.ok(SEMANGAT.length >= 30, 'SEMANGAT minimal 30');
  assert.ok(KANGEN.length >= 25, 'KANGEN minimal 25');
  assert.ok(CAPE.length >= 20, 'CAPE minimal 20');
  assert.ok(SAYANG.length >= 20, 'SAYANG minimal 20');
  assert.ok(GOODNIGHT.length >= 15, 'GOODNIGHT minimal 15');
  for (const [name, list] of Object.entries(lists)) {
    assert.equal(new Set(list).size, list.length, `${name} tidak boleh ada duplikat`);
  }
});

/* ------------------------------------------------------------------ */
/* Perintah pesan manis: balasan dari daftar benar & tidak berulang    */
/* ------------------------------------------------------------------ */

test('perintah manis membalas dari daftar yang benar & tidak ulang dua kali', async () => {
  const cases = [
    ['semangat', SEMANGAT],
    ['capek', CAPE],
    ['kangen', KANGEN],
    ['sayang', SAYANG],
    ['selamat malam', GOODNIGHT],
  ];

  const origRandom = Math.random;
  Math.random = () => 0; // deterministik: varian pertama, lalu dipaksa berpindah
  try {
    let i = 0;
    for (const [cmd, list] of cases) {
      i += 1;
      const jid = `sweet-${i}@s.whatsapp.net`;
      let first;
      let second;
      await processText({ userJid: jid, text: cmd, reply: async (t) => { first = t; } });
      await processText({ userJid: jid, text: cmd, reply: async (t) => { second = t; } });

      assert.ok(list.some((s) => first.includes(s)), `"${cmd}" harus membalas dari daftar yang benar`);
      assert.ok(list.some((s) => second.includes(s)), `"${cmd}" balasan kedua dari daftar yang benar`);
      assert.notEqual(first, second, `"${cmd}" tidak boleh sama dua kali berturut-turut`);
      assert.ok(
        PANGGILAN.some((p) => first.toLowerCase().includes(p.toLowerCase())),
        `"${cmd}" harus memuat panggilan manis`,
      );
    }
  } finally {
    Math.random = origRandom;
  }
});

/* ------------------------------------------------------------------ */
/* Pesan manis tidak merebut intent tugas                              */
/* ------------------------------------------------------------------ */

test('"tugas kangen ibu besok jam 8" tetap dibuat sebagai tugas', async () => {
  const jid = 'tugas-kangen@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    await processText({ userJid: jid, text: 'tugas kangen ibu besok jam 8', reply: async () => {} });
    const tasks = getAllTasks(jid);
    assert.equal(tasks.length, 1, 'harus dibuat sebagai tugas, bukan balasan kangen');
    assert.match(tasks[0].title.toLowerCase(), /kangen/);
  } finally {
    deleteAllTasks(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Intent shift (fitur baru §4)                                        */
/* ------------------------------------------------------------------ */

test('isShiftIntent mengenali pemicu shift, bukan kata lain', () => {
  for (const t of [
    'shift',
    'shift senin pagi',
    'lihat shift',
    'shift minggu ini',
    'shift besok',
    'hapus shift',
    'reset shift',
    'ganti shift jumat malam',
    'tambah shift senin siang',
  ]) {
    assert.equal(isShiftIntent(t), true, `"${t}" harus intent shift`);
  }
  // Hanya awalan kata utuh "shift".
  assert.equal(isShiftIntent('tugas shift malam besok jam 8'), false);
  assert.equal(isShiftIntent('tugas ipa besok jam 6 sore'), false);
  assert.equal(isShiftIntent('shifting'), false);
});

test('"tugas shift malam besok jam 8" tetap dibuat sebagai TUGAS, bukan shift', async () => {
  const jid = 'shift-bukan-tugas@s.whatsapp.net';
  deleteAllTasks(jid);
  deleteAllShifts(jid);
  try {
    await processText({ userJid: jid, text: 'tugas shift malam besok jam 8', reply: async () => {} });
    assert.equal(getAllTasks(jid).length, 1, 'harus jadi tugas');
    assert.equal(getShiftsByUser(jid).length, 0, 'bukan shift');
  } finally {
    deleteAllTasks(jid);
    deleteAllShifts(jid);
  }
});

test('isFileIntent mengenali perintah file, tapi "file" di tengah kalimat tidak', () => {
  for (const t of [
    'file',
    'file lp keperawatan',
    'daftar file',
    'list file',
    'cari file askep',
    'file 2',
    'hapus file 2',
    'hapus file lp keperawatan',
    'ganti file 2 jadi lp baru',
  ]) {
    assert.equal(isFileIntent(t), true, `"${t}" harus intent file`);
  }
  // "file" di tengah kalimat BUKAN intent file.
  assert.equal(isFileIntent('tugas kirim file ke dosen besok jam 8'), false);
  assert.equal(isFileIntent('aku mau simpan file ini dong'), false);
  assert.equal(isFileIntent('profile saya'), false);
});

test('"tugas kirim file ke dosen besok jam 8" tetap dibuat sebagai TUGAS', async () => {
  const jid = 'tugas-file@s.whatsapp.net';
  deleteAllTasks(jid);
  try {
    await processText({
      userJid: jid,
      text: 'tugas kirim file ke dosen besok jam 8',
      reply: async () => {},
    });
    const tasks = getAllTasks(jid);
    assert.equal(tasks.length, 1, 'harus jadi tugas');
    assert.match(tasks[0].title, /kirim file ke dosen/i);
  } finally {
    deleteAllTasks(jid);
  }
});

test('shift set: menyimpan shift & menampilkannya (hapus butuh konfirmasi ya)', async () => {
  const jid = 'shift-set@s.whatsapp.net';
  deleteAllShifts(jid);
  try {
    await processText({
      userJid: jid,
      text: 'shift senin pagi, selasa siang',
      reply: async () => {},
    });
    const rows = getShiftsByUser(jid);
    assert.equal(rows.length, 2, 'dua shift tersimpan');
    assert.deepEqual(rows.map((r) => r.shift_type).sort(), ['pagi', 'siang']);

    let listText;
    await processText({ userJid: jid, text: 'shift', reply: async (t) => { listText = t; } });
    assert.match(listText, /pagi|siang/i, 'daftar shift menampilkan jenis');
    assert.ok(
      PANGGILAN.some((p) => listText.toLowerCase().includes(p.toLowerCase())) ||
        /shift/i.test(listText),
      'balasan shift tetap sopan',
    );

    await processText({ userJid: jid, text: 'hapus shift', reply: async () => {} });
    assert.equal(getShiftsByUser(jid).length, 2, 'belum dikonfirmasi -> masih ada');

    await processText({ userJid: jid, text: 'ya', reply: async () => {} });
    assert.equal(getShiftsByUser(jid).length, 0, 'setelah konfirmasi -> terhapus');
  } finally {
    deleteAllShifts(jid);
  }
});

test('shift: baris tak dikenali tetap disimpan yang valid, dilaporkan manis', async () => {
  const jid = 'shift-sebagian@s.whatsapp.net';
  deleteAllShifts(jid);
  try {
    let text;
    await processText({
      userJid: jid,
      text: 'shift senin pagi, blablabla',
      reply: async (t) => { text = t; },
    });
    assert.equal(getShiftsByUser(jid).length, 1, 'baris valid tetap tersimpan');
    assert.match(text, /blablabla/, 'baris gagal dilaporkan');
  } finally {
    deleteAllShifts(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Perintah lama "pagi on/off" & "ringkasan on/off" (dihapus §1)       */
/* ------------------------------------------------------------------ */

test('perintah lama "pagi off" / "ringkasan off" tidak mengubah apa pun', async () => {
  const jid = 'perintah-lama@s.whatsapp.net';
  deleteAllTasks(jid);
  deleteAllSchedules(jid);
  try {
    await processText({ userJid: jid, text: 'pagi off', reply: async () => {} });
    await processText({ userJid: jid, text: 'ringkasan off', reply: async () => {} });
    await processText({ userJid: jid, text: 'pagi on', reply: async () => {} });
    await processText({ userJid: jid, text: 'ringkasan on', reply: async () => {} });

    assert.equal(getAllTasks(jid).length, 0, 'tidak ada tugas baru');
    assert.equal(getAllSchedules(jid).length, 0, 'tidak ada jadwal baru');
  } finally {
    deleteAllTasks(jid);
    deleteAllSchedules(jid);
    db.prepare('DELETE FROM user_state WHERE user_jid = ?').run(jid);
  }
});

/* ------------------------------------------------------------------ */
/* Nomor urut tampilan jadwal (§3)                                     */
/* ------------------------------------------------------------------ */

test('tampilan "jadwal": nomor urut 1..n tanpa loncat', async () => {
  const jid = 'jadwal-nomor-tampil@s.whatsapp.net';
  deleteAllSchedules(jid);
  try {
    addSchedules(jid, [
      { day: 1, start: '07:00', title: 'A' },
      { day: 2, start: '08:00', title: 'B' },
      { day: 3, start: '09:00', title: 'C' },
    ]);

    let text;
    await processText({ userJid: jid, text: 'jadwal', reply: async (t) => { text = t; } });
    const nums = [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    assert.deepEqual(nums, [1, 2, 3], 'nomor tampilan berurutan tanpa loncat');
  } finally {
    deleteAllSchedules(jid);
  }
});
