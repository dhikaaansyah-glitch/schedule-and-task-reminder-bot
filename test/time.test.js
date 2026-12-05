// test/time.test.js
// Tes helper waktu di src/utils/time.js memakai `node --test`.
// Fokus: fungsi harus aman terhadap input string (bukan hanya objek dayjs),
// karena handler mengirim `remind_at` (string "YYYY-MM-DD HH:mm") dari database.

import test from 'node:test';
import assert from 'node:assert/strict';

import dayjs, { TIMEZONE } from '../src/utils/time.js';
import {
  isPast,
  humanReadable,
  humanDate,
  humanTime,
  dateKey,
  nextRepeatDate,
  computeStreak,
  dayNumberOf,
  tomorrowDayOfWeek,
  dayNameID,
} from '../src/utils/time.js';

test('isPast: string tanggal lampau -> true', () => {
  assert.equal(isPast('2020-01-01 10:00'), true);
});

test('isPast: string tanggal jauh di depan -> false', () => {
  assert.equal(isPast('2099-01-01 10:00'), false);
});

test('isPast: menerima objek dayjs juga', () => {
  assert.equal(isPast(new Date('2020-01-01T03:00:00.000Z')), true);
});

test('helper format aman terhadap input string', () => {
  const at = '2026-11-13 20:00';
  assert.equal(humanTime(at), '20:00');
  assert.equal(dateKey(at), '2026-11-13');
  assert.equal(humanDate(at), 'Jumat, 13 November 2026');
  assert.equal(humanReadable(at), 'Jumat, 13 November 2026, 20:00 WIB');
});

/* ------------------------------------------------------------------ */
/* Fitur baru: kejadian berikutnya tugas berulang (nextRepeatDate)     */
/* ------------------------------------------------------------------ */

test('nextRepeatDate: daily -> +1 hari (jam tetap)', () => {
  assert.equal(nextRepeatDate('2026-11-12 08:00', 'daily').format('YYYY-MM-DD HH:mm'), '2026-11-13 08:00');
});

test('nextRepeatDate: weekly -> +7 hari', () => {
  assert.equal(nextRepeatDate('2026-11-12 06:00', 'weekly').format('YYYY-MM-DD HH:mm'), '2026-11-19 06:00');
});

test('nextRepeatDate: monthly -> +1 bulan', () => {
  assert.equal(nextRepeatDate('2026-11-05 09:00', 'monthly').format('YYYY-MM-DD HH:mm'), '2026-12-05 09:00');
});

test('nextRepeatDate: monthly tanggal 31 di bulan pendek -> hari terakhir bulan', () => {
  // Januari 31 -> Februari 2026 hanya 28 hari.
  assert.equal(nextRepeatDate('2026-01-31 09:00', 'monthly').format('YYYY-MM-DD HH:mm'), '2026-02-28 09:00');
  // 31 Maret -> 30 April (April hanya 30 hari).
  assert.equal(nextRepeatDate('2026-03-31 09:00', 'monthly').format('YYYY-MM-DD HH:mm'), '2026-04-30 09:00');
});

/* ------------------------------------------------------------------ */
/* Fitur baru: streak (computeStreak)                                  */
/* ------------------------------------------------------------------ */

const STREAK_REF = '2026-11-12 10:00'; // Kamis

test('computeStreak: kosong -> 0', () => {
  assert.equal(computeStreak([], STREAK_REF), 0);
});

test('computeStreak: 3 hari berturut-turut sampai hari ini', () => {
  assert.equal(computeStreak(['2026-11-12', '2026-11-11', '2026-11-10'], STREAK_REF), 3);
});

test('computeStreak: streak berlanjut bila hari ini belum selesai tapi kemarin iya', () => {
  assert.equal(computeStreak(['2026-11-11', '2026-11-10', '2026-11-09'], STREAK_REF), 3);
});

test('computeStreak: ada jeda -> putus', () => {
  // 12 & 11 berturut (2), lalu bolong di 10.
  assert.equal(computeStreak(['2026-11-12', '2026-11-11', '2026-11-09'], STREAK_REF), 2);
});

test('computeStreak: hanya hari ini -> 1', () => {
  assert.equal(computeStreak(['2026-11-12'], STREAK_REF), 1);
});

test('computeStreak: tidak ada aktivitas di hari ini/kemarin -> 0', () => {
  assert.equal(computeStreak(['2026-11-05', '2026-11-04'], STREAK_REF), 0);
});

/* ------------------------------------------------------------------ */
/* Fitur baru: nomor hari jadwal mingguan (1=Senin .. 7=Minggu)        */
/* ------------------------------------------------------------------ */

test('dayNumberOf: Senin=1 .. Minggu=7', () => {
  assert.equal(dayNumberOf('2026-11-16 10:00'), 1, 'Senin -> 1');
  assert.equal(dayNumberOf('2026-11-22 10:00'), 7, 'Minggu -> 7');
});

test('dayNameID: nomor 1..7 -> nama hari Indonesia', () => {
  assert.equal(dayNameID(1), 'Senin');
  assert.equal(dayNameID(7), 'Minggu');
});

test('tomorrowDayOfWeek: Minggu -> Senin (1)', () => {
  // 15 Nov 2026 = Minggu.
  const minggu = dayjs.tz('2026-11-15 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  assert.equal(tomorrowDayOfWeek(minggu), 1);
});

test('tomorrowDayOfWeek: Sabtu -> Minggu (7)', () => {
  // 14 Nov 2026 = Sabtu.
  const sabtu = dayjs.tz('2026-11-14 19:00', 'YYYY-MM-DD HH:mm', TIMEZONE);
  assert.equal(tomorrowDayOfWeek(sabtu), 7);
});
