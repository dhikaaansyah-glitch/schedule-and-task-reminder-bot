// src/utils/parser.js
// Preprocessing bahasa Indonesia sehari-hari -> bahasa Inggris, lalu parse
// dengan chrono-node untuk mendapatkan deadline.
//
// Ekspor utama:
//   parseDeadline(text) -> { date, cleanedTitle } | null
//   preprocessIndonesian(text) -> string (hasil normalisasi ke Inggris)

import * as chrono from 'chrono-node';
import dayjs from './time.js';
import { TIMEZONE } from './time.js';

// chrono-node menyediakan parser khusus bahasa Inggris pada `chrono.en`.
// (chrono juga punya parser `id`, tapi kita sengaja preprocess ke Inggris
//  sesuai spesifikasi agar perilaku konsisten dan dapat dikontrol.)
const enParser = chrono.en ?? chrono.casual ?? chrono;

/* ------------------------------------------------------------------ */
/* Pemetaan kata Indonesia -> Inggris                                  */
/* ------------------------------------------------------------------ */

const DAY_MAP = {
  senin: 'monday',
  selasa: 'tuesday',
  rabu: 'wednesday',
  kamis: 'thursday',
  jumat: 'friday',
  "jum'at": 'friday',
  'jum at': 'friday',
  sabtu: 'saturday',
  minggu: 'sunday',
};

const MONTH_MAP = {
  januari: 'january',
  februari: 'february',
  maret: 'march',
  april: 'april',
  mei: 'may',
  juni: 'june',
  juli: 'july',
  agustus: 'august',
  september: 'september',
  oktober: 'october',
  november: 'november',
  desember: 'december',
  // Singkatan umum (mis. "12 nov", "5 des")
  jan: 'january',
  feb: 'february',
  mar: 'march',
  apr: 'april',
  jun: 'june',
  jul: 'july',
  agu: 'august',
  ags: 'august',
  sep: 'september',
  okt: 'october',
  nov: 'november',
  des: 'december',
};

// Nama bulan Inggris berurutan (untuk konversi tanggal numerik "12/11" -> "12 november").
const EN_MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

const MONTH_ID_RE =
  /\b(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)\b/i;

/* ------------------------------------------------------------------ */
/* Pembersihan input (bullet, penomoran, karakter tak terlihat)        */
/* ------------------------------------------------------------------ */

// Karakter tak terlihat: zero-width space/joiner, word joiner, BOM, non-breaking space.
const INVISIBLE_RE = /[\u200B\u200C\u200D\u2060\uFEFF\u00A0]/g;
// Bullet / penanda awal baris.
const LEADING_BULLET_RE = /^[\s>*\-–—•●▪◦]+/;
// Penomoran awal ("1. ", "2) ").
const LEADING_NUMBER_RE = /^\d+[.)]\s+/;
// Checklist markdown ("[ ] ", "[x] ").
const LEADING_CHECK_RE = /^\[[ xX✓✔]\]\s*/;
// Emoji penanda (checklist, bintang, hati, dsb.) di awal baris.
const LEADING_EMOJI_RE =
  /^(?:✅|☑️|☑|✔️|✔|✓|☐|⬜|🔲|🔳|⭐|🌟|✨|❤️|💕|🌸|📝|📌|🔔|📅|🎯|⚠️)+[\s\uFE0F]*/u;

/**
 * Bersihkan awal baris: buang bullet, penomoran, checklist emoji, dan karakter
 * tak terlihat. Koma & "&" di dalam judul TIDAK dihapus.
 * @param {string} text
 * @returns {string}
 */
export function sanitizeInput(text) {
  let t = String(text ?? '').replace(INVISIBLE_RE, ' ');
  for (let i = 0; i < 6; i += 1) {
    const before = t;
    t = t.replace(LEADING_BULLET_RE, '');
    t = t.replace(LEADING_NUMBER_RE, '');
    t = t.replace(LEADING_CHECK_RE, '');
    t = t.replace(LEADING_EMOJI_RE, '');
    if (t === before) break;
  }
  return t.trim();
}

// Baris yang HANYA berisi kata pemicu (mis. "Tugas", "Tugas:", "PR:").
const RE_TRIGGER_ONLY = /^(?:tugas|pr|deadline|dl)\s*:?\s*$/i;

/** Apakah baris hanya berisi kata pemicu (tanpa judul/waktu)? */
export function isTriggerOnly(text) {
  return RE_TRIGGER_ONLY.test(sanitizeInput(text));
}

/** Escape karakter regex. */
function escapeRe(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Ganti seluruh kata kunci di `map` (word boundary, case-insensitive). */
function replaceWords(text, map) {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length).map(escapeRe);
  const re = new RegExp(`\\b(?:${keys.join('|')})\\b`, 'gi');
  return text.replace(re, (match) => map[match.toLowerCase()] ?? match);
}

/* ------------------------------------------------------------------ */
/* Konversi jam                                                        */
/* ------------------------------------------------------------------ */

/**
 * Ubah jam + penanda waktu (pagi/siang/sore/malam) menjadi bentuk Inggris.
 * Aturan (sesuai spesifikasi):
 *  - pagi/subuh  -> AM
 *  - malam       -> PM (jam 12 ke bawah = PM)
 *  - sore        -> PM
 *  - siang: jam 12 = 12:00, jam 1-4 = PM
 * Bila menit disebutkan, gunakan format 24 jam (mis. "15:00").
 */
function convertTime(hour, minute, modifier) {
  let h = hour;
  const mod = (modifier || '').toLowerCase();
  let ampm = null;

  if (mod === 'pagi' || mod === 'subuh') {
    if (h === 12) h = 0;
    ampm = 'am';
  } else if (mod === 'malam') {
    if (h < 12) h += 12;
    ampm = 'pm';
  } else if (mod === 'sore') {
    if (h < 12) h += 12;
    ampm = 'pm';
  } else if (mod === 'siang') {
    if (h >= 1 && h <= 4) {
      h += 12;
      ampm = 'pm';
    } else if (h === 12) {
      ampm = null; // 12:00 siang
    } else {
      ampm = 'am';
    }
  }

  if (minute !== null && minute !== undefined) {
    return `${String(h).padStart(2, '0')}:${minute}`;
  }
  if (ampm) {
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12} ${ampm}`;
  }
  return `${h}:00`;
}

const MODIFIER = '(pagi|siang|sore|malam|subuh)';

/** Ubah semua ekspresi jam Indonesia menjadi bentuk Inggris. */
function convertIndonesianTimes(text) {
  let t = text;

  // "jam 8 malam", "pukul 15.00", "jam 8"
  t = t.replace(
    new RegExp(`\\b(?:jam|pukul)\\s*(\\d{1,2})(?:[.:](\\d{2}))?\\s*${MODIFIER}?\\b`, 'gi'),
    (_m, hh, mm, mod) => ` ${convertTime(parseInt(hh, 10), mm ?? null, mod)} `,
  );

  // "15.00", "8.30 malam"
  t = t.replace(
    new RegExp(`\\b(\\d{1,2})[.:](\\d{2})\\s*${MODIFIER}?\\b`, 'gi'),
    (_m, hh, mm, mod) => ` ${convertTime(parseInt(hh, 10), mm, mod)} `,
  );

  // "8 malam", "3 sore"
  t = t.replace(
    new RegExp(`\\b(\\d{1,2})\\s+${MODIFIER}\\b`, 'gi'),
    (_m, hh, mod) => ` ${convertTime(parseInt(hh, 10), null, mod)} `,
  );

  return t;
}

/**
 * Ubah tanggal numerik gaya Indonesia (DD/MM) menjadi bentuk kata.
 * Contoh: "12/11" -> "12 november", "12-11-2026" -> "12 november 2026".
 * Hanya diterapkan bila angka kedua adalah bulan yang valid (1-12).
 */
function convertNumericDates(text) {
  return text.replace(
    /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/g,
    (match, dd, mm, yyyy) => {
      const day = parseInt(dd, 10);
      const month = parseInt(mm, 10);
      if (month < 1 || month > 12 || day < 1 || day > 31) return match;
      const name = EN_MONTHS[month - 1];
      return yyyy ? `${day} ${name} ${yyyy}` : `${day} ${name}`;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Preprocessing utama                                                 */
/* ------------------------------------------------------------------ */

export function preprocessIndonesian(text) {
  if (!text) return '';

  let t = text;

  // 1) Ekspresi relatif multi-kata (harus lebih dulu dari nama hari).
  t = t.replace(/\bminggu depan\b/gi, 'next week');
  t = t.replace(/\bpekan depan\b/gi, 'next week');
  t = t.replace(/\bminggu ini\b/gi, 'this week');
  t = t.replace(/\bhari ini\b/gi, 'today');
  t = t.replace(/\blusa\b/gi, 'in 2 days');
  t = t.replace(/\bbesok\b/gi, 'tomorrow');
  t = t.replace(/\bnanti\b/gi, 'today');

  // 2) Tanggal numerik gaya Indonesia (12/11 -> 12 november).
  t = convertNumericDates(t);

  // 3) Nama hari & bulan.
  t = replaceWords(t, DAY_MAP);
  t = replaceWords(t, MONTH_MAP);

  // 4) Jam.
  t = convertIndonesianTimes(t);

  // 5) Rapikan spasi.
  return t.replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* Pembersihan judul                                                   */
/* ------------------------------------------------------------------ */

const TRIGGER_WORDS_RE = /\b(?:tugas|pr|deadline|dl)\b/gi;

// Token nama bulan Indonesia (lengkap + singkatan) untuk pembersihan judul.
const MONTH_TOKEN =
  'januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember' +
  '|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des';

/** Buang frasa waktu dari judul (memakai teks asli bahasa Indonesia).
 *  Dipakai internal parseDeadline & diekspor untuk deteksi intent revisi. */
export function stripTimePhrases(text) {
  let t = text;

  // relatif
  t = t.replace(/\b(?:besok|lusa|nanti|hari ini|minggu depan|minggu ini|pekan depan)\b/gi, ' ');
  // frasa "jam/pukul <angka>[.menit] [penanda]" (sekaligus angkanya)
  t = t.replace(
    /\b(?:jam|pukul)\s*\d{1,2}(?:[.:]\d{2})?\s*(?:pagi|siang|sore|malam|subuh)?\b/gi,
    ' ',
  );
  // "15.00" / "8:30" [penanda]
  t = t.replace(/\b\d{1,2}[.:]\d{2}\s*(?:pagi|siang|sore|malam|subuh)?\b/gi, ' ');
  // "8 malam" / "3 sore"
  t = t.replace(/\b\d{1,2}\s+(?:pagi|siang|sore|malam|subuh)\b/gi, ' ');
  // penanda waktu tunggal
  t = t.replace(/\b(?:pagi|siang|sore|malam|subuh)\b/gi, ' ');
  // kata bantu waktu/tanggal ("pada", "tanggal", "tgl", "jam", "pukul")
  t = t.replace(/\b(?:pada|tanggal|tgl|jam|pukul)\b/gi, ' ');
  // nama hari (termasuk "minggu")
  t = t.replace(/\b(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu)\b/gi, ' ');
  // "20 november" / "20 nov"
  t = t.replace(new RegExp(`\\b\\d{1,2}\\s+(?:${MONTH_TOKEN})\\b`, 'gi'), ' ');
  // "november 20" / "nov 20"
  t = t.replace(new RegExp(`\\b(?:${MONTH_TOKEN})\\s+\\d{1,2}\\b`, 'gi'), ' ');
  // nama bulan tunggal
  t = t.replace(new RegExp(`\\b(?:${MONTH_TOKEN})\\b`, 'gi'), ' ');
  // tanggal numerik & tahun
  t = t.replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, ' ');
  t = t.replace(/\b(?:19|20)\d{2}\b/g, ' ');

  return t;
}

/** Rapikan judul: trim, hapus spasi ganda, kapital huruf pertama.
 *  Koma & "&" di dalam judul DIPERTAHANKAN. */
function tidyTitle(text) {
  let t = text.replace(/\s+/g, ' ').trim();
  t = t.replace(/^[\s,.;:\-–—•]+/, '').replace(/[\s.;:\-–—•]+$/, '');
  return t.replace(/\s+/g, ' ').trim();
}

function capitalize(text) {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ------------------------------------------------------------------ */
/* Ekspor utama                                                        */
/* ------------------------------------------------------------------ */

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Parse deadline dari teks bahasa Indonesia.
 * @param {string} text Teks asli dari pengguna.
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {{ date: import('dayjs').Dayjs, cleanedTitle: string } | null}
 */
export function parseDeadline(text, reference = dayjs()) {
  if (!text || !text.trim()) return null;

  // Bersihkan bullet/penomoran/karakter tak terlihat sebelum diparse.
  const original = sanitizeInput(text);
  if (!original) return null;
  const preprocessed = preprocessIndonesian(original);
  const refDate = reference.toDate ? reference.toDate() : reference;

  const results = enParser.parse(preprocessed, refDate, { forwardDate: true });
  if (!results.length) return null;

  const start = results[0].start;
  const month = start.get('month');
  const day = start.get('day');
  if (!month || !day) return null;

  const hasHour = start.isCertain('hour');
  const hour = hasHour ? start.get('hour') : 23;
  const minute = hasHour ? start.get('minute') ?? 0 : 59;

  // Tahun: kalau tidak disebut, pakai tahun berjalan WIB. Ini juga mencegah
  // chrono "melompat ke tahun depan" untuk tanggal yang sudah lewat.
  const hasExplicitYear = /\b(?:19|20)\d{2}\b/.test(original);
  const hasAbsoluteDate = MONTH_ID_RE.test(original) || /\b\d{1,2}[/-]\d{1,2}\b/.test(original);
  let year = start.get('year');
  if (!hasExplicitYear && hasAbsoluteDate) {
    year = dayjs(refDate).tz(TIMEZONE).year();
  }

  const date = dayjs.tz(
    `${year}-${pad2(month)}-${pad2(day)} ${pad2(hour)}:${pad2(minute)}`,
    'YYYY-MM-DD HH:mm',
    TIMEZONE,
  );
  if (!date.isValid()) return null;

  // Judul = teks asli tanpa kata pemicu + frasa waktu (bisa kosong).
  const cleaned = tidyTitle(stripTimePhrases(original.replace(TRIGGER_WORDS_RE, ' ')));

  return { date, cleanedTitle: cleaned ? capitalize(cleaned) : '' };
}

/* ------------------------------------------------------------------ */
/* Tugas berulang (repeat)                                             */
/* ------------------------------------------------------------------ */

/** Terapkan penanda waktu (pagi/siang/sore/malam/subuh) ke jam 0-23. */
function applyModifier(hour, modifier) {
  const h = hour;
  const mod = (modifier || '').toLowerCase();
  if (mod === 'pagi' || mod === 'subuh') return h === 12 ? 0 : h;
  if (mod === 'malam' || mod === 'sore') return h < 12 ? h + 12 : h;
  if (mod === 'siang') return h >= 1 && h <= 4 ? h + 12 : h;
  return h;
}

/** Ubah (jam, menit, penanda) menjadi jam 24-an. */
function buildTime(hh, mm, mod) {
  const hour = applyModifier(parseInt(hh, 10), mod);
  const minute = mm != null ? parseInt(mm, 10) : 0;
  return { hour, minute, found: true };
}

/** Ambil jam & menit dari teks (default 23:59 bila tidak ada). */
function extractTimeOfDay(text) {
  let m = text.match(
    new RegExp(`\\b(?:jam|pukul)\\s*(\\d{1,2})(?:[.:](\\d{2}))?\\s*${MODIFIER}?`, 'i'),
  );
  if (m) return buildTime(m[1], m[2], m[3]);
  m = text.match(new RegExp(`\\b(\\d{1,2})[.:](\\d{2})\\s*${MODIFIER}?`, 'i'));
  if (m) return buildTime(m[1], m[2], m[3]);
  m = text.match(new RegExp(`\\b(\\d{1,2})\\s+${MODIFIER}\\b`, 'i'));
  if (m) return buildTime(m[1], null, m[2]);
  return { hour: 23, minute: 59, found: false };
}

const REPEAT_RE = /\b(?:tiap|setiap|every)\b/i;

const DAY_INDEX = {
  minggu: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  sabtu: 6,
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const RE_REPEAT_MONTHLY = /\b(?:tiap|setiap|every)\s+(?:tanggal|tgl)\s+(\d{1,2})\b/i;
const RE_REPEAT_WEEKLY_DAY =
  /\b(?:tiap|setiap|every)\s+(?:minggu|pekan|week)?\s*(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const RE_REPEAT_WEEKLY = /\b(?:tiap|setiap|every)\s+(?:minggu|pekan|week)\b/i;
const RE_REPEAT_DAILY = /\b(?:tiap|setiap|every)\s+(?:hari|day)\b/i;

/** Bangun objek dayjs WIB dari komponen, dengan clamp hari ke akhir bulan. */
function tzDate(year, month0, day, hour, minute) {
  const firstOfMonth = dayjs.tz(
    `${year}-${pad2(month0 + 1)}-01 00:00`,
    'YYYY-MM-DD HH:mm',
    TIMEZONE,
  );
  const safeDay = Math.min(day, firstOfMonth.daysInMonth());
  return dayjs.tz(
    `${year}-${pad2(month0 + 1)}-${pad2(safeDay)} ${pad2(hour)}:${pad2(minute)}`,
    'YYYY-MM-DD HH:mm',
    TIMEZONE,
  );
}

/**
 * Deteksi tugas berulang & hitung kejadian PERTAMA.
 * Pola didukung: tiap hari, tiap minggu / tiap [nama hari], tiap tanggal N (bulanan).
 * @param {string} text Teks asli dari pengguna.
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {{rule:'daily'|'weekly'|'monthly', date:import('dayjs').Dayjs,
 *  cleanedTitle:string, dayOfWeek:number|null, dayOfMonth:number|null} | null}
 */
export function parseRepeat(text, reference = dayjs()) {
  const cleaned = sanitizeInput(text);
  if (!cleaned || !REPEAT_RE.test(cleaned)) return null;

  const ref = reference;
  let rule = null;
  let dayOfWeek = null;
  let dayOfMonth = null;

  const mm = cleaned.match(RE_REPEAT_MONTHLY);
  if (mm) {
    rule = 'monthly';
    dayOfMonth = Math.min(31, Math.max(1, parseInt(mm[1], 10)));
  }
  if (!rule) {
    const wm = cleaned.match(RE_REPEAT_WEEKLY_DAY);
    if (wm) {
      rule = 'weekly';
      dayOfWeek = DAY_INDEX[wm[1].toLowerCase()] ?? ref.day();
    }
  }
  if (!rule && RE_REPEAT_WEEKLY.test(cleaned)) {
    rule = 'weekly';
    dayOfWeek = ref.day();
  }
  if (!rule && RE_REPEAT_DAILY.test(cleaned)) rule = 'daily';
  if (!rule) return null;

  const { hour, minute } = extractTimeOfDay(cleaned);
  let date;

  if (rule === 'daily') {
    date = ref.hour(hour).minute(minute).second(0).millisecond(0);
    if (!date.isAfter(ref)) date = date.add(1, 'day');
  } else if (rule === 'weekly') {
    date = ref.hour(hour).minute(minute).second(0).millisecond(0);
    const ahead = (dayOfWeek - ref.day() + 7) % 7;
    date = date.add(ahead, 'day');
    if (!date.isAfter(ref)) date = date.add(7, 'day');
  } else {
    date = tzDate(ref.year(), ref.month(), dayOfMonth, hour, minute);
    if (!date.isAfter(ref)) {
      const nextMonth = ref.add(1, 'month');
      date = tzDate(nextMonth.year(), nextMonth.month(), dayOfMonth, hour, minute);
    }
  }

  if (!date || !date.isValid()) return null;

  const title = tidyTitle(
    stripTimePhrases(
      cleaned
        .replace(RE_REPEAT_MONTHLY, ' ')
        .replace(RE_REPEAT_WEEKLY_DAY, ' ')
        .replace(RE_REPEAT_WEEKLY, ' ')
        .replace(RE_REPEAT_DAILY, ' ')
        .replace(/\b(?:tiap|setiap|every)\b/gi, ' ')
        .replace(TRIGGER_WORDS_RE, ' '),
    ),
  );

  return {
    rule,
    date,
    cleanedTitle: title ? capitalize(title) : '',
    dayOfWeek,
    dayOfMonth,
  };
}

/* ------------------------------------------------------------------ */
/* Jadwal mingguan                                                     */
/* ------------------------------------------------------------------ */

// Nama hari Indonesia (lengkap + singkatan umum) -> nomor 1..7 (1=Senin, 7=Minggu).
const HARI_NUMBER = {
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  'jum at': 5,
  sabtu: 6,
  minggu: 7,
  sen: 1,
  sel: 2,
  rab: 3,
  kam: 4,
  jum: 5,
  sab: 6,
  min: 7,
};

const HARI_RE =
  "senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|sen|sel|rab|kam|jum|sab|min";

// Nama hari diikuti isi (format satu baris, mis. "senin 08.00 anatomi").
const RE_HARI_INLINE = new RegExp(`^(?:hari\\s+)?(${HARI_RE})\\s+(.+)$`, 'i');
// Markup ringan (bold/italic/strike) dibuang sebelum header/isi dikenali.
const MARKUP_RE = /[*_~]/g;
// Pola jam "di mana pun": "jam 7", "pukul 8", "07.00", "7:30", "8 malam".
// Angka telanjang (mis. "klompok 8", "pertemuan 4", "kel 5&6") SENGAJA bukan jam.
const TIME_SRC =
  `\\b(?:(?:jam|pukul)\\s*(\\d{1,2})(?:[.:](\\d{2}))?\\s*${MODIFIER}?` +
  `|(\\d{1,2})[.:](\\d{2})\\s*${MODIFIER}?` +
  `|(\\d{1,2})\\s+${MODIFIER})`;
// Pemisah rentang jam: "07.30-09.00", "07.30 sampai 09.00", "07.30 sd 09.00".
const RE_RANGE_SEP = /^\s*(?:-|–|—|sampai|s\.d\.|sd|hingga)\s*/i;
// Penanda akhir "selesai" setelah pemisah (mis. "13.00 - selesai", "13.00 s.d. selesai").
const RE_SELESAI = /^(?:s\.d\.\s*|sampai\s+|sd\s+)?(?:selesai|selsai)\b/i;

/** Buang markup bold/italic/strike (`*`, `_`, `~`) dari sebuah baris. */
function stripMarkup(str) {
  return String(str ?? '').replace(MARKUP_RE, '');
}

/** Ambil nomor hari (1..7) dari awal teks, atau null bila tidak ada. */
export function parseDayName(text) {
  const t = String(text ?? '').trim();
  const m = t.match(new RegExp(`^(?:hari\\s+)?(${HARI_RE})\\b`, 'i'));
  if (!m) return null;
  const key = m[1].toLowerCase().replace(/\s+/g, ' ');
  return HARI_NUMBER[key] ?? null;
}

/** Nilai HARI_NUMBER dari kata hari (sudah lowercase), atau null. */
function hariNumber(word) {
  return HARI_NUMBER[String(word ?? '').toLowerCase().replace(/\s+/g, ' ')] ?? null;
}

/** Format jam 24-an menjadi "HH:mm". */
function fmtTime(hour, minute) {
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** Ubah hasil match TIME_SRC menjadi {hour,minute}, atau null bila tidak valid. */
function tokenFromMatch(m) {
  let hh;
  let mm = null;
  let mod;
  if (m[1] != null) {
    hh = m[1];
    mm = m[2];
    mod = m[3];
  } else if (m[4] != null) {
    hh = m[4];
    mm = m[5];
    mod = m[6];
  } else if (m[7] != null) {
    hh = m[7];
    mod = m[8];
  } else {
    return null;
  }
  const hour = applyModifier(parseInt(hh, 10), mod);
  const minute = mm != null ? parseInt(mm, 10) : 0;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/**
 * Cari SEMUA pola jam di mana pun dalam baris (bukan hanya di awal).
 * @returns {Array<{hour:number,minute:number,index:number,length:number}>}
 */
function findTimeTokens(str) {
  const re = new RegExp(TIME_SRC, 'gi');
  const out = [];
  let m = re.exec(str);
  while (m !== null) {
    const tok = tokenFromMatch(m);
    if (tok) out.push({ ...tok, index: m.index, length: m[0].length });
    if (m.index === re.lastIndex) re.lastIndex += 1;
    m = re.exec(str);
  }
  return out;
}

/**
 * Ambil jam mulai/selesai dari baris (pola jam boleh di mana pun).
 * Pola jam yang terpakai DIBUANG dari sisa teks (judul).
 * @returns {{start:string,end:string|null,rest:string}}
 */
function extractScheduleTime(line) {
  const tokens = findTimeTokens(line);
  if (!tokens.length) return { start: '', end: null, rest: line };

  const first = tokens[0];
  let end = null;
  let removeEnd = first.index + first.length;

  const tail = line.slice(removeEnd);
  const sep = tail.match(RE_RANGE_SEP);
  if (sep) {
    const afterSep = tail.slice(sep[0].length);
    const done = afterSep.match(RE_SELESAI);
    const second = tokens[1];
    if (done) {
      removeEnd = first.index + first.length + sep[0].length + done[0].length;
    } else if (second) {
      const gap = line.slice(first.index + first.length, second.index);
      if (RE_RANGE_SEP.test(gap) && gap.replace(RE_RANGE_SEP, '').trim() === '') {
        end = fmtTime(second.hour, second.minute);
        removeEnd = second.index + second.length;
      }
    }
  }

  const rest = line.slice(0, first.index) + ' ' + line.slice(removeEnd);
  return { start: fmtTime(first.hour, first.minute), end, rest: rest.replace(/\(\s*\)/g, ' ') };
}

/** Apakah sisa setelah nama hari HANYA berisi pola tanggal/penjelas? */
function isDateOnlyRest(rest) {
  let r = String(rest ?? '');
  r = r.replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, ' ');
  r = r.replace(new RegExp(`\\b\\d{1,2}\\s+(?:${MONTH_TOKEN})\\b\\s*(?:\\d{4})?`, 'gi'), ' ');
  r = r.replace(new RegExp(`\\b(?:${MONTH_TOKEN})\\b\\s*(?:\\d{4})?`, 'gi'), ' ');
  r = r.replace(/\b(?:19|20)\d{2}\b/g, ' ');
  r = r.replace(/[\s:,\-–—().\[\]]+/g, '');
  return r === '';
}

/** Indeks bulan 0..11 dari nama bulan (ID lengkap/singkatan). */
function monthIndexFromWord(word) {
  const en = MONTH_MAP[String(word ?? '').toLowerCase()];
  if (!en) return -1;
  return EN_MONTHS.indexOf(en);
}

/** Bangun "YYYY-MM-DD" dari komponen, atau null bila tidak valid. */
function buildISODate(year, monthIdx, day) {
  if (!Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const d = dayjs.tz(`${year}-${pad2(monthIdx + 1)}-${pad2(day)}`, 'YYYY-MM-DD', TIMEZONE);
  return d.isValid() ? d.format('YYYY-MM-DD') : null;
}

/** Ambil tanggal lengkap dari sisa header (tahun opsional = tahun berjalan). */
function dateFromHeader(rest, reference) {
  const refYear = dayjs(reference).tz(TIMEZONE).year();
  const s = String(rest ?? '');

  let m = s.match(new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_TOKEN})\\b\\s*(\\d{4})?`, 'i'));
  if (m) {
    const day = parseInt(m[1], 10);
    const monthIdx = monthIndexFromWord(m[2]);
    const year = m[3] ? parseInt(m[3], 10) : refYear;
    return buildISODate(year, monthIdx, day);
  }

  m = s.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const day = parseInt(m[1], 10);
    const monthIdx = parseInt(m[2], 10) - 1;
    let year = m[3] ? parseInt(m[3], 10) : refYear;
    if (year < 100) year += 2000;
    return buildISODate(year, monthIdx, day);
  }

  return null;
}

/**
 * Kenali baris sebagai HEADER hari (fleksibel).
 * Syarat: diawali nama hari, sisa teks HANYA pola tanggal/penjelas, dan total
 * kata setelah dibersihkan tidak lebih dari 6.
 * @returns {{day:number,specificDate:string|null}|null}
 */
function headerFromLine(clean, reference) {
  const m = String(clean).match(new RegExp(`^(?:hari\\s+)?(${HARI_RE})\\b`, 'i'));
  if (!m) return null;
  if (clean.split(/\s+/).filter(Boolean).length > 6) return null;

  const rest = clean.slice(m[0].length);
  if (!isDateOnlyRest(rest)) return null;

  const dayNum = hariNumber(m[1]);
  if (!dayNum) return null;

  const specificDate = dateFromHeader(rest, reference);
  if (specificDate) {
    const d = dayjs.tz(specificDate, 'YYYY-MM-DD', TIMEZONE);
    const dow = d.day() === 0 ? 7 : d.day();
    return { day: dow, specificDate };
  }
  return { day: dayNum, specificDate: null };
}

/** Rapikan nilai lokasi ("R.201" / "r201" -> "R.201", sisanya apa adanya). */
function tidyLocation(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^[Rr]\.?\s*([A-Za-z]?\d{1,4})$/);
  if (m) return `R.${m[1].toUpperCase()}`;
  return t;
}

/**
 * Pisahkan lokasi di AKHIR teks: "di <tempat>", "ruang X", "lab X",
 * "gedung X", atau "R.X"/"R201". Judul tetap utuh bila tidak ada pola lokasi.
 * @returns {{title:string, location:string|null}}
 */
function splitLocation(text) {
  const t = String(text ?? '').trim();

  let m = t.match(/\s+di\s+(.+)$/i);
  if (m) return { title: t.slice(0, m.index).trim(), location: tidyLocation(m[1]) };

  m = t.match(/\s+(?:ruang|lab|gedung|kelas)\s+(.+)$/i);
  if (m) return { title: t.slice(0, m.index).trim(), location: tidyLocation(m[0]) };

  m = t.match(/\s+[Rr]\.?\s?[A-Za-z]?\d{1,4}\s*$/);
  if (m) return { title: t.slice(0, m.index).trim(), location: tidyLocation(m[0]) };

  return { title: t, location: null };
}

/**
 * Parse jadwal dari teks bebas (format bebas, multi-baris).
 *
 * Aturan:
 * - Sebuah baris dianggap HEADER hari bila (setelah dibersihkan dari markup,
 *   bullet, titik dua, karakter tak terlihat) diawali nama hari dan sisanya
 *   HANYA pola tanggal/penjelas. Header bertanggal lengkap menyimpan
 *   `specificDate` (YYYY-MM-DD) untuk entri di bawahnya; tanpa tanggal = mingguan.
 * - Setiap baris non-kosong di bawah header = satu entri valid (tanpa menolak).
 *   Jam dicari di mana pun dalam baris; tanpa jam -> `start = ''`.
 * - Baris hanya kata "jadwal" dilewati diam-diam. Baris sebelum header pertama
 *   dilaporkan sebagai tidak dicatat (entri tanpa hari).
 * - Format satu baris ("senin 08.00 anatomi") tetap didukung.
 *
 * @param {string} text Teks asli dari pengguna.
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {{entries:Array<{day:number,start:string,end:string|null,title:string,
 *  location:string|null,specificDate:string|null}>, failed:Array<{line:string,reason:string}>}}
 */
export function parseSchedule(text, reference = dayjs()) {
  const entries = [];
  const failed = [];
  const raw = String(text ?? '');
  if (!raw.trim()) return { entries, failed };

  // Buang kata pemicu "jadwal" / "lihat jadwal" di awal pesan.
  const withoutLead = raw.replace(/^\s*(?:lihat\s+)?jadwal\b/i, ' ');

  let currentDay = null;
  let currentSpecificDate = null;

  for (const rawLine of withoutLead.split(/\r?\n/)) {
    const line = stripMarkup(sanitizeInput(rawLine));
    if (!line) continue; // baris kosong dilewati diam-diam
    if (/^jadwal$/i.test(line)) continue; // hanya kata "jadwal" dilewati diam-diam

    // Header hari (fleksibel, boleh bertanggal) berlaku untuk baris berikutnya.
    const header = headerFromLine(line, reference);
    if (header) {
      currentDay = header.day;
      currentSpecificDate = header.specificDate;
      continue;
    }

    let day = currentDay;
    let specificDate = currentSpecificDate;
    let body = line;

    // Format satu baris: "senin 08.00 anatomi" / "senin 08.00-10.00 anatomi ruang 3".
    const inline = line.match(RE_HARI_INLINE);
    if (inline) {
      const dayNum = hariNumber(inline[1]);
      const restInline = inline[2].trim();
      if (dayNum && findTimeTokens(restInline).length) {
        day = dayNum;
        specificDate = null;
        body = restInline;
        currentDay = dayNum;
        currentSpecificDate = null;
      }
    }

    if (!day) {
      failed.push({ line, reason: 'hari tidak disebutkan' });
      continue;
    }

    const { start, end, rest } = extractScheduleTime(body);
    const { title, location } = splitLocation(rest);
    const cleanTitle = tidyTitle(title);
    if (!cleanTitle) continue; // judul kosong dilewati diam-diam

    entries.push({
      day,
      start,
      end,
      title: capitalize(cleanTitle),
      location: location || null,
      specificDate: specificDate || null,
    });
  }

  return { entries, failed };
}

/* ------------------------------------------------------------------ */
/* Shift otomatis                                                      */
/* ------------------------------------------------------------------ */

// Jenis shift + sinonim -> jenis kanonik.
const SHIFT_TYPE_MAP = {
  pagi: 'pagi',
  siang: 'siang',
  sore: 'siang',
  malam: 'malam',
  libur: 'libur',
  off: 'libur',
};

/**
 * Tanggal (YYYY-MM-DD, WIB) untuk suatu hari: TERDEKAT mulai HARI INI
 * (hari ini bila harinya sama), maksimal 7 hari ke depan.
 * @param {number} dayNumber 1=Senin .. 7=Minggu
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (dapat diinjeksi untuk tes)
 * @returns {string}
 */
export function nearestDateForDay(dayNumber, reference = dayjs()) {
  const ref = dayjs.isDayjs(reference) ? reference.tz(TIMEZONE) : dayjs(reference).tz(TIMEZONE);
  const todayNum = ref.day() === 0 ? 7 : ref.day(); // dayjs: 0=Minggu -> 7=Minggu
  const offset = ((Number(dayNumber) - todayNum) % 7 + 7) % 7;
  return ref.add(offset, 'day').format('YYYY-MM-DD');
}

/**
 * Parse input shift: "<hari> <jenis>" yang dipisah koma, titik koma, atau baris baru.
 * Contoh: "shift senin pagi, selasa siang" atau "senin pagi\nselasa off".
 * @param {string} text
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (dapat diinjeksi untuk tes)
 * @returns {{entries:Array<{day:number,type:string,date:string}>,
 *  failed:Array<{line:string,reason:string}>}}
 */
export function parseShift(text, reference = dayjs()) {
  const entries = [];
  const failed = [];
  const raw = String(text ?? '');
  if (!raw.trim()) return { entries, failed };

  // Buang kata pemicu di awal ("shift", "ganti shift", "tambah shift", ...).
  const body = raw.replace(/^\s*(?:lihat|ganti|tambah|hapus|reset)?\s*shift\b/i, ' ');

  const seen = new Set();
  for (const part of body.split(/[,;\r\n]+/)) {
    const line = stripMarkup(sanitizeInput(part)).trim();
    if (!line) continue;

    const day = parseDayName(line);
    const words = line.toLowerCase().split(/[\s.]+/).filter(Boolean);
    let type = null;
    for (const word of words) {
      if (SHIFT_TYPE_MAP[word]) {
        type = SHIFT_TYPE_MAP[word];
        break;
      }
    }

    if (day && type) {
      const date = nearestDateForDay(day, reference);
      const key = `${date}`;
      if (seen.has(key)) continue; // tanggal yang sama cukup sekali
      seen.add(key);
      entries.push({ day, type, date });
    } else if (!day) {
      failed.push({ line, reason: 'hari nggak jelas' });
    } else {
      failed.push({ line, reason: 'jenis shift nggak jelas' });
    }
  }

  return { entries, failed };
}

export default parseDeadline;
