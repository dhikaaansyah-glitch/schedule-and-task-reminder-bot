// src/utils/time.js
// Konfigurasi dayjs untuk zona waktu Asia/Jakarta (WIB) + helper format tanggal.
// Semua bagian aplikasi WAJIB memakai helper di file ini agar konsisten.

import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';

dayjs.extend(utc);
dayjs.extend(timezone);

/** Zona waktu default seluruh aplikasi. */
export const TIMEZONE = 'Asia/Jakarta';

/** Format tunggal penyimpanan waktu di database: "YYYY-MM-DD HH:mm" (WIB). */
export const STORAGE_FORMAT = 'YYYY-MM-DD HH:mm';

/** Nama hari & bulan berbahasa Indonesia untuk tampilan. */
const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** Waktu sekarang dalam zona WIB sebagai objek dayjs. */
export function now() {
  return dayjs().tz(TIMEZONE);
}

/**
 * Ubah Date/dayjs/string menjadi string penyimpanan "YYYY-MM-DD HH:mm" (WIB).
 * @param {Date|dayjs.Dayjs|string|number} value
 * @returns {string}
 */
export function toStorageFormat(value) {
  return dayjs(value).tz(TIMEZONE).format(STORAGE_FORMAT);
}

/**
 * Baca string penyimpanan "YYYY-MM-DD HH:mm" sebagai waktu WIB.
 * @param {string} value
 * @returns {dayjs.Dayjs}
 */
export function fromStorageFormat(value) {
  return dayjs.tz(value, STORAGE_FORMAT, TIMEZONE);
}

/**
 * Waktu sekarang dalam string penyimpanan WIB (untuk perbandingan string di SQL).
 * @returns {string}
 */
export function nowStorage() {
  return toStorageFormat(now());
}

/**
 * Ubah nilai apa pun menjadi objek dayjs WIB.
 * - objek dayjs -> langsung dikonversi ke WIB
 * - string -> dibaca sebagai "YYYY-MM-DD HH:mm" (WIB)
 * - lainnya (Date/number) -> dibungkus dayjs lalu dikonversi ke WIB
 */
function toDayjs(value) {
  if (dayjs.isDayjs(value)) return value.tz(TIMEZONE);
  if (typeof value === 'string') return fromStorageFormat(value);
  return dayjs(value).tz(TIMEZONE);
}

/**
 * Format tanggal agar enak dibaca manusia, contoh: "Senin, 12 November 2026, 23:59 WIB".
 * @param {Date|dayjs.Dayjs|string} value
 * @returns {string}
 */
export function humanReadable(value) {
  const d = toDayjs(value);
  const hari = HARI_ID[d.day()];
  const bulan = BULAN_ID[d.month()];
  return `${hari}, ${d.date()} ${bulan} ${d.year()}, ${d.format('HH:mm')} WIB`;
}

/** Tanggal saja, contoh: "Kamis, 12 November 2026". */
export function humanDate(value) {
  const d = toDayjs(value);
  return `${HARI_ID[d.day()]}, ${d.date()} ${BULAN_ID[d.month()]} ${d.year()}`;
}

/** Jam saja (24 jam), contoh: "19:00". */
export function humanTime(value) {
  return toDayjs(value).format('HH:mm');
}

/** Nama bulan versi pendek untuk ringkasan perubahan deadline. */
const BULAN_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

/** Ringkas, contoh: "Jumat, 13 Nov, 20:00" (dipakai balasan revisi). */
export function humanShort(value) {
  const d = toDayjs(value);
  return `${HARI_ID[d.day()]}, ${d.date()} ${BULAN_SHORT[d.month()]}, ${d.format('HH:mm')}`;
}

/** Kunci tanggal untuk pengelompokan, contoh: "2026-11-12". */
export function dateKey(value) {
  return toDayjs(value).format('YYYY-MM-DD');
}

/** Nama hari Indonesia berurutan mulai Senin (indeks 0 = Senin, 6 = Minggu). */
export const HARI_MINGGU = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/**
 * Nomor hari gaya jadwal mingguan: 1=Senin .. 7=Minggu.
 * (dayjs bawaan: 0=Minggu .. 6=Sabtu.)
 */
export function dayNumberOf(value) {
  const d = toDayjs(value).day();
  return d === 0 ? 7 : d;
}

/** Nomor hari BESOK (1=Senin .. 7=Minggu), mis. Minggu malam -> Senin (1). */
export function tomorrowDayOfWeek(reference = now()) {
  return dayNumberOf(toDayjs(reference).add(1, 'day'));
}

/** Nama hari Indonesia dari nomor 1..7 (1=Senin .. 7=Minggu). */
export function dayNameID(dayNumber) {
  return HARI_MINGGU[Number(dayNumber) - 1] ?? '';
}

/**
 * Apakah waktu sudah lewat dibanding sekarang (WIB)?
 * Aman untuk string ("YYYY-MM-DD HH:mm"), Date, maupun objek dayjs.
 * @param {string|Date|dayjs.Dayjs} value
 * @returns {boolean}
 */
export function isPast(value) {
  return toDayjs(value).isBefore(now());
}

/**
 * Hitung kejadian berikutnya untuk tugas berulang.
 * - daily   -> +1 hari
 * - weekly  -> +7 hari
 * - monthly -> +1 bulan (dayjs otomatis meng-clamp ke hari terakhir bulan
 *              bila tanggalnya tidak ada, mis. 31 Jan -> 28/29 Feb)
 * @param {string|Date|dayjs.Dayjs} value Waktu saat ini.
 * @param {string} rule 'daily' | 'weekly' | 'monthly'
 * @returns {import('dayjs').Dayjs}
 */
export function nextRepeatDate(value, rule) {
  const d = toDayjs(value);
  if (rule === 'weekly') return d.add(7, 'day');
  if (rule === 'monthly') return d.add(1, 'month');
  return d.add(1, 'day');
}

/** Senin sebagai awal minggu (WIB). */
export function startOfWeek(value) {
  const d = toDayjs(value).startOf('day');
  const offset = (d.day() + 6) % 7; // Senin = 0, Minggu = 6
  return d.subtract(offset, 'day');
}

/**
 * Hitung streak: jumlah hari berturut-turut (sampai hari ini atau kemarin)
 * yang punya minimal 1 tugas selesai.
 * @param {string[]} dates Daftar kunci tanggal selesai "YYYY-MM-DD".
 * @param {string|Date|dayjs.Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {number}
 */
export function computeStreak(dates, reference = now()) {
  const set = new Set((dates ?? []).map((d) => String(d)));
  let cursor = toDayjs(reference).startOf('day');

  if (!set.has(cursor.format('YYYY-MM-DD'))) {
    cursor = cursor.subtract(1, 'day');
    if (!set.has(cursor.format('YYYY-MM-DD'))) return 0;
  }

  let streak = 0;
  while (set.has(cursor.format('YYYY-MM-DD'))) {
    streak += 1;
    cursor = cursor.subtract(1, 'day');
  }
  return streak;
}

export default dayjs;
