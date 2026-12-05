// src/scheduler.js
// Pengingat otomatis memakai node-cron (zona waktu Asia/Jakarta).
//   - Setiap menit: pengingat bertahap per tugas
//       H-1 hari (remind_h1d), 1 jam sebelum (remind_h1h), saat deadline (is_reminded).
//   - Setiap jam 07.00: ringkasan pagi per user (sekali per hari).
//
// Pengingat utama yang terkirim juga:
//   - mencatat tugas terakhir yang diingatkan (untuk fitur "tunda" tanpa nomor), dan
//   - membuat kejadian berikutnya bila tugas berulang (roll-forward).

import cron from 'node-cron';
import {
  getAllActiveTasks,
  markRemindStage,
  rollRepeatForward,
  getUsersWithActiveTasks,
  getActiveTasks,
  getUserState,
  setLastSummaryDate,
  getMorningGreetingTargets,
  markMorningGreetingSent,
  getUsersWithSchedules,
  getSchedulesByDay,
  getSchedulesBySpecificDate,
  cleanupExpiredSchedules,
  dedupeAllSchedules,
  scheduleReminderEnabled,
  markScheduleReminderSent,
  getShiftByDate,
  getShiftsOnDate,
  upsertShift,
  markShiftSent,
  deletePastShifts,
  getShiftTextIndex,
  setShiftTextIndex,
} from './database.js';
import {
  now,
  fromStorageFormat,
  humanReadable,
  humanTime,
  humanDate,
  dateKey,
  tomorrowDayOfWeek,
  dayNumberOf,
  TIMEZONE,
} from './utils/time.js';
import {
  sapa,
  pick,
  withPenutup,
  SEMANGAT,
  BOT_NAME,
  SELAMAT_PAGI,
  PESAN_PAGI_AKTIF,
  JAM_PESAN_PAGI,
  BATAS_TERLAMBAT_JAM,
  JAM_PENGINGAT_JADWAL,
  BATAS_TERLAMBAT_JADWAL_JAM,
  SHIFT_PESAN_AKTIF,
  SHIFT_JAM_KIRIM,
  SHIFT_LIBUR_KIRIM,
  SHIFT_CATCHUP_JAM,
  SHIFT_POLA_AKTIF,
  SHIFT_POLA_MINGGUAN,
  SHIFT_POLA_PENERIMA,
  SHIFT_PAGI,
  SHIFT_SIANG,
  SHIFT_MALAM,
  SHIFT_LIBUR,
  SHIFT_LABEL,
} from './config.js';
import { rememberRemindedTask } from './handler.js';

let cronTask = null;
let summaryTask = null;
let morningTask = null;
let scheduleTask = null;
let cleanupTask = null;
let isRunning = false; // cegah eksekusi tumpang tindih
let isMorningRunning = false; // cegah pesan pagi terkirim ganda (cron + catch-up)
let isScheduleRunning = false; // cegah pengingat jadwal terkirim ganda (cron + catch-up)
let isShiftRunning = false; // cegah pesan shift terkirim ganda (cron + catch-up)

const H24_MS = 24 * 60 * 60 * 1000;
const H1_MS = 60 * 60 * 1000;

/** Jam mulai & batas catch-up ringkasan pagi (bot baru hidup). */
const SUMMARY_HOUR = 7;
const CATCHUP_END_HOUR = 11;

// Jam & menit kirim pesan semangat pagi, diturunkan dari JAM_PESAN_PAGI (mis. "30 6 * * *").
const MORNING_CRON_PARTS = String(JAM_PESAN_PAGI).trim().split(/\s+/);
const MORNING_MINUTE = Number(MORNING_CRON_PARTS[0]);
const MORNING_HOUR = Number(MORNING_CRON_PARTS[1]);

// Jam & menit pengingat jadwal H-1, diturunkan dari JAM_PENGINGAT_JADWAL (mis. "0 19 * * *").
const SCHEDULE_CRON_PARTS = String(JAM_PENGINGAT_JADWAL).trim().split(/\s+/);
const SCHEDULE_MINUTE = Number(SCHEDULE_CRON_PARTS[0]);
const SCHEDULE_HOUR = Number(SCHEDULE_CRON_PARTS[1]);

/**
 * Fungsi MURNI: tentukan tahap pengingat yang jatuh tempo untuk sebuah tugas.
 * @param {{remind_at:string, is_reminded:number, remind_h1d:number, remind_h1h:number}} task
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {Array<'main'|'h1d'|'h1h'>}
 */
export function dueStages(task, reference = now()) {
  const diff = fromStorageFormat(task.remind_at).valueOf() - reference.valueOf();
  const stages = [];

  // Pengingat utama: deadline sudah tiba.
  if (Number(task.is_reminded) === 0 && diff <= 0) stages.push('main');
  // H-1 hari: masuk jendela 24 jam, tapi hanya bila sisa > 12 jam (hindari menumpuk).
  if (Number(task.remind_h1d) === 0 && diff <= H24_MS && diff > H24_MS / 2) stages.push('h1d');
  // 1 jam sebelum: sisa <= 60 menit dan deadline masih di masa depan.
  if (Number(task.remind_h1h) === 0 && diff <= H1_MS && diff > 0) stages.push('h1h');

  return stages;
}

/**
 * Susun teks pengingat ramah sesuai tahap. 3 varian dipilih acak + pesan semangat.
 * @param {object} task
 * @param {'main'|'h1d'|'h1h'} [stage]
 */
export function buildReminderText(task, stage = 'main') {
  const tgl = humanReadable(task.remind_at);
  let base;

  if (stage === 'h1d') {
    base = pick([
      `🌸 Besok ada tugas nih ${sapa()}!\n\nTugas: *${task.title}*\nTenggat: ${tgl}\n\nSiap-siap dari sekarang ya 💕`,
      `✨ Heads up, ${sapa()}! Besok tenggat untuk *${task.title}*.\nTenggat: ${tgl}\n\nSemoga lancar ya, ${sapa()} 🌸`,
      `📝 Reminder manis buat ${sapa()}: besok *${task.title}* sudah harus selesai.\nTenggat: ${tgl} 💕`,
    ]);
  } else if (stage === 'h1h') {
    base = pick([
      `⏰ 1 jam lagi ya ${sapa()}!\n\nTugas: *${task.title}*\nTenggat: ${tgl}\n\nSemangat, kamu pasti bisa ✨`,
      `💕 ${sapa()}, tinggal 1 jam lagi nih untuk *${task.title}*.\nTenggat: ${tgl}\n\nFokus sebentar ya, pasti kelar! 🌸`,
      `✨ Sebentar lagi, ${sapa()}! *${task.title}* jatuh tempo 1 jam dari sekarang.\nTenggat: ${tgl} ⏰`,
    ]);
  } else {
    base = pick([
      `🔔 *Hei ${sapa()}, waktunya nih!*\n\nTugas: ${task.title}\nTenggat: ${tgl}\n\nKalau sudah beres, ketik *'${task.title} selesai'* ya ${sapa()} 💕`,
      `🌸 Sudah tiba waktunya, ${sapa()}!\n\nTugas: *${task.title}*\nTenggat: ${tgl}\n\nJangan lupa ditandai selesai ya, ${sapa()} ✨`,
      `⏰ ${sapa()}, tenggat *${task.title}* sekarang.\n${tgl}\n\nKetik *'${task.title} selesai'* kalau sudah kelar 💕`,
    ]);
  }

  return `${base}\n\n${pick(SEMANGAT)}`;
}

/**
 * Cek & kirim semua pengingat yang jatuh tempo.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {import('dayjs').Dayjs} [reference]
 * @returns {Promise<number>} jumlah pesan terkirim
 */
export async function runDueCheck(sendMessage, reference = now()) {
  if (isRunning) return 0; // lewati bila siklus sebelumnya belum selesai
  isRunning = true;

  try {
    const tasks = getAllActiveTasks();
    let sent = 0;

    for (const task of tasks) {
      for (const stage of dueStages(task, reference)) {
        // try-catch per tugas: satu gagal tidak menghentikan yang lain.
        try {
          await sendMessage(task.user_jid, withPenutup(buildReminderText(task, stage)));
          // Tandai terkirim HANYA setelah pesan sukses terkirim.
          markRemindStage(task.id, stage);
          sent += 1;

          // Ingat tugas terakhir yang diingatkan (untuk "tunda" tanpa nomor).
          rememberRemindedTask(task.user_jid, task.id);

          // Pengingat utama tugas berulang -> buat kejadian berikutnya.
          if (stage === 'main' && task.repeat_rule) rollRepeatForward(task);
        } catch (err) {
          console.error(
            `[scheduler] gagal mengirim pengingat ${stage} tugas #${task.id}:`,
            err?.message ?? err,
          );
        }
      }
    }

    return sent;
  } finally {
    isRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* Ringkasan pagi                                                      */
/* ------------------------------------------------------------------ */

/**
 * Fungsi MURNI: susun teks ringkasan pagi untuk sebuah daftar tugas aktif.
 * @param {object[]} tasks Tugas AKTIF milik satu user.
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @returns {string|null} null bila tidak ada tugas sama sekali (jangan kirim).
 */
export function buildSummaryText(tasks, reference = now()) {
  const active = (tasks ?? []).filter((t) => !Number(t.is_done));
  if (!active.length) return null;

  const todayKey = dateKey(reference);
  const sorted = [...active].sort((a, b) => String(a.remind_at).localeCompare(String(b.remind_at)));
  const todays = sorted.filter((t) => dateKey(t.remind_at) === todayKey);
  const upcoming = sorted.filter((t) => fromStorageFormat(t.remind_at).isAfter(reference));
  const laterCount = upcoming.filter((t) => dateKey(t.remind_at) !== todayKey).length;

  const header = pick([
    `🌅 Selamat pagi ${sapa()}! Ini agenda kamu hari ini 💕`,
    `☀️ Pagi, ${sapa()}! Aku siapkan ringkasan harimu ya ✨`,
    `🌸 Selamat pagi, ${sapa()}! Semangat menjalani hari ini 🥰`,
  ]);

  let body;
  if (todays.length) {
    body =
      `\n\n📌 *Tugas hari ini:*\n` +
      todays.map((t) => `• ⏳ ${t.title} — ${humanTime(t.remind_at)}`).join('\n');
    if (laterCount > 0) body += `\n\n🗓️ Masih ada ${laterCount} tugas mendatang.`;
  } else {
    const nearest = sorted[0];
    body =
      `\n\nHari ini belum ada tugas nih ${sapa()} 🌸\n` +
      `Tugas terdekatmu: *${nearest.title}* — ${humanReadable(nearest.remind_at)}`;
  }

  return `${header}${body}\n\n${pick(SEMANGAT)}`;
}

/** Apakah ringkasan pagi masih perlu dikirim hari ini? (cegah kirim ganda) */
export function shouldSendSummary(lastSummaryDate, reference = now()) {
  return lastSummaryDate !== dateKey(reference);
}

/**
 * Kirim ringkasan pagi ke tiap user yang punya tugas aktif.
 * Dilewati bila user mematikan ringkasan, sudah dikirim hari ini,
 * atau tidak punya tugas sama sekali.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {import('dayjs').Dayjs} [reference]
 * @returns {Promise<number>} jumlah ringkasan terkirim
 */
export async function runSummaryCheck(sendMessage, reference = now()) {
  const users = getUsersWithActiveTasks();
  let sent = 0;

  for (const userJid of users) {
    try {
      // Ringkasan pagi selalu ON (tidak lagi membaca kolom summary_enabled).
      const state = getUserState(userJid);
      if (!shouldSendSummary(state?.last_summary_date, reference)) continue;

      const text = buildSummaryText(getActiveTasks(userJid), reference);
      if (!text) continue;

      await sendMessage(userJid, withPenutup(text));
      setLastSummaryDate(userJid, dateKey(reference));
      sent += 1;
    } catch (err) {
      console.error(`[scheduler] gagal mengirim ringkasan ${userJid}:`, err?.message ?? err);
    }
  }

  return sent;
}

/* ------------------------------------------------------------------ */
/* Pesan semangat pagi (masa praktik intensif)                         */
/* ------------------------------------------------------------------ */

/** Tidur selama `ms` (untuk jeda acak antar pengiriman). */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fungsi MURNI: apakah pesan pagi masih perlu dikirim hari ini?
 * Memakai penanda tanggal SENDIRI (`last_greeting_date`), terpisah dari ringkasan tugas.
 * @param {string|null} lastGreetingDate Tanggal (YYYY-MM-DD WIB) kirim terakhir.
 * @param {import('dayjs').Dayjs} [reference]
 */
export function shouldSendMorningGreeting(lastGreetingDate, reference = now()) {
  return lastGreetingDate !== dateKey(reference);
}

/**
 * Fungsi MURNI: apakah sekarang masih boleh catch-up pesan pagi?
 * Benar bila sudah lewat jam kirim (mis. 06.30) tetapi belum lewat `BATAS_TERLAMBAT_JAM`.
 * @param {import('dayjs').Dayjs} [reference]
 */
export function isMorningCatchUpTime(reference = now()) {
  const sendAt = reference
    .hour(MORNING_HOUR)
    .minute(MORNING_MINUTE)
    .second(0)
    .millisecond(0);
  return !reference.isBefore(sendAt) && reference.hour() < BATAS_TERLAMBAT_JAM;
}

/**
 * Fungsi MURNI: pilih indeks variasi SELAMAT_PAGI secara acak, tetapi TIDAK sama
 * dengan indeks yang dipakai kemarin (`lastIdx`).
 * @param {number|null} lastIdx
 * @param {number} count Jumlah variasi (harus > 1 agar pasti berbeda).
 * @param {() => number} [random]
 * @returns {number}
 */
export function pickGreetingIndex(lastIdx, count, random = Math.random) {
  if (!Number.isInteger(count) || count <= 0) return 0;
  if (count === 1) return 0;
  if (!Number.isInteger(lastIdx) || lastIdx < 0 || lastIdx >= count) {
    return Math.floor(random() * count);
  }
  // Geser 1..count-1 langkah dari indeks kemarin, sehingga dijamin berbeda.
  const offset = 1 + Math.floor(random() * (count - 1));
  return (lastIdx + offset) % count;
}

/**
 * Kirim pesan semangat pagi ke tiap penerima ON yang belum menerimanya hari ini (WIB).
 * - Tidak digabung dengan ringkasan tugas (penanda & isi terpisah).
 * - Tandai terkirim HANYA setelah sukses; gagal/koneksi putus -> dicoba lagi nanti.
 * - Jeda acak 1-3 detik antar pengiriman; satu user gagal tidak menghentikan yang lain.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {import('dayjs').Dayjs} [reference]
 * @param {{minDelayMs?:number,maxDelayMs?:number,aktif?:boolean}} [opts] Khusus tes: atur jeda / sakelar.
 * @returns {Promise<number>} jumlah pesan terkirim
 */
export async function runMorningGreetingCheck(sendMessage, reference = now(), opts = {}) {
  // Sakelar config: bila mati, tidak mengirim apa pun (tanpa error).
  const aktif = opts.aktif ?? PESAN_PAGI_AKTIF;
  if (!aktif) return 0;

  // Hanya Senin-Jumat (WIB). Sabtu (6) & Minggu (0) dilewati.
  const dow = reference.day();
  if (dow === 0 || dow === 6) return 0;

  // Cegah tumpang tindih (mis. cron 06.30 & catch-up pada menit yang sama).
  if (isMorningRunning) return 0;
  isMorningRunning = true;

  const minDelay = opts.minDelayMs ?? 1000;
  const maxDelay = opts.maxDelayMs ?? 3000;
  const delayFn = () => minDelay + Math.floor(Math.random() * Math.max(0, maxDelay - minDelay + 1));

  const todayKey = dateKey(reference);
  let sent = 0;

  try {
    const targets = getMorningGreetingTargets();

    for (const target of targets) {
      try {
        if (!shouldSendMorningGreeting(target.last_greeting_date, reference)) continue;

        const idx = pickGreetingIndex(target.last_greeting_idx, SELAMAT_PAGI.length);
        await sendMessage(target.user_jid, SELAMAT_PAGI[idx]);
        // Tandai SETELAH berhasil terkirim (tanggal + indeks variasi).
        markMorningGreetingSent(target.user_jid, todayKey, idx);
        sent += 1;

        if (sent < targets.length) await sleep(delayFn());
      } catch (err) {
        console.error(
          `[scheduler] gagal mengirim pesan pagi ke ${target.user_jid}:`,
          err?.message ?? err,
        );
      }
    }

    return sent;
  } finally {
    isMorningRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* Pengingat jadwal H-1 (jam 19.00 WIB)                                */
/* ------------------------------------------------------------------ */

/**
 * Fungsi MURNI: apakah pengingat jadwal masih perlu dikirim hari ini?
 * Memakai penanda tanggal sendiri (`last_schedule_reminder_date`).
 * @param {string|null} lastDate Tanggal (YYYY-MM-DD WIB) kirim terakhir.
 * @param {import('dayjs').Dayjs} [reference]
 */
export function shouldSendScheduleReminder(lastDate, reference = now()) {
  return lastDate !== dateKey(reference);
}

/**
 * Fungsi MURNI: apakah sekarang masih boleh catch-up pengingat jadwal?
 * Benar bila sudah lewat jam kirim (19.00) tetapi belum lewat `BATAS_TERLAMBAT_JADWAL_JAM`.
 * @param {import('dayjs').Dayjs} [reference]
 */
export function isScheduleCatchUpTime(reference = now()) {
  const sendAt = reference
    .hour(SCHEDULE_HOUR)
    .minute(SCHEDULE_MINUTE)
    .second(0)
    .millisecond(0);
  return !reference.isBefore(sendAt) && reference.hour() < BATAS_TERLAMBAT_JADWAL_JAM;
}

/**
 * Fungsi MURNI: susun teks pengingat jadwal BESOK (urut jam mulai).
 * @param {object[]} entries Baris jadwal untuk hari besok.
 * @param {import('dayjs').Dayjs} [reference] Waktu acuan (default: sekarang WIB).
 * @param {string|null} [shiftType] Jenis shift besok (pagi/siang/malam/libur), bila ada.
 * @returns {string|null} null bila besok tidak ada jadwal (jangan kirim).
 */
export function buildScheduleReminderText(entries, reference = now(), shiftType = null) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return null;

  const besok = reference.add(1, 'day');
  const sorted = [...list].sort((a, b) => {
    const at = a.start_time ? 0 : 1;
    const bt = b.start_time ? 0 : 1;
    if (at !== bt) return at - bt; // entri tanpa jam tampil di akhir
    return String(a.start_time).localeCompare(String(b.start_time));
  });

  const header = pick([
    `Halo ${sapa()} 💕 Ini jadwalmu besok ya, biar bisa siap-siap dari sekarang ✨`,
    `Pengingat manis buat ${sapa()} 🌸 Besok jadwalmu seperti ini ya`,
    `Peluk jauh buat ${sapa()} 🤗 Ini jadwal besokmu ya`,
  ]);

  const body = sorted
    .map((e) => {
      const loc = e.location ? ` 📍${e.location}` : '';
      if (!e.start_time) return `• ${e.title}${loc}`;
      return `• ${e.start_time}${e.end_time ? `–${e.end_time}` : ''} ${e.title}${loc}`;
    })
    .join('\n');

  const shiftNote = shiftType ? `\n\nBesok shift ${shiftType} ya ${sapa()} 💕` : '';
  return `${header}\n\n📅 *Jadwal besok, ${humanDate(besok)}*\n\n${body}${shiftNote}\n\n${pick(SEMANGAT)}`;
}

/**
 * Kirim pengingat jadwal BESOK ke tiap user yang mengaktifkan pengingat,
 * punya jadwal besok, dan belum menerimanya hari ini (WIB).
 * - Tandai terkirim HANYA setelah sukses; gagal/koneksi putus -> dicoba lagi.
 * - Jeda acak 1-3 detik antar pengiriman; satu user gagal tidak menghentikan yang lain.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {import('dayjs').Dayjs} [reference]
 * @param {{minDelayMs?:number,maxDelayMs?:number}} [opts] Khusus tes: atur jeda.
 * @returns {Promise<number>} jumlah pengingat terkirim
 */
export async function runScheduleReminderCheck(sendMessage, reference = now(), opts = {}) {
  if (isScheduleRunning) return 0;
  isScheduleRunning = true;

  const minDelay = opts.minDelayMs ?? 1000;
  const maxDelay = opts.maxDelayMs ?? 3000;
  const delayFn = () => minDelay + Math.floor(Math.random() * Math.max(0, maxDelay - minDelay + 1));

  const todayKey = dateKey(reference);
  const besok = tomorrowDayOfWeek(reference);
  const besokKey = dateKey(reference.add(1, 'day'));
  let sent = 0;

  try {
    const users = getUsersWithSchedules();

    for (const userJid of users) {
      try {
        if (!scheduleReminderEnabled(userJid)) continue;

        const state = getUserState(userJid);
        if (!shouldSendScheduleReminder(state?.last_schedule_reminder_date, reference)) continue;

        // Entri mingguan besok + entri bertanggal (specific_date) yang jatuh besok.
        const entries = [
          ...getSchedulesByDay(userJid, besok),
          ...getSchedulesBySpecificDate(userJid, besokKey),
        ];
        const shiftRow = getShiftByDate(userJid, besokKey);
        const text = buildScheduleReminderText(entries, reference, shiftRow?.shift_type ?? null);
        if (!text) continue; // besok tidak ada jadwal -> jangan kirim apa pun

        await sendMessage(userJid, withPenutup(text));
        // Tandai SETELAH berhasil terkirim (cegah ganda walau bot restart).
        markScheduleReminderSent(userJid, todayKey);
        sent += 1;

        if (sent < users.length) await sleep(delayFn());
      } catch (err) {
        console.error(
          `[scheduler] gagal mengirim pengingat jadwal ke ${userJid}:`,
          err?.message ?? err,
        );
      }
    }

    return sent;
  } finally {
    isScheduleRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* Shift otomatis                                                      */
/* ------------------------------------------------------------------ */

/**
 * Apakah jenis shift ini boleh dikirim otomatis?
 * @param {string} type Jenis shift.
 * @param {{aktif?:boolean,liburAktif?:boolean}} [opts] Khusus tes: menimpa sakelar config.
 */
export function shiftSendAllowed(type, opts = {}) {
  const aktif = opts.aktif ?? SHIFT_PESAN_AKTIF;
  if (!aktif) return false;
  const liburAktif = opts.liburAktif ?? SHIFT_LIBUR_KIRIM;
  if (type === 'libur' && !liburAktif) return false;
  return true;
}

/** Jam:menit kirim untuk satu jenis shift -> {hour, minute}. */
export function shiftSendAt(type) {
  const raw = String(SHIFT_JAM_KIRIM?.[type] ?? '00:00').trim().split(':');
  return { hour: Number(raw[0]) || 0, minute: Number(raw[1]) || 0 };
}

/** Daftar teks shift untuk satu jenis. */
export function shiftTextList(type) {
  return type === 'pagi'
    ? SHIFT_PAGI
    : type === 'siang'
      ? SHIFT_SIANG
      : type === 'malam'
        ? SHIFT_MALAM
        : SHIFT_LIBUR;
}

/** Teks pesan otomatis untuk satu jenis shift (dipilih acak dari config). */
export function buildShiftText(type, lastIdx = null) {
  const list = shiftTextList(type);
  if (!Array.isArray(list) || !list.length) return '';
  return list[pickGreetingIndex(lastIdx, list.length)];
}

/** Jenis shift yang valid untuk pola mingguan. */
const SHIFT_VALID_TYPES = ['pagi', 'siang', 'malam', 'libur'];

/**
 * Isi tabel `shifts` untuk 7 hari ke depan (mulai HARI INI) sesuai pola mingguan.
 * - Tanggal yang SUDAH punya shift (input manual lewat chat) tidak pernah ditimpa.
 * - Idempoten (unik `user_jid` + `shift_date`): aman dipanggil berkali-kali.
 * - Penerima kosong / pola tidak valid / entri tidak valid: dilewati + peringatan log.
 * @param {{now?:import('dayjs').Dayjs, recipients?:string[], pattern?:object, aktif?:boolean, liburKirim?:boolean}} [opts]
 * @returns {number} jumlah shift baru yang diisi
 */
export function applyShiftPattern(opts = {}) {
  const reference = opts.now ?? now();
  const recipients = opts.recipients === undefined ? SHIFT_POLA_PENERIMA : opts.recipients;
  const pattern = opts.pattern === undefined ? SHIFT_POLA_MINGGUAN : opts.pattern;
  const aktif = opts.aktif ?? (SHIFT_POLA_AKTIF && SHIFT_PESAN_AKTIF);
  if (!aktif) return 0;
  const liburKirim = opts.liburKirim ?? SHIFT_LIBUR_KIRIM;

  if (!Array.isArray(recipients) || recipients.length === 0) {
    console.warn('[scheduler] pola shift: penerima kosong, dilewati.');
    return 0;
  }

  const valid =
    pattern &&
    typeof pattern === 'object' &&
    !Array.isArray(pattern) &&
    [1, 2, 3, 4, 5, 6, 7].some((d) => SHIFT_VALID_TYPES.includes(pattern[d]));
  if (!valid) {
    console.warn('[scheduler] pola shift: pola tidak valid, dilewati.');
    return 0;
  }

  let filled = 0;
  for (const userJid of recipients) {
    if (!userJid || typeof userJid !== 'string') {
      console.warn('[scheduler] pola shift: JID penerima tidak valid, dilewati.');
      continue;
    }
    for (let i = 0; i < 7; i += 1) {
      const day = reference.add(i, 'day');
      const key = dateKey(day);
      const dow = dayNumberOf(day);
      const type = pattern[dow];
      if (!SHIFT_VALID_TYPES.includes(type)) {
        console.warn(`[scheduler] pola shift: entri hari ${dow} tidak valid, dilewati.`);
        continue;
      }
      if (type === 'libur' && !liburKirim) continue; // libur dimatikan -> jangan diisi
      if (getShiftByDate(userJid, key)) continue; // sudah ada (manual menang)
      upsertShift(userJid, key, type);
      filled += 1;
    }
  }
  return filled;
}

/**
 * Kirim pesan shift otomatis SEKALI per user per tanggal pada/setelah jam kirim.
 * - Penanda `last_sent_date` mencegah ganda walau bot restart.
 * - Catch-up: kirim bila sudah lewat jam kirim TAPI belum lewat `SHIFT_CATCHUP_JAM` jam.
 * - Tandai terkirim HANYA setelah sukses; gagal/koneksi putus -> dicoba lagi.
 * - Variasi teks dipilih acak tapi TIDAK sama dengan yang terakhir dikirim (per jenis).
 * - Jeda acak 1-3 detik antar pengiriman; try-catch per user.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {import('dayjs').Dayjs} [reference]
 * @param {{minDelayMs?:number,maxDelayMs?:number,maxLateHours?:number,aktif?:boolean,liburAktif?:boolean}} [opts] Khusus tes.
 * @returns {Promise<number>} jumlah pesan shift terkirim
 */
export async function runShiftCheck(sendMessage, reference = now(), opts = {}) {
  if (!(opts.aktif ?? SHIFT_PESAN_AKTIF)) return 0;
  if (isShiftRunning) return 0;
  isShiftRunning = true;

  const minDelay = opts.minDelayMs ?? 1000;
  const maxDelay = opts.maxDelayMs ?? 3000;
  const delayFn = () => minDelay + Math.floor(Math.random() * Math.max(0, maxDelay - minDelay + 1));
  const maxLateHours = opts.maxLateHours ?? SHIFT_CATCHUP_JAM;
  const todayKey = dateKey(reference);
  let sent = 0;

  try {
    const rows = getShiftsOnDate(todayKey);
    for (const row of rows) {
      try {
        if (!shiftSendAllowed(row.shift_type, opts)) continue;
        if (row.last_sent_date === todayKey) continue; // sudah terkirim hari ini

        const { hour, minute } = shiftSendAt(row.shift_type);
        const sendAt = reference.hour(hour).minute(minute).second(0).millisecond(0);
        if (reference.isBefore(sendAt)) continue; // belum waktunya
        // Catch-up: lewat jam kirim tapi sudah lebih dari maxLateHours -> lewati.
        if (reference.diff(sendAt, 'hour', true) > maxLateHours) continue;

        const list = shiftTextList(row.shift_type);
        const lastIdx = getShiftTextIndex(row.user_jid, row.shift_type);
        const idx = pickGreetingIndex(lastIdx, list.length);
        await sendMessage(row.user_jid, list[idx]);
        markShiftSent(row.user_jid, todayKey); // tandai SETELAH berhasil
        setShiftTextIndex(row.user_jid, row.shift_type, idx);
        sent += 1;

        if (sent < rows.length) await sleep(delayFn());
      } catch (err) {
        console.error(`[scheduler] gagal mengirim shift ke ${row.user_jid}:`, err?.message ?? err);
      }
    }

    return sent;
  } finally {
    isShiftRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* Penjadwalan                                                         */
/* ------------------------------------------------------------------ */

/**
 * Jalankan scheduler.
 * @param {(jid: string, text: string) => Promise<any>} sendMessage
 * @param {() => boolean} [isReady] Cek koneksi; bila false, siklus dilewati.
 */
export function startScheduler(sendMessage, isReady) {
  if (cronTask) return cronTask;

  // Sekali saat bot start: bereskan jadwal duplikat semua user (idempoten).
  try {
    dedupeAllSchedules();
  } catch (err) {
    console.error('[scheduler] gagal dedupe jadwal:', err?.message ?? err);
  }

  // Sekali saat bot start: bersihkan jadwal kadaluwarsa (tanpa pesan).
  try {
    cleanupExpiredSchedules();
  } catch (err) {
    console.error('[scheduler] gagal membersihkan jadwal kadaluwarsa:', err?.message ?? err);
  }

  // Sekali saat bot start: hapus shift yang tanggalnya sudah lewat (tanpa pesan),
  // lalu isi pola shift mingguan 7 hari ke depan (tanggal manual tidak ditimpa).
  try {
    deletePastShifts();
  } catch (err) {
    console.error('[scheduler] gagal membersihkan shift kadaluwarsa:', err?.message ?? err);
  }
  try {
    applyShiftPattern();
  } catch (err) {
    console.error('[scheduler] gagal mengisi pola shift:', err?.message ?? err);
  }

  cronTask = cron.schedule(
    '* * * * *',
    () => {
      // Koneksi sedang putus -> lewati siklus tanpa crash.
      if (typeof isReady === 'function' && !isReady()) return;

      // Bersihkan entri jadwal bertanggal yang sudah lewat (+ retensi mingguan bila aktif).
      try {
        cleanupExpiredSchedules();
      } catch (err) {
        console.error('[scheduler] gagal membersihkan jadwal lampau:', err?.message ?? err);
      }

      runDueCheck(sendMessage).catch((err) =>
        console.error('[scheduler] error tak terduga:', err?.message ?? err),
      );

      // Catch-up pesan semangat pagi: ikut menangani koneksi yang baru (re)terhubung
      // (mis. reconnect) selama sudah lewat jam kirim & belum lewat BATAS_TERLAMBAT_JAM.
      // Dicek tiap menit; penanda tanggal mencegah terkirim dua kali sehari.
      const ref = now();
      if (isMorningCatchUpTime(ref)) {
        runMorningGreetingCheck(sendMessage, ref).catch((err) =>
          console.error('[scheduler] error catch-up pesan pagi:', err?.message ?? err),
        );
      }

      // Catch-up pengingat jadwal H-1: ikut menangani koneksi yang baru (re)terhubung
      // selama sudah lewat jam kirim (19.00) & belum lewat BATAS_TERLAMBAT_JADWAL_JAM.
      // Penanda tanggal mencegah terkirim dua kali sehari.
      if (isScheduleCatchUpTime(ref)) {
        runScheduleReminderCheck(sendMessage, ref).catch((err) =>
          console.error('[scheduler] error catch-up pengingat jadwal:', err?.message ?? err),
        );
      }

      // Pesan shift otomatis: kirim sekali per user per tanggal pada/setelah jam kirim.
      // Juga menangani catch-up (< SHIFT_CATCHUP_JAM) & tidak ganda (penanda tanggal).
      runShiftCheck(sendMessage, ref).catch((err) =>
        console.error('[scheduler] error pesan shift:', err?.message ?? err),
      );
    },
    { timezone: TIMEZONE },
  );

  summaryTask = cron.schedule(
    `0 ${SUMMARY_HOUR} * * *`,
    () => {
      if (typeof isReady === 'function' && !isReady()) return;
      runSummaryCheck(sendMessage).catch((err) =>
        console.error('[scheduler] error ringkasan pagi:', err?.message ?? err),
      );
    },
    { timezone: TIMEZONE },
  );

  // Cron TERPISAH untuk pesan semangat pagi (06.30 WIB) dengan penanda tanggal sendiri.
  morningTask = cron.schedule(
    JAM_PESAN_PAGI,
    () => {
      if (typeof isReady === 'function' && !isReady()) return;
      runMorningGreetingCheck(sendMessage).catch((err) =>
        console.error('[scheduler] error pesan pagi:', err?.message ?? err),
      );
    },
    { timezone: TIMEZONE },
  );

  // Cron TERPISAH untuk pengingat jadwal H-1 (19.00 WIB) dengan penanda tanggal sendiri.
  scheduleTask = cron.schedule(
    JAM_PENGINGAT_JADWAL,
    () => {
      if (typeof isReady === 'function' && !isReady()) return;
      runScheduleReminderCheck(sendMessage).catch((err) =>
        console.error('[scheduler] error pengingat jadwal:', err?.message ?? err),
      );
    },
    { timezone: TIMEZONE },
  );

  // Cron harian 00.05 WIB: bersihkan jadwal kadaluwarsa (bertanggal lewat + retensi mingguan)
  // sekaligus buang shift yang tanggalnya sudah lewat (tanpa pesan).
  cleanupTask = cron.schedule(
    '5 0 * * *',
    () => {
      try {
        cleanupExpiredSchedules();
      } catch (err) {
        console.error('[scheduler] error bersih-bersih jadwal:', err?.message ?? err);
      }
      try {
        deletePastShifts();
      } catch (err) {
        console.error('[scheduler] error bersih-bersih shift:', err?.message ?? err);
      }
      // Urutan: hapus shift lampau DULU, lalu isi pola 7 hari ke depan.
      try {
        applyShiftPattern();
      } catch (err) {
        console.error('[scheduler] error isi pola shift:', err?.message ?? err);
      }
    },
    { timezone: TIMEZONE },
  );

  // Catch-up: bot baru hidup antara jam 07.00–11.00 & ringkasan hari ini belum terkirim.
  const ref = now();
  const hour = ref.hour();
  if (
    typeof isReady === 'function' &&
    isReady() &&
    hour >= SUMMARY_HOUR &&
    hour < CATCHUP_END_HOUR
  ) {
    runSummaryCheck(sendMessage, ref).catch((err) =>
      console.error('[scheduler] error catch-up ringkasan:', err?.message ?? err),
    );
  }

  // Catch-up pesan pagi: bila sudah lewat jam kirim, belum terkirim hari ini,
  // dan belum lewat BATAS_TERLAMBAT_JAM -> kirim sekarang memakai socket terbaru.
  if (typeof isReady === 'function' && isReady() && isMorningCatchUpTime(ref)) {
    runMorningGreetingCheck(sendMessage, ref).catch((err) =>
      console.error('[scheduler] error catch-up pesan pagi:', err?.message ?? err),
    );
  }

  // Catch-up pengingat jadwal: bila sudah lewat jam 19.00, belum terkirim hari ini,
  // dan belum lewat BATAS_TERLAMBAT_JADWAL_JAM -> kirim sekarang memakai socket terbaru.
  if (typeof isReady === 'function' && isReady() && isScheduleCatchUpTime(ref)) {
    runScheduleReminderCheck(sendMessage, ref).catch((err) =>
      console.error('[scheduler] error catch-up pengingat jadwal:', err?.message ?? err),
    );
  }

  // Catch-up pesan shift: isi pola dulu (bila belum), lalu bila jam kirim sudah lewat
  // tapi belum lewat SHIFT_CATCHUP_JAM, kirim sekarang memakai socket terbaru.
  // Penanda tanggal mencegah terkirim ganda.
  if (typeof isReady === 'function' && isReady()) {
    try {
      applyShiftPattern();
    } catch (err) {
      console.error('[scheduler] error isi pola shift (catch-up):', err?.message ?? err);
    }
    runShiftCheck(sendMessage, ref).catch((err) =>
      console.error('[scheduler] error catch-up pesan shift:', err?.message ?? err),
    );
  }

  console.log(
    `[scheduler] aktif (${BOT_NAME}) — pengingat tiap menit, ringkasan pagi jam ${SUMMARY_HOUR}.00, ` +
      `pesan pagi jam ${MORNING_HOUR}.${String(MORNING_MINUTE).padStart(2, '0')}, ` +
      `& pengingat jadwal jam ${SCHEDULE_HOUR}.${String(SCHEDULE_MINUTE).padStart(2, '0')} (WIB).`,
  );
  return cronTask;
}

/** Hentikan scheduler (dipakai saat shutdown). */
export function stopScheduler() {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
  if (summaryTask) {
    summaryTask.stop();
    summaryTask = null;
  }
  if (morningTask) {
    morningTask.stop();
    morningTask = null;
  }
  if (scheduleTask) {
    scheduleTask.stop();
    scheduleTask = null;
  }
  if (cleanupTask) {
    cleanupTask.stop();
    cleanupTask = null;
  }
}
