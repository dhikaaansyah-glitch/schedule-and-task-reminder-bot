// test/parser.test.js
// Tes untuk parseDeadline() memakai `node --test`.
// Jalankan: npm test   (atau: node --test)

import test from 'node:test';
import assert from 'node:assert/strict';

import dayjs, { TIMEZONE } from '../src/utils/time.js';
import {
  parseDeadline,
  parseRepeat,
  parseSchedule,
  parseShift,
  nearestDateForDay,
  sanitizeInput,
  isTriggerOnly,
} from '../src/utils/parser.js';

// Waktu acuan tetap agar hasil tes deterministik (Kamis, 12 Nov 2026, 10:00 WIB).
const REF = dayjs.tz('2026-11-12 10:00', 'YYYY-MM-DD HH:mm', TIMEZONE);

/** Helper: parse lalu kembalikan { title, at: 'YYYY-MM-DD HH:mm' }. */
function parse(text) {
  const result = parseDeadline(text, REF);
  assert.ok(result, `parseDeadline("${text}") seharusnya tidak null`);
  return { title: result.cleanedTitle, at: result.date.format('YYYY-MM-DD HH:mm') };
}

// --- Tiga contoh wajib dari spesifikasi --------------------------------

test('"tugas matematika besok jam 8 malam"', () => {
  const { title, at } = parse('tugas matematika besok jam 8 malam');
  assert.equal(title, 'Matematika');
  // besok = 13 Nov 2026; jam 8 malam = 20:00 WIB
  assert.equal(at, '2026-11-13 20:00');
});

test('"pr fisika 29 september jam 15.00"', () => {
  const { title, at } = parse('pr fisika 29 september jam 15.00');
  assert.equal(title, 'Fisika');
  // tanggal eksplisit tanpa tahun -> tahun berjalan WIB (2026), tetap 29 Sep 15:00
  assert.equal(at, '2026-09-29 15:00');
});

test('"dl laporan lusa"', () => {
  const { title, at } = parse('dl laporan lusa');
  assert.equal(title, 'Laporan');
  // lusa = 2 hari setelah 12 Nov 2026; tanpa jam -> default 23:59
  assert.equal(at, '2026-11-14 23:59');
});

// --- Contoh tambahan (memperkuat aturan parsing) -----------------------

test('"ingatkan beli susu besok jam 8 pagi" -> 08:00', () => {
  const { title, at } = parse('ingatkan beli susu besok jam 8 pagi');
  assert.equal(title, 'Ingatkan beli susu');
  assert.equal(at, '2026-11-13 08:00');
});

test('"pr matematika deadline jumat jam 3 sore" -> Jumat depan 15:00', () => {
  const { title, at } = parse('pr matematika deadline jumat jam 3 sore');
  assert.equal(title, 'Matematika');
  // REF = Kamis 12 Nov 2026 -> Jumat berikutnya = 13 Nov 2026; 3 sore = 15:00
  assert.equal(at, '2026-11-13 15:00');
});

test('"bayar listrik tanggal 20 november jam 15.00"', () => {
  const { title, at } = parse('bayar listrik tanggal 20 november jam 15.00');
  assert.equal(title, 'Bayar listrik');
  assert.equal(at, '2026-11-20 15:00');
});

test('tanpa ekspresi waktu -> null', () => {
  assert.equal(parseDeadline('halo apa kabar', REF), null);
});

// --- Fitur baru: input tanpa kata pemicu & tanggal numerik -------------

test('"keperawatan 1 dl 12 november jam 9 sore" -> "Keperawatan 1" 21:00', () => {
  // REF = 12 Nov 2026 10:00, sehingga 12 Nov 21:00 masih di masa depan.
  const { title, at } = parse('keperawatan 1 dl 12 november jam 9 sore');
  assert.equal(title, 'Keperawatan 1');
  assert.equal(at, '2026-11-12 21:00');
});

test('"ipa besok jam 6 sore" -> "Ipa" besok 18:00', () => {
  const { title, at } = parse('ipa besok jam 6 sore');
  assert.equal(title, 'Ipa');
  assert.equal(at, '2026-11-13 18:00');
});

test('"agama 2 besok jam 7 pagi" (angka bagian judul tetap utuh)', () => {
  const { title, at } = parse('agama 2 besok jam 7 pagi');
  assert.equal(title, 'Agama 2');
  assert.equal(at, '2026-11-13 07:00');
});

test('tanggal numerik "12/12" -> 12 Desember', () => {
  const { title, at } = parse('rapat 12/12 jam 9 pagi');
  assert.equal(title, 'Rapat');
  assert.equal(at, '2026-12-12 09:00');
});

// --- Fitur baru: input multi-baris (tiap baris tugas terpisah) ---------

test('tiga baris diparse menjadi tiga tugas dengan tanggal berbeda', () => {
  const lines = [
    'Tugas Matematika 29 Desember Jam 6 pagi',
    'Tugas Ipa 30 Desember Jam 6 pagi',
    'Tugas Bahasa Indo 25 Desember Jam 9 pagi',
  ];
  const hasil = lines.map((l) => parse(l));

  assert.deepEqual(
    hasil.map((h) => h.title),
    ['Matematika', 'Ipa', 'Bahasa Indo'],
  );
  assert.deepEqual(
    hasil.map((h) => h.at),
    ['2026-12-29 06:00', '2026-12-30 06:00', '2026-12-25 09:00'],
  );
  // semua tanggal memang berbeda
  assert.equal(new Set(hasil.map((h) => h.at)).size, 3);
});

// --- Fitur baru: pembersihan baris input (§3) --------------------------

const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\u2060\uFEFF\u00A0]/;

test('sanitizeInput membuang bullet & karakter tak terlihat', () => {
  // "\u2060" = word joiner (karakter tak terlihat) sesudah bullet.
  const raw = '\u2022 \u2060LP dewasa rinne, weber, swabach dl 13 November jam 19.43';
  const clean = sanitizeInput(raw);

  assert.equal(clean, 'LP dewasa rinne, weber, swabach dl 13 November jam 19.43');
  assert.equal(ZERO_WIDTH_RE.test(clean), false);
  assert.equal(clean.startsWith('•'), false);
});

test('sanitizeInput: koma & "&" dipertahankan, penomoran/emoji dibuang', () => {
  assert.equal(sanitizeInput('1. ✅ LP 5&14, bab 3'), 'LP 5&14, bab 3');
  assert.equal(sanitizeInput('5&14'), '5&14');
});

test('isTriggerOnly: hanya baris kata pemicu yang dianggap pemicu', () => {
  assert.equal(isTriggerOnly('Tugas'), true);
  assert.equal(isTriggerOnly('Tugas:'), true);
  assert.equal(isTriggerOnly('PR:'), true);
  assert.equal(isTriggerOnly('Tugas matematika'), false);
  assert.equal(isTriggerOnly('ipa besok jam 6 sore'), false);
});

test('parseDeadline: baris bullet -> judul bersih + tanggal terjaga', () => {
  const raw = '\u2022 \u2060LP dewasa rinne, weber, swabach dl 13 November jam 19.43';
  const res = parseDeadline(raw, REF);
  assert.ok(res);
  assert.equal(res.cleanedTitle, 'LP dewasa rinne, weber, swabach');
  assert.equal(res.date.format('YYYY-MM-DD HH:mm'), '2026-11-13 19:43');
});

test('parseDeadline: judul "5&14" dengan "&" tetap utuh', () => {
  const { title } = parse('lp 5&14 dl besok jam 9 pagi');
  assert.equal(title, 'Lp 5&14');
});

/* ------------------------------------------------------------------ */
/* Fitur baru: tugas berulang (parseRepeat)                            */
/* ------------------------------------------------------------------ */

test('parseRepeat: "tugas minum vitamin tiap hari jam 8 pagi" -> daily', () => {
  const r = parseRepeat('tugas minum vitamin tiap hari jam 8 pagi', REF);
  assert.ok(r);
  assert.equal(r.rule, 'daily');
  assert.equal(r.cleanedTitle, 'Minum vitamin');
  // 12 Nov 08:00 sudah lewat dari REF (10:00) -> besok 13 Nov 08:00.
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-13 08:00');
});

test('parseRepeat: "senam setiap senin jam 6 pagi" -> weekly (Senin berikutnya)', () => {
  const r = parseRepeat('senam setiap senin jam 6 pagi', REF);
  assert.ok(r);
  assert.equal(r.rule, 'weekly');
  assert.equal(r.cleanedTitle, 'Senam');
  assert.equal(r.dayOfWeek, 1);
  // REF Kamis 12 Nov 2026 -> Senin berikutnya = 16 Nov 2026, 06:00.
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-11-16 06:00');
});

test('parseRepeat: "bayar kos tiap tanggal 5 jam 9 pagi" -> monthly', () => {
  const r = parseRepeat('bayar kos tiap tanggal 5 jam 9 pagi', REF);
  assert.ok(r);
  assert.equal(r.rule, 'monthly');
  assert.equal(r.cleanedTitle, 'Bayar kos');
  assert.equal(r.dayOfMonth, 5);
  // Tanggal 5 Nov sudah lewat dari REF -> bulan berikutnya, 5 Des 2026 09:00.
  assert.equal(r.date.format('YYYY-MM-DD HH:mm'), '2026-12-05 09:00');
});

test('parseRepeat: teks tanpa kata "tiap/setiap/every" -> null', () => {
  assert.equal(parseRepeat('tugas ipa besok jam 6 sore', REF), null);
});

/* ------------------------------------------------------------------ */
/* Fitur baru: jadwal mingguan (parseSchedule)                         */
/* ------------------------------------------------------------------ */

test('parseSchedule: header hari + baris jam (multi-baris)', () => {
  const text = [
    'Senin',
    '07.30 Keperawatan Dasar',
    '10.00 Anatomi',
    'Selasa:',
    '08:00 Farmakologi',
  ].join('\n');

  const { entries, failed } = parseSchedule(text);
  assert.equal(failed.length, 0, 'tidak ada baris gagal');
  assert.deepEqual(entries, [
    { day: 1, start: '07:30', end: null, title: 'Keperawatan Dasar', location: null, specificDate: null },
    { day: 1, start: '10:00', end: null, title: 'Anatomi', location: null, specificDate: null },
    { day: 2, start: '08:00', end: null, title: 'Farmakologi', location: null, specificDate: null },
  ]);
});

test('parseSchedule: rentang jam + lokasi "ruang 3" dan "R.201"', () => {
  const text = [
    'senin',
    '08.00-10.00 Keperawatan Dasar ruang 3',
    '13.00 sampai 15.00 Anatomi R.201',
    '15.00 - 16.00 Biokimia di Lab Sentral',
  ].join('\n');

  const { entries } = parseSchedule(text);
  assert.equal(entries.length, 3);

  assert.equal(entries[0].start, '08:00');
  assert.equal(entries[0].end, '10:00');
  assert.equal(entries[0].title, 'Keperawatan Dasar');
  assert.match(entries[0].location, /3/);

  assert.equal(entries[1].start, '13:00');
  assert.equal(entries[1].end, '15:00');
  assert.equal(entries[1].title, 'Anatomi');
  assert.equal(entries[1].location, 'R.201');

  assert.equal(entries[2].start, '15:00');
  assert.equal(entries[2].end, '16:00');
  assert.equal(entries[2].title, 'Biokimia');
  assert.match(entries[2].location, /Lab Sentral/);
});

test('parseSchedule: format satu baris', () => {
  const a = parseSchedule('jadwal senin 08.00 keperawatan 1');
  assert.deepEqual(a.entries, [
    { day: 1, start: '08:00', end: null, title: 'Keperawatan 1', location: null, specificDate: null },
  ]);

  const b = parseSchedule('senin 08.00-10.00 anatomi ruang 3');
  assert.equal(b.entries.length, 1);
  assert.equal(b.entries[0].day, 1);
  assert.equal(b.entries[0].start, '08:00');
  assert.equal(b.entries[0].end, '10:00');
  assert.equal(b.entries[0].title, 'Anatomi');
  assert.match(b.entries[0].location, /3/);
});

test('parseSchedule: bullet, penomoran, dan karakter tak terlihat dibersihkan', () => {
  const text = [
    'senin',
    '\u2022 07.30 Keperawatan',
    '1. 09.00 Anatomi',
    '\u2060 11.00\uFEFF Farmakologi',
  ].join('\n');

  const { entries } = parseSchedule(text);
  assert.deepEqual(entries.map((e) => e.start), ['07:30', '09:00', '11:00']);
  assert.deepEqual(entries.map((e) => e.title), ['Keperawatan', 'Anatomi', 'Farmakologi']);
});

test('parseSchedule: baris tanpa hari dilaporkan gagal (tidak dicatat)', () => {
  const { entries, failed } = parseSchedule('08.00 Anatomi');
  assert.equal(entries.length, 0);
  assert.equal(failed.length, 1);
  assert.match(failed[0].reason, /hari/i);
});

test('parseSchedule: nama hari singkatan (sen/sel) dikenali', () => {
  const { entries } = parseSchedule('sen 08.00 A\nsel 09.00 B');
  assert.deepEqual(entries.map((e) => e.day), [1, 2]);
});

/* ------------------------------------------------------------------ */
/* Parser jadwal fleksibel (format bebas, tidak menolak baris)         */
/* ------------------------------------------------------------------ */

test('parseSchedule: header hari tanpa jam -> entri tanpa jam, tanpa baris gagal', () => {
  const text = 'jadwal\nSENIN\n• SP isos API\n• hecting\nSELASA\n• pemasangan kateter';
  const { entries, failed } = parseSchedule(text);

  assert.equal(failed.length, 0, 'tidak ada baris gagal');
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((e) => e.day), [1, 1, 2]);
  assert.deepEqual(entries.map((e) => e.start), ['', '', '']);
  assert.deepEqual(entries.map((e) => e.end), [null, null, null]);
  assert.deepEqual(entries.map((e) => e.title), [
    'SP isos API',
    'Hecting',
    'Pemasangan kateter',
  ]);
});

test('parseSchedule: header bertanggal -> specificDate terisi + jam rentang', () => {
  const text = 'Rabu, 7 Oktober 2026\nteori keperawatan dewasa (bu rita) 07.00-08.30';
  const { entries } = parseSchedule(text);

  assert.equal(entries.length, 1);
  const e = entries[0];
  assert.equal(e.day, 3);
  assert.equal(e.start, '07:00');
  assert.equal(e.end, '08:30');
  assert.equal(e.specificDate, '2026-10-07');
  assert.equal(e.title.toLowerCase(), 'teori keperawatan dewasa (bu rita)');
});

test('parseSchedule: jam di tengah baris + judul mempertahankan "klompok 8"', () => {
  const { entries } = parseSchedule(
    'senin\nAlk pak asfal 10.15 - 11.55 ( presentasi klompok 8)',
  );

  assert.equal(entries.length, 1);
  assert.equal(entries[0].start, '10:15');
  assert.equal(entries[0].end, '11:55');
  assert.match(entries[0].title, /klompok 8/);
});

test('parseSchedule: "(13.00 - Selesai)" -> start saja; "pertemuan 4"/"5&6" bukan jam', () => {
  const { entries } = parseSchedule(
    'senin\nKep. Psikiatri bu hana teori + praktikum pertemuan 4, roleplay kel 5&6 (13.00 - Selesai)',
  );

  assert.equal(entries.length, 1);
  assert.equal(entries[0].start, '13:00');
  assert.equal(entries[0].end, null);
  assert.match(entries[0].title, /pertemuan 4/);
  assert.match(entries[0].title, /5&6/);
});

test('parseSchedule: bullet berbeda (•, -) & bold *Senin* dikenali', () => {
  const text = ['*Senin*', '• 07.00 A', '- 08.00 B', '   09.00 C'].join('\n');
  const { entries, failed } = parseSchedule(text);

  assert.equal(failed.length, 0);
  assert.deepEqual(entries.map((e) => e.day), [1, 1, 1]);
  assert.deepEqual(entries.map((e) => e.start), ['07:00', '08:00', '09:00']);
  assert.deepEqual(entries.map((e) => e.title), ['A', 'B', 'C']);
});

test('parseSchedule: variasi header ("hari senin", titik dua, "(16/11)", "17 nov")', () => {
  assert.equal(parseSchedule('Senin:\n08.00 A').entries[0].day, 1);
  assert.equal(parseSchedule('hari senin\n08.00 A').entries[0].day, 1);

  const kurung = parseSchedule('Senin (16/11)\n08.00 A').entries[0];
  assert.equal(kurung.day, 1);
  assert.equal(kurung.specificDate, '2026-11-16');

  const singkat = parseSchedule('Selasa 17 nov\n08.00 A').entries[0];
  assert.equal(singkat.day, 2);
  assert.equal(singkat.specificDate, '2026-11-17');
});

test('parseSchedule: baris berhari tapi panjang (>6 kata) bukan header', () => {
  const { entries, failed } = parseSchedule(
    'senin aku pergi ke kampus lalu belajar bersama teman-teman',
  );
  assert.equal(entries.length, 0);
  assert.equal(failed.length, 1, 'baris sebelum header apa pun dilaporkan tidak dicatat');
});

/* ------------------------------------------------------------------ */
/* Fitur baru: shift otomatis (parseShift / nearestDateForDay)         */
/* ------------------------------------------------------------------ */

test('parseShift: 7 hari dengan pemisah koma -> tanggal terdekat dari hari ini', () => {
  const text =
    'shift senin pagi, selasa siang, rabu siang, kamis malam, jumat libur, sabtu pagi, minggu off';
  const { entries, failed } = parseShift(text, REF);
  assert.equal(failed.length, 0, 'tidak ada baris gagal');
  // REF = Kamis 12 Nov 2026:
  // Senin 16, Selasa 17, Rabu 18, Kamis 12 (hari ini), Jumat 13, Sabtu 14, Minggu 15.
  assert.deepEqual(entries, [
    { day: 1, type: 'pagi', date: '2026-11-16' },
    { day: 2, type: 'siang', date: '2026-11-17' },
    { day: 3, type: 'siang', date: '2026-11-18' },
    { day: 4, type: 'malam', date: '2026-11-12' },
    { day: 5, type: 'libur', date: '2026-11-13' },
    { day: 6, type: 'pagi', date: '2026-11-14' },
    { day: 7, type: 'libur', date: '2026-11-15' },
  ]);
});

test('parseShift: pemisah baris baru && titik koma diproses', () => {
  const baris = parseShift('senin pagi\nselasa off', REF);
  assert.deepEqual(
    baris.entries.map((e) => [e.day, e.type]),
    [
      [1, 'pagi'],
      [2, 'libur'],
    ],
  );

  const titikKoma = parseShift('senin pagi; selasa siang', REF);
  assert.deepEqual(
    titikKoma.entries.map((e) => e.type),
    ['pagi', 'siang'],
  );
});

test('parseShift: sinonim sore = siang, off = libur', () => {
  const { entries } = parseShift('senin sore, selasa off', REF);
  assert.equal(entries[0].type, 'siang');
  assert.equal(entries[1].type, 'libur');
});

test('parseShift: singkatan hari (sen/sel/rab/kam/jum/sab/min) dikenali', () => {
  const { entries } = parseShift(
    'sen pagi, sel siang, rab malam, kam libur, jum pagi, sab siang, min off',
    REF,
  );
  assert.deepEqual(
    entries.map((e) => e.day),
    [1, 2, 3, 4, 5, 6, 7],
  );
});

test('parseShift: baris tak dikenali dilaporkan, yang valid tetap disimpan', () => {
  const { entries, failed } = parseShift('senin pagi, ntah apa ini, selasa siang', REF);
  assert.deepEqual(
    entries.map((e) => e.day),
    [1, 2],
    'baris valid tetap tersimpan',
  );
  assert.equal(failed.length, 1, 'satu baris dilaporkan gagal');
  assert.match(failed[0].reason, /hari/i);
});

test('parseShift: hari tanpa jenis shift -> dilaporkan, hari lain tetap tersimpan', () => {
  const { entries, failed } = parseShift('senin pagi, senin, selasa siang', REF);
  assert.deepEqual(
    entries.map((e) => e.day),
    [1, 2],
  );
  assert.equal(failed.length, 1);
  assert.match(failed[0].reason, /jenis/i);
});

test('nearestDateForDay: hari ini bila harinya sama, maksimal 7 hari ke depan', () => {
  // REF = Kamis 12 Nov 2026.
  assert.equal(nearestDateForDay(4, REF), '2026-11-12', 'Kamis = hari ini');
  assert.equal(nearestDateForDay(5, REF), '2026-11-13', 'Jumat ke depan');
  assert.equal(nearestDateForDay(1, REF), '2026-11-16', 'Senin pekan depan');
  assert.equal(nearestDateForDay(3, REF), '2026-11-18', 'Rabu paling jauh (6 hari)');
  // Selalu dalam rentang 0..6 hari.
  for (let d = 1; d <= 7; d += 1) {
    const diff = dayjs.tz(nearestDateForDay(d, REF), 'YYYY-MM-DD', TIMEZONE).diff(REF.startOf('day'), 'day');
    assert.ok(diff >= 0 && diff <= 6, `hari ${d} di luar rentang 0..6`);
  }
});


