// src/handler.js
// Logika pesan: mendengarkan event `messages.upsert`, mendeteksi intent
// (prioritas tetap sesuai spesifikasi), lalu membalas dalam bahasa Indonesia.
//
// Persona & semua template balasan terpusat di src/config.js + objek `replies`
// di bawah, supaya gaya bahasa mudah diubah tanpa menyentuh logika.

import { jidNormalizedUser, downloadMediaMessage } from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import {
  addTask,
  getActiveTasks,
  getAllTasks,
  getRecentDoneTasks,
  deleteTasksByIds,
  deleteDoneTasks,
  completeTasksByIds,
  updateTaskDeadline,
  updateTaskTitle,
  snoozeTask,
  rollRepeatForward,
  getDoneDates,
  countDoneBetween,
  countOverdueActive,
  countActiveTasks,
  clearRepeatRule,
  getAllSchedules,
  addSchedulesDetailed,
  deleteScheduleById,
  deleteSchedulesByDay,
  deleteAllSchedules,
  replaceAllSchedules,
  scheduleReminderEnabled,
  setScheduleReminder,
  upsertShift,
  getShiftsByUser,
  getShiftByDate,
  deleteAllShifts,
  insertFileRecord,
  getFilesByUser,
  getFileById,
  findFileByName,
  countFiles,
  totalFileBytes,
  deleteFileById,
  renameFile,
} from './database.js';
import {
  parseDeadline,
  parseRepeat,
  parseSchedule,
  parseShift,
  parseDayName,
  sanitizeInput,
  isTriggerOnly,
  stripTimePhrases,
} from './utils/parser.js';
import dayjs, {
  now,
  humanReadable,
  humanDate,
  humanTime,
  humanShort,
  dateKey,
  dayNumberOf,
  dayNameID,
  tomorrowDayOfWeek,
  toStorageFormat,
  fromStorageFormat,
  isPast,
  computeStreak,
  startOfWeek,
  TIMEZONE,
  HARI_MINGGU,
} from './utils/time.js';
import {
  sapa,
  pick,
  withPenutup,
  SEMANGAT,
  KANGEN,
  CAPE,
  SAYANG,
  GOODNIGHT,
  BOT_NAME,
  SHIFT_LABEL,
  FILES_DIR,
  FILE_ALLOWED_EXT,
  FILE_MAX_BYTES,
  FILE_MAX_COUNT,
  FILE_MAX_TOTAL_BYTES,
  FILE_CONFIRM_TTL_MS,
  FILE_LIST_TTL_MS,
  FILE_SEARCH_MAX,
} from './config.js';

/* ------------------------------------------------------------------ */
/* Konstanta                                                           */
/* ------------------------------------------------------------------ */

/** Batas tampilan judul (karakter). Judul tetap disimpan penuh. */
const TITLE_DISPLAY_MAX = 60;
/** Batas tampilan judul entri jadwal (karakter). Judul tetap disimpan penuh. */
const SCHEDULE_TITLE_MAX = 80;
/** Batas panjang baris agar tidak dianggap tugas lewat fallback waktu. */
const FALLBACK_MAX_LENGTH = 150;
/** Batas jumlah baris yang diproses pada input multi-baris. */
const MAX_MULTILINE = 20;
/** Batas karakter per pesan sebelum dipecah. */
const MESSAGE_CHUNK = 3500;
/** Masa berlaku konfirmasi hapus (2 menit). */
const CONFIRM_TTL_MS = 2 * 60 * 1000;

/** Logger senyap khusus pengunduhan media (agar log Baileys tidak berisik). */
const silentMediaLogger = pino({ level: 'silent' });

/* ------------------------------------------------------------------ */
/* Penyimpanan dokumen (folder datar `files/`)                         */
/* ------------------------------------------------------------------ */

// Folder aktif; bisa diubah lewat setFilesDir() (dipakai tes dgn folder sementara).
let filesDir = FILES_DIR;

/** Arahkan penyimpanan ke folder lain (dipakai tes; jangan di produksi). */
export function setFilesDir(dir) {
  filesDir = dir;
}

/** Folder penyimpanan yang sedang aktif. */
export function getFilesDir() {
  return filesDir;
}

/** Buat folder penyimpanan bila belum ada. */
export function ensureFilesDir() {
  fs.mkdirSync(filesDir, { recursive: true });
  return filesDir;
}

/** Ambil ekstensi (huruf kecil, tanpa titik) dari sebuah nama file. */
function extOf(fileName) {
  const m = /\.([A-Za-z0-9]+)\s*$/.exec(String(fileName ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}

/** Petakan mimetype umum ke ekstensi (cadangan bila nama tak punya ekstensi). */
function extFromMimetype(mimetype) {
  const map = {
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'text/plain': 'txt',
    'text/csv': 'csv',
  };
  return map[String(mimetype ?? '').toLowerCase()] ?? '';
}

/** Apakah ekstensi termasuk yang diizinkan? */
function isAllowedExt(ext) {
  return FILE_ALLOWED_EXT.includes(String(ext).toLowerCase());
}

/** Ukuran file manusiawi (mis. "1.2 MB"). */
function humanSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Bersihkan nama dari bullet / karakter tak terlihat & rapikan spasi. */
function cleanFileName(raw) {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // zero-width
    .replace(/[\u0000-\u001F\u007F]/g, ' ') // kontrol
    .replace(/^[\s\-•*·▪◦]+/, '') // bullet di awal
    .replace(/[\s\-•*·▪◦]+$/, '') // bullet di akhir
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* Template balasan (gaya manis, banyak varian acak)                   */
/* ------------------------------------------------------------------ */

/** Baris ringkas daftar tugas yang baru dibuat. */
function createdLines(created) {
  return created
    .map((t, i) => `${i + 1}. *${displayTitle(t.title)}* — ${humanReadable(t.remind_at)}`)
    .join('\n');
}

/** Contoh super ringkas di menu utama (menu utama harus <= 10 baris). */
const MENU_CONTOH = [
  '📝 tugas ipa besok jam 8 pagi',
  '📋 list tugas',
  '✅ 2 selesai / hapus 2',
  '📅 jadwal besok',
  '🕐 shift senin pagi, selasa siang',
  '📎 file lp keperawatan',
  '💌 semangat / capek / kangen',
];

/**
 * Balasan manis terakhir per user (kunci: `userJid:jenis`) supaya balasan
 * pesan manis tidak sama dua kali berturut-turut untuk user yang sama.
 */
const lastSweetReply = new Map();

/**
 * Pilih elemen acak dari `list`, hindari elemen yang sama dengan pilihan
 * terakhir untuk user+jenis yang sama. Tanpa userJid -> acak biasa.
 */
function pickSweet(list, userJid, kind) {
  if (!userJid) return pick(list);
  const key = `${userJid}:${kind}`;
  const last = lastSweetReply.get(key);
  let choice = pick(list);
  if (list.length > 1 && choice === last) {
    const idx = list.indexOf(choice);
    choice = list[(idx + 1) % list.length];
  }
  lastSweetReply.set(key, choice);
  return choice;
}

/**
 * Kumpulan template balasan. Semua fungsi mengembalikan string yang WAJIB
 * memuat salah satu panggilan di `PANGGILAN` (dijamin lewat `sapa()`), dan
 * memilih varian secara acak agar tidak monoton. 3 varian per jenis balasan.
 */
export const replies = {
  /* --- Menu / bantuan --------------------------------------------- */
  menu: () =>
    `Hai ${sapa()} 💕 ini yang bisa aku bantuin ya:\n` +
    MENU_CONTOH.join('\n') +
    `\nMau yang lengkap? Ketik *menu tugas*, *menu jadwal*, atau *menu file* ✨`,

  menuTugas: () =>
    `Hai ${sapa()} 💕 ini menu tugas ya:\n` +
    `📝 tambah: tugas ipa besok jam 8 pagi (bisa banyak, satu per baris)\n` +
    `📋 list tugas\n` +
    `✅ 2 selesai / selesai semua\n` +
    `🗑️ hapus 2 / hapus 1,3,5 / hapus semua\n` +
    `✏️ revisi 2 besok jam 8 pagi\n` +
    `⏰ tunda 30 menit\n` +
    `🔁 tiap hari / stop berulang 2\n` +
    `📜 riwayat tugas / 📊 statistik\n` +
    `Mau menu lain? Ketik *menu* ya ✨`,

  menuJadwal: () =>
    `Hai ${sapa()} 💕 ini menu jadwal ya:\n` +
    `📅 jadwal — lihat seminggu penuh\n` +
    `🗓️ jadwal besok / jadwal senin\n` +
    `🆕 jadwal baru lalu isi barisnya\n` +
    `🗑️ hapus jadwal 2 / reset jadwal\n` +
    `🔔 pengingat jadwal off (aku ingatkan H-1 jam 19.00)\n` +
    `🕐 shift senin pagi, selasa siang (buat shift kerja)\n` +
    `Contoh isi: senin shift pagi, selasa 07.00 anatomi\n` +
    `Mau menu lain? Ketik *menu* ya ✨`,

  menuFile: () =>
    `Hai ${sapa()} 💕 ini menu file ya:\n` +
    `📎 simpan: kirim dokumen + caption *simpan lp keperawatan*\n` +
    `🔎 cari: file lp keperawatan / cari file askep\n` +
    `📋 daftar file\n` +
    `📤 ambil: file 2\n` +
    `✏️ ganti file 2 jadi nama baru\n` +
    `🗑️ hapus file 2\n` +
    `(pdf, doc, docx, xls, xlsx, ppt, pptx, txt, csv • maks 20 MB)\n` +
    `Mau menu lain? Ketik *menu* ya ✨`,

  /* --- Tambah tugas ----------------------------------------------- */
  addOk: (title, when) =>
    pick([
      `Siap, ${sapa()}! Tugas *${displayTitle(title)}* sudah aku catat untuk *${when}* 📝 Semangat ya, ${sapa()} 💕`,
      `Oke, ${sapa()}! *${displayTitle(title)}* masuk daftar untuk *${when}* ✨ Aku jaga ya 🌸`,
      `Sudah aku simpan, ${sapa()} 📝 Tugas *${displayTitle(title)}* diingatkan pada *${when}* 💕`,
    ]),
  addMany: (created) =>
    pick([
      `Siap, ${sapa()}! ${created.length} tugas sudah aku catat sekaligus 📝💕\n\n${createdLines(created)}`,
      `Yeay, ${sapa()}! Semua sudah masuk daftar ✨ Ada ${created.length} tugas baru:\n\n${createdLines(created)}`,
      `Oke, ${sapa()}! Aku simpan ${created.length} tugas ini ya 🌸\n\n${createdLines(created)}`,
    ]),
  addRepeat: (title, when, ruleLabel) =>
    pick([
      `Siap, ${sapa()}! Tugas berulang *${displayTitle(title)}* sudah aku catat ${ruleLabel} 🔁💕\nMulai: *${when}*`,
      `Oke, ${sapa()}! Aku ingatkan *${displayTitle(title)}* ${ruleLabel} ya 🔁✨\nMulai: *${when}*`,
      `Sudah aku simpan, ${sapa()} 📝 *${displayTitle(title)}* akan berulang ${ruleLabel} mulai *${when}* 🔁💕`,
    ]),
  noTime: () =>
    pick([
      `Hmm, aku belum tahu waktunya nih, ${sapa()} 🤔\n\nSertakan waktu ya, contohnya:\n• "tugas beli galon besok jam 7 pagi" 💕`,
      `Maaf ya ${sapa()}, aku butuh waktu deadline-nya 🥺\n\nContoh: "ipa besok jam 6 sore" 🌸`,
      `Aku belum paham kapan tenggatnya, ${sapa()} ✨\n\nCoba tambahkan waktunya ya, misalnya "tugas matematika jumat jam 3 sore" 💕`,
    ]),
  noTitle: () =>
    pick([
      `Nama tugasnya belum ada nih, ${sapa()} 😅\n\nTulis juga nama tugasnya ya, misalnya: "tugas beli galon besok jam 7 pagi" 💕`,
      `Waktunya sudah kelihatan, tapi judul tugasnya mana ya, ${sapa()}? 🌸\n\nContoh: "tugas ipa besok jam 6 sore" ✨`,
      `Aku dapat waktunya, tapi belum ada judulnya, ${sapa()} 🥰\n\nCoba seperti ini ya: "tugas keperawatan besok jam 9 pagi" 💕`,
    ]),
  past: (when) =>
    pick([
      `Aduh, waktunya sudah lewat nih ${sapa()} ⏰ (*${when}*)\n\nCoba sebutkan waktu lain ya, misalnya "besok jam 7 pagi" 💕`,
      `Hmm, ${sapa()}... *${when}* sudah kelewat 🥺\n\nYuk pilih waktu yang masih di depan ya 🌸`,
      `Waktu *${when}* sudah berlalu, ${sapa()} ⏰\n\nSebutkan waktu baru yang masih akan datang ya 💕`,
    ]),

  /* --- Daftar & riwayat ------------------------------------------- */
  emptyList: () =>
    pick([
      `Belum ada tugas aktif nih ${sapa()} 🌸 Santai dulu ya, atau tambah tugas baru kapan saja 💕`,
      `Daftar tugasmu masih kosong, ${sapa()} ✨ Kalau mau, tinggal bilang aja ya 📝`,
      `Wah, belum ada tugas nih ${sapa()} 🌸 Yuk tambahkan, misalnya "tugas beli galon besok jam 7 pagi" 💕`,
    ]),
  listHeader: (count) =>
    pick([
      `📋 *Daftar Tugas Aktif* (${count}) — ini ya ${sapa()} 💕\n\n`,
      `🌸 Baik, ${sapa()}! Ini tugas aktifmu (${count}):\n\n`,
      `✨ Aku siapkan daftarnya ya, ${sapa()} (${count} tugas aktif):\n\n`,
    ]),
  listFooter: () =>
    pick([
      `\n\nKetik *hapus 2*, *2 selesai*, atau *revisi 2 besok jam 8 pagi* untuk mengelola ya ${sapa()} 💕`,
      `\n\nMau ubah atau kelola? Ketik misalnya *2 selesai* atau *hapus 2* ya ${sapa()} ✨`,
      `\n\nTanda 🔁 artinya tugas berulang. Ketik *tunda 30 menit* kalau mau aku ingatkan lagi ya ${sapa()} 💕`,
    ]),
  historyEmpty: () =>
    pick([
      `Belum ada tugas yang selesai nih ${sapa()} ✅\n\nKalau sudah dikerjakan, tandai dengan *[nama tugas] selesai* ya 💕`,
      `Riwayatmu masih kosong, ${sapa()} 🌸 Yuk selesaikan satu tugas biar tercatat ✨`,
      `Belum ada catatan selesai, ${sapa()} 🥰 Ayo mulai satu tugas, aku bangga sama usahamu 💕`,
    ]),
  historyHeader: (count) =>
    pick([
      `📋 *Riwayat Tugas Selesai* (${count}) — kamu hebat, ${sapa()} 💕\n\n`,
      `🌸 Ini pencapaianmu, ${sapa()}! (${count} tugas selesai):\n\n`,
      `✨ Keren banget, ${sapa()}! (${count} tugas sudah selesai):\n\n`,
    ]),

  /* --- Selesai ---------------------------------------------------- */
  doneOne: (title) =>
    pick([
      `Yeay, hebat banget kamu ${sapa()}! Tugas *${displayTitle(title)}* sudah selesai ✅✨`,
      `Mantap, ${sapa()}! *${displayTitle(title)}* sudah ditandai selesai ✅💕`,
      `Keren, ${sapa()}! *${displayTitle(title)}* beres ✅🌸`,
    ]),
  doneMany: (titles) =>
    pick([
      `Yeay, hebat banget ${sapa()}! ${titles.length} tugas sudah selesai ✅✨\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')}`,
      `Mantap, ${sapa()}! ${titles.length} tugas beres semua ✅💕\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')}`,
      `Wah, ${sapa()}! ${titles.length} tugas selesai sekaligus 🎉\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')}`,
    ]),
  praiseEmpty: () =>
    pick([
      `Semua tugas beres, kamu hebat banget ${sapa()} 🎉💕`,
      `Wah, daftarnya sudah kosong — kamu luar biasa, ${sapa()} 🎉✨`,
      `Bersih semua! Kamu keren, ${sapa()} 🎉🌸`,
    ]),

  /* --- Hapus ------------------------------------------------------ */
  deletedOne: (title) =>
    pick([
      `Oke, ${sapa()}! Tugas *${displayTitle(title)}* sudah aku hapus 🗑️`,
      `Sudah aku buang ya ${sapa()}, *${displayTitle(title)}* hilang dari daftar 🗑️💕`,
      `Sip, ${sapa()}! *${displayTitle(title)}* sudah aku bersihkan 🗑️✨`,
    ]),
  deletedMany: (titles) =>
    pick([
      `Oke, ${sapa()}! ${titles.length} tugas sudah aku hapus 🗑️\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')}`,
      `Sudah aku bersihkan ya ${sapa()} (${titles.length} tugas):\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')} 💕`,
      `Beres, ${sapa()}! ${titles.length} tugas hilang dari daftar 🗑️💕\n${titles.map((t) => `• ${displayTitle(t)}`).join('\n')}`,
    ]),
  confirm: (count, { all = false } = {}) => {
    const scope = all ? `semua ${count}` : `${count}`;
    return pick([
      `Yakin mau hapus ${scope} tugas, ${sapa()}? 🥺 Ketik *ya* untuk lanjut atau *batal* untuk membatalkan 💕`,
      `Hmm, ${sapa()}... ${scope} tugas bakal dihapus nih 🌸 Ketik *ya* kalau setuju, atau *batal* ya ✨`,
      `Beneran mau hapus ${scope} tugas, ${sapa()}? 🥺 Balas *ya* kalau yakin, *batal* kalau tidak 💕`,
    ]);
  },
  cancelled: () =>
    pick([
      `Oke, dibatalkan ya ${sapa()} 👍 Tidak ada yang dihapus 💕`,
      `Siap, aku batalkan ${sapa()} ✨ Tugasmu tetap aman 🌸`,
      `Baik, tidak jadi dihapus ya ${sapa()} 🥰 Aman semua 💕`,
    ]),

  /* --- Revisi deadline / judul ------------------------------------ */
  reviseOk: (title, from, to) =>
    pick([
      `Sudah aku geser ya ${sapa()} ✨\n*${displayTitle(title)}*\nDari: ${from}\nKe: ${to} 💕`,
      `Oke, waktunya aku ubah, ${sapa()} 🌸\n*${displayTitle(title)}*\nDari: ${from}\nKe: ${to} ✨`,
      `Beres, ${sapa()}! Deadline-nya sudah diperbarui 📝\n*${displayTitle(title)}*\nDari: ${from}\nKe: ${to} 💕`,
    ]),
  reviseTitle: (title, newTitle) =>
    pick([
      `Sip, judulnya sudah aku ganti ya ${sapa()} ✨\n*${displayTitle(title)}* ➜ *${displayTitle(newTitle)}* 💕`,
      `Oke, ${sapa()}! Nama tugasnya sudah diperbarui 🌸\n*${displayTitle(title)}* ➜ *${displayTitle(newTitle)}* ✨`,
      `Sudah aku ubah namanya, ${sapa()} 🥰\n*${displayTitle(title)}* ➜ *${displayTitle(newTitle)}* 💕`,
    ]),
  revisePast: () =>
    pick([
      `Aduh, waktunya sudah lewat nih ${sapa()} ⏰ Coba pilih waktu lain ya, misalnya "besok jam 8 pagi" 💕`,
      `Hmm, ${sapa()}... waktu itu sudah kelewat 🥺 Yuk pilih waktu yang masih di depan ya 🌸`,
      `Waktu barunya sudah berlalu, ${sapa()} ⏰ Sebutkan waktu yang masih akan datang ya 💕`,
    ]),
  reviseNoTime: () =>
    pick([
      `Mau aku ubah ke waktu yang mana, ${sapa()}? 🤔\n\nSertakan tanggal atau jamnya ya, misalnya "besok jam 8 pagi" 💕`,
      `Aku butuh waktu barunya nih, ${sapa()} ✨\n\nContoh: "revisi 2 jumat jam 3 sore" 🌸`,
      `Belum ada waktu barunya, ${sapa()} 🥰\n\nTulis seperti "revisi 2 besok jam 8 pagi" ya 💕`,
    ]),
  reviseChoose: () =>
    pick([
      `Mau revisi tugas yang mana, ${sapa()}? 🌸\n\nTulis nomor atau namanya ya, misalnya "revisi 2 besok jam 8 pagi" 💕`,
      `Boleh sebutkan tugasnya dulu, ${sapa()}? ✨\n\nContoh: "revisi matematika besok jam 8 pagi" 🌸`,
      `Tugas yang mana yang mau diubah, ${sapa()}? 🥰\n\nSebut nomor atau namanya ya 💕`,
    ]),
  reviseNotFound: (keyword) =>
    pick([
      `Aku nggak nemu tugas aktif *"${keyword}"* nih ${sapa()} 🤔 Coba tulis nama lain ya 💕`,
      `Hmm, ${sapa()}... tidak ada tugas aktif yang cocok dengan *"${keyword}"* 🌸`,
      `Belum ada tugas aktif bernama *"${keyword}"*, ${sapa()} 🥺 Ketik *list tugas* untuk lihat ya 💕`,
    ]),
  reviseNoNumber: (n, count) =>
    pick([
      `Nomor ${n} tidak ada, ${sapa()} 🤔 Kamu punya ${count} tugas aktif. Ketik *list tugas* untuk lihat nomornya 💕`,
      `Hmm ${sapa()}, tugas no. ${n} nggak ada. Cek *list tugas* ya (ada ${count} tugas aktif) 🌸`,
      `Nomor ${n} di luar daftar, ${sapa()} 🥺 Kamu punya ${count} tugas aktif, cek *list tugas* dulu ya 💕`,
    ]),
  reviseMultiple: (keyword, list) =>
    pick([
      `Ada beberapa tugas yang cocok dengan *"${keyword}"*, ${sapa()} 🌸\n\n${list}\n\nKetik *revisi [nomor]* untuk memilih ya 💕`,
      `Hmm, ada beberapa yang mirip nih ${sapa()} ✨\n\n${list}\n\nPilih salah satu dengan *revisi [nomor]* ya 💕`,
      `Beberapa tugas cocok dengan *"${keyword}"*, ${sapa()} 🥰\n\n${list}\n\nSebut nomornya ya, contoh *revisi 2 besok jam 8 pagi* 💕`,
    ]),

  /* --- Snooze / tunda pengingat ----------------------------------- */
  snoozeOk: (title, when) =>
    pick([
      `Oke ${sapa()}! Pengingat *${displayTitle(title)}* aku tunda ke *${when}* ⏰💕`,
      `Siap, ${sapa()}! *${displayTitle(title)}* akan aku ingatkan lagi pada *${when}* ✨`,
      `Sudah aku tunda ya ${sapa()} 💕 *${displayTitle(title)}* → *${when}*`,
    ]),
  snoozeChoose: () =>
    pick([
      `Mau aku tunda tugas yang mana, ${sapa()}? 🌸 Tulis nomornya ya, misalnya "tunda 2 30 menit" 💕`,
      `Aku belum tahu tugas mana yang mau ditunda nih ${sapa()} 🥺 Sebutkan nomornya ya, contoh "tunda 1 1 jam" ✨`,
      `Boleh sebutkan nomor tugasnya, ${sapa()}? Contoh: "tunda 2 besok" 💕`,
    ]),
  snoozeNoNumber: (n, count) =>
    pick([
      `Nomor ${n} tidak ada, ${sapa()} 🤔 Kamu punya ${count} tugas aktif. Ketik *list tugas* ya 💕`,
      `Hmm ${sapa()}, nomor ${n} tidak ketemu. Cek *list tugas* dulu ya (ada ${count} tugas) 🌸`,
      `Nomor ${n} di luar daftar, ${sapa()} 🥺 Ada ${count} tugas aktif nih 💕`,
    ]),

  /* --- Statistik & streak ----------------------------------------- */
  stat: ({ doneWeek, doneMonth, active, overdue, streak }) => {
    let praise;
    if (overdue >= 3) {
      praise = pick([
        `Ada ${overdue} tugas yang terlewat, tapi tenang aja ${sapa()} — pelan-pelan kita bereskan bareng ya 🤗`,
        `Jangan sedih ya ${sapa()} 💕 Beberapa tugas terlewat itu wajar, ayo kita kejar pelan-pelan 🌸`,
      ]);
    } else if (doneWeek >= 5 || doneMonth >= 15) {
      praise = pick([
        `Kamu produktif banget, ${sapa()}! Aku bangga banget sama kamu 🎉💕`,
        `Hebat luar biasa, ${sapa()}! Produktifnya bikin aku kagum ✨🥰`,
      ]);
    } else {
      praise = pick([
        `Terus melangkah ya ${sapa()}, yang penting konsisten 💪💕`,
        `Kamu sudah jalan sejauh ini, ${sapa()} — pelan tapi pasti 🌸`,
      ]);
    }
    return (
      `📊 *Statistik ${sapa()}* 💕\n\n` +
      `✅ Selesai minggu ini: ${doneWeek}\n` +
      `🗓️ Selesai bulan ini: ${doneMonth}\n` +
      `⏳ Tugas aktif: ${active}\n` +
      `⚠️ Tugas terlewat: ${overdue}\n` +
      `🔥 Streak: ${streak} hari\n\n` +
      praise
    );
  },

  /* --- Jadwal mingguan -------------------------------------------- */
  scheduleHeader: (count) =>
    pick([
      `🌸 Ini jadwal mingguanmu ya, ${sapa()} 💕\n\n📅 *Jadwal Mingguan* (${count})`,
      `✨ Aku siapkan jadwalmu, ${sapa()} 🥰\n\n📅 *Jadwal Mingguan* (${count})`,
      `💕 Ini dia jadwal kamu, ${sapa()}\n\n📅 *Jadwal Mingguan* (${count})`,
    ]),
  scheduleDayHeader: (dayName, count) =>
    pick([
      `🌸 Ini jadwal hari *${dayName}*, ${sapa()} 💕\n\n📅 *Jadwal ${dayName}* (${count})`,
      `✨ Jadwal *${dayName}* kamu ya, ${sapa()} 🥰\n\n📅 *Jadwal ${dayName}* (${count})`,
      `💕 Aku catat jadwal *${dayName}* ini, ${sapa()}\n\n📅 *Jadwal ${dayName}* (${count})`,
    ]),
  scheduleEmpty: () =>
    pick([
      `Belum ada jadwal yang tercatat nih ${sapa()} 🌸\n\n` +
        `Kirim seperti ini ya:\n*jadwal baru*\nsenin\n08.00 Keperawatan Dasar ruang 201\n10.00 Anatomi 💕`,
      `Jadwalmu masih kosong, ${sapa()} ✨\n\n` +
        `Coba tulis:\n*jadwal baru*\nselasa 08.00–10.00 Farmakologi\nselasa 13.00 Anatomi ruang 3 🥰`,
      `Aku belum punya jadwal kamu, ${sapa()} 🌸\n\n` +
        `Contoh kirimnya:\n*jadwal senin 08.00 Keperawatan 1* 💕`,
    ]),
  scheduleGuide: () =>
    pick([
      `Hmm, aku belum nangkep baris jadwalnya nih, ${sapa()} 🤔\n\n` +
        `Formatnya seperti ini ya:\n*nama hari* di barisnya sendiri, lalu baris jam:\n\nsenin\n08.00 Keperawatan Dasar ruang 201\n10.00–12.00 Anatomi\n\n` +
        `Atau satu baris: *jadwal senin 08.00 Keperawatan 1* 💕`,
      `Aku belum paham barisnya, ${sapa()} 🥺\n\n` +
        `Tulis nama hari dulu, lalu jam dan judul:\nselasa\n08.00 Farmakologi\n13.00 Anatomi ruang 3 💕`,
      `Formatnya belum cocok nih ${sapa()} 🌸\n\n` +
        `Contoh yang benar:\n*jadwal senin 08.00-10.00 anatomi ruang 3* 🥰`,
    ]),
  scheduleSaved: (count) =>
    pick([
      `Siap ${sapa()}! Jadwalnya sudah aku catat ya ✨ Sekarang ada ${count} jadwal 💕`,
      `Oke ${sapa()}, sudah aku simpan 📅 Total ${count} jadwal tercatat 🥰`,
      `Sudah tersimpan, ${sapa()}! Ada ${count} jadwal dalam daftarmu 🌸`,
    ]),
  scheduleSavedMixed: (added, skipped) =>
    pick([
      `Siap ${sapa()}! ${added} jadwal baru aku catat 💕 ${skipped} yang sudah ada aku lewati ya ✨`,
      `Oke ${sapa()}, masuk ${added} jadwal baru 🥰 ${skipped} baris yang sama sudah ada, jadi aku skip ya 🌸`,
      `Sudah aku simpan, ${sapa()}! ${added} baru, ${skipped} kembar aku lewati biar rapi 💕`,
    ]),
  scheduleAllDuplicate: (skipped) =>
    pick([
      `Hehe jadwalnya sama persis kok ${sapa()} 💕 ${skipped} baris tadi sudah ada semua, jadi nggak aku tambah lagi ya ✨`,
      `Tenang ${sapa()}, itu jadwal yang sudah tercatat semua 🥰 Aku nggak dobel-dobel, santai aja 🌸`,
      `Jadwalnya udah ada semua ${sapa()}, nggak aku tambah biar nggak numpuk 💕`,
    ]),
  scheduleFooter: () =>
    pick([
      `Aku akan ingatkan tiap jam 19.00 untuk jadwal besok ya ${sapa()} 💕`,
      `Tenang, aku ingatkan tiap jam 19.00 soal jadwal besok ya ${sapa()} 🥰`,
      `Nanti aku kabari tiap jam 19.00 untuk jadwal besok ya ${sapa()} ✨`,
    ]),
  scheduleConfirmReplace: (oldCount, newCount) =>
    pick([
      `Kamu sudah punya ${oldCount} jadwal nih ${sapa()} 🥺 Kalau lanjut, jadwal lama akan DIGANTI dengan ${newCount} jadwal baru. Ketik *ya* untuk lanjut atau *batal* ya 💕`,
      `Hmm ${sapa()}... ini bakal mengganti ${oldCount} jadwal lamamu dengan ${newCount} jadwal baru 🌸 Ketik *ya* kalau setuju, *batal* kalau tidak 💕`,
      `Jadwal lamamu (${oldCount}) akan aku ganti jadi ${newCount} jadwal baru ya ${sapa()}? Balas *ya* atau *batal* 💕`,
    ]),
  scheduleConfirmReset: (count) =>
    pick([
      `Yakin mau hapus SEMUA ${count} jadwal, ${sapa()}? 🥺 Ketik *ya* untuk lanjut atau *batal* ya 💕`,
      `Hmm ${sapa()}, ${count} jadwalmu bakal terhapus semua nih 🌸 Ketik *ya* kalau setuju, *batal* kalau tidak ✨`,
      `Beneran mau hapus seluruh ${count} jadwal, ${sapa()}? 🥺 Balas *ya* kalau yakin, *batal* kalau tidak 💕`,
    ]),
  scheduleConfirmDay: (dayName, count) =>
    pick([
      `Hapus ${count} jadwal hari *${dayName}*, ${sapa()}? 🥺 Ketik *ya* atau *batal* ya 💕`,
      `Hmm ${sapa()}, jadwal hari *${dayName}* (${count}) bakal aku hapus nih 🌸 Ketik *ya* kalau setuju ✨`,
      `Yakin hapus jadwal hari *${dayName}*, ${sapa()}? Balas *ya* atau *batal* 💕`,
    ]),
  scheduleDeleted: (count) =>
    pick([
      `Oke ${sapa()}! ${count} jadwal sudah aku hapus 🗑️💕`,
      `Sudah aku buang ya ${sapa()}, ${count} jadwal hilang dari daftar 🗑️✨`,
      `Beres, ${sapa()}! ${count} jadwal sudah aku bersihkan 🗑️💕`,
    ]),
  scheduleDeletedDay: (dayName, count) =>
    pick([
      `Oke ${sapa()}! ${count} jadwal hari *${dayName}* sudah aku hapus 🗑️💕`,
      `Sudah aku bersihkan ya ${sapa()}, jadwal hari *${dayName}* (${count}) hilang dari daftar 🗑️✨`,
      `Beres, ${sapa()}! Jadwal hari *${dayName}* sudah aku kosongkan 🗑️💕`,
    ]),
  scheduleDeletedAll: (count) =>
    pick([
      `Oke ${sapa()}! Seluruh jadwalmu (${count}) sudah aku hapus 🗑️💕`,
      `Sudah aku bersihkan semua ya ${sapa()}, ${count} jadwal hilang dari daftar 🗑️✨`,
      `Beres, ${sapa()}! Semua jadwal sudah aku hapus 🗑️💕`,
    ]),
  scheduleNoNumber: (nums, total) =>
    pick([
      `Nomor ${nums} tidak ada, ${sapa()} 🤔 Jadwalmu ada ${total}. Ketik *jadwal* untuk lihat nomornya ya 💕`,
      `Hmm ${sapa()}, nomor ${nums} tidak ketemu. Cek *jadwal* dulu ya (ada ${total} jadwal) 🌸`,
      `Nomor ${nums} di luar daftar, ${sapa()} 🥺 Ada ${total} jadwal nih 💕`,
    ]),
  scheduleDayEmpty: (dayName) =>
    pick([
      `Hari *${dayName}* belum ada jadwal nih ${sapa()} 🌸 Santai dulu ya 💕`,
      `Jadwal hari *${dayName}* masih kosong, ${sapa()} ✨ Kalau mau, tambahkan ya 📅`,
      `Wah, hari *${dayName}* belum ada jadwal, ${sapa()} 🌸 Aku catat kalau kamu kirim 💕`,
    ]),
  scheduleReminderOn: () =>
    pick([
      `Oke ${sapa()}! Pengingat jadwal aku nyalakan lagi ya 📅💕 Nanti aku kabari tiap jam 19.00 soal jadwal besok`,
      `Siap, ${sapa()} ✨ Pengingat jadwal aktif kembali, tiap jam 19.00 ya 🥰`,
      `Sudah aku nyalakan ya ${sapa()} 🌸 Besok malam kamu bakal dapat pengingat jadwal dari aku 💕`,
    ]),
  scheduleReminderOff: () =>
    pick([
      `Siap, ${sapa()} 🥰 Pengingat jadwal aku matikan dulu ya. Nyalakan lagi dengan *pengingat jadwal on*`,
      `Oke, ${sapa()}! Pengingat jadwal dimatikan 🌙 Kalau mau lagi, ketik *pengingat jadwal on* ya 💕`,
      `Baik, ${sapa()} — pengingat jadwal tidak aku kirim dulu 🌸 Kapan pun bisa dinyalakan lagi 💕`,
    ]),
  schedulePastNote: () =>
    pick([
      `Oh iya ${sapa()}, beberapa tanggal sudah lewat, aku lewati ya 🌸`,
      `Catatan kecil buat ${sapa()} 💕 ada tanggal yang sudah lewat, itu aku lewati ya`,
      `${sapa()}, ada tanggal yang sudah lewat — aku lewati ya biar rapi 🥰`,
    ]),

  /* --- Shift ------------------------------------------------------ */
  shiftSaved: (entries, total) =>
    pick([
      `Siap ${sapa()}! Shiftnya sudah aku catat ya 💕 ${entries.length} shift baru masuk, total sekarang ${total} ✨`,
      `Oke ${sapa()}, shift udah aku simpan 📅 ${entries.length} masuk, totalnya jadi ${total} 🥰`,
      `Sudah tercatat, ${sapa()}! ${entries.length} shift aku simpan, sekarang ada ${total} shift 🌸`,
    ]),
  shiftList: (entries) =>
    pick([
      `Ini shift kamu ya ${sapa()} 💕\n\n${shiftLines(entries)}`,
      `Aku catat shiftmu begini, ${sapa()} ✨\n\n${shiftLines(entries)}`,
      `Nih jadwal shift kamu, ${sapa()} 🥰\n\n${shiftLines(entries)}`,
    ]),
  shiftEmpty: () =>
    pick([
      `Belum ada shift yang aku catat nih ${sapa()} 🌸\n\nCoba kirim: *shift senin pagi, selasa siang* 💕`,
      `Shiftmu masih kosong, ${sapa()} ✨\n\nTulis seperti: *shift jumat malam, sabtu libur* 🥰`,
      `Aku belum punya data shift kamu, ${sapa()} 🌸\n\nContoh: *shift senin sore* 💕`,
    ]),
  shiftGuide: () =>
    pick([
      `Hmm aku belum nangkep shiftnya nih, ${sapa()} 🤔\n\nTulis hari lalu jenisnya ya, contoh: *shift senin pagi, selasa siang* 💕`,
      `Formatnya belum pas, ${sapa()} 🥺\n\nContoh: *shift jumat malam, minggu libur* ✨`,
      `Coba seperti ini ya ${sapa()} 🌸\n\n*shift senin pagi, selasa sore, rabu malam* 🥰`,
    ]),
  shiftDeleted: (count) =>
    pick([
      `Oke ${sapa()}! ${count} data shift sudah aku hapus 🗑️💕 Pola mingguannya nanti aku isi otomatis lagi ya ✨`,
      `Sudah aku bersihkan ya ${sapa()}, ${count} shift hilang dari daftar ✨ Tenang, pola mingguan bakal keisi otomatis lagi 🥰`,
      `Beres, ${sapa()}! Shiftnya sudah aku kosongkan (${count}) 🗑️ Nanti pola mingguannya aku isi ulang otomatis ya 💕`,
    ]),
  shiftConfirmDelete: (count) =>
    pick([
      `Yakin mau hapus semua ${count} shift, ${sapa()}? 🥺 Ketik *ya* atau *batal* ya 💕 (nanti pola mingguannya aku isi otomatis lagi)`,
      `Hmm ${sapa()}, ${count} shiftmu bakal aku hapus semua nih 🌸 Ketik *ya* kalau setuju ✨ pola mingguannya bakal keisi otomatis lagi ya`,
      `Beneran mau reset ${count} shift, ${sapa()}? Balas *ya* atau *batal* 💕 pola mingguannya nanti aku isi otomatis lagi ya`,
    ]),
  shiftChanged: (dayName, label) =>
    pick([
      `Oke ${sapa()}! Shift hari *${dayName}* aku ubah jadi ${label} ya 💕`,
      `Sudah aku ganti, ${sapa()} ✨ Hari *${dayName}* jadi ${label} 🥰`,
      `Beres ${sapa()}! Shift *${dayName}* sekarang ${label} 💕`,
    ]),
  shiftDayEmpty: () =>
    pick([
      `Hari itu belum ada shiftnya, ${sapa()} 🌸 Santai aja ya 💕`,
      `Wah belum ada catatan shift untuk hari itu, ${sapa()} ✨`,
      `Shift hari itu masih kosong, ${sapa()} 🥰 Belum aku catat 💕`,
    ]),

  /* --- Simpan & cari dokumen (file) ------------------------------- */
  fileSaved: (name, size) =>
    pick([
      `Yeay ${sapa()}! File *${name}* (${size}) sudah aku simpan ya 📎💕`,
      `Sip ${sapa()}! *${name}* (${size}) aman tersimpan sama aku ✨`,
      `Sudah masuk, ${sapa()}! File *${name}* (${size}) aku jaga baik-baik 🥰`,
    ]),
  fileReplaced: (name, size) =>
    pick([
      `Oke ${sapa()}! File *${name}* yang lama aku ganti dengan yang baru (${size}) ya 🔄💕`,
      `Sudah aku perbarui, ${sapa()} ✨ *${name}* (${size}) sekarang versi terbaru 🥰`,
      `Beres ${sapa()}! *${name}* (${size}) aku timpa dengan yang baru ya 💕`,
    ]),
  fileNotDocument: () =>
    pick([
      `Hmm ${sapa()}, aku cuma bisa nyimpen dokumen (pdf, doc, xls, ppt, txt, csv) ya 📎🌸`,
      `Maaf ya ${sapa()} 🥺 yang itu bukan dokumen. Coba kirim file dokumennya ya 💕`,
      `Aku belum bisa nyimpen gambar/video/audio/stiker, ${sapa()} 📎✨ Kirim dokumen aja ya 🥰`,
    ]),
  fileBadExt: () =>
    pick([
      `Jenis file itu belum aku dukung, ${sapa()} 🥺 Yang bisa: pdf, doc, docx, xls, xlsx, ppt, pptx, txt, csv 📎💕`,
      `Hmm ekstensinya belum boleh nih ${sapa()} 🌸 Coba pdf/doc/xls/ppt/txt/csv ya ✨`,
      `Belum bisa nyimpen tipe itu, ${sapa()} 📎 Yang aku dukung cuma dokumen kantoran & teks ya 💕`,
    ]),
  fileTooBig: (maxMb) =>
    pick([
      `Filenya kegedean ${sapa()} 🥺 Batasnya ${maxMb} MB aja ya 📎💕`,
      `Aduh ${sapa()}, file ini lewat ${maxMb} MB 🌸 Coba kompres dulu ya ✨`,
      `Belum bisa, ${sapa()} 🥺 Ukurannya lebih dari ${maxMb} MB. Kirim yang lebih kecil ya 💕`,
    ]),
  fileTooMany: (max) =>
    pick([
      `Penyimpananmu udah penuh ${sapa()} 🥺 Maksimal ${max} file ya. Hapus beberapa dulu ya 📎💕`,
      `Hmm udah ${max} file nih ${sapa()} 🌸 Coba hapus yang nggak perlu dulu ya ✨`,
      `Belum bisa nambah, ${sapa()} 📎 Batas ${max} file sudah tercapai. Hapus dulu ya 💕`,
    ]),
  fileQuotaFull: () =>
    pick([
      `Ruang penyimpananmu hampir penuh ${sapa()} 🥺 Totalnya udah nyampe 1 GB. Hapus beberapa dulu ya 📎💕`,
      `Udah kepenuhan nih ${sapa()} 🌸 Total file kamu udah 1 GB. Bersihin dulu ya ✨`,
      `Belum bisa nyimpen lagi, ${sapa()} 📎 Total filenya udah 1 GB. Hapus dulu beberapa ya 💕`,
    ]),
  fileSaveFailed: () =>
    pick([
      `Aduh ${sapa()}, filenya belum berhasil aku simpan 🥺 Coba kirim ulang ya 💕`,
      `Hmm ${sapa()}, kayaknya gagal ke simpan deh 🌸 Coba kirim ulang ya ✨`,
      `Belum berhasil, ${sapa()} 🥺 Kirim ulang filenya ya, nanti aku coba lagi 💕`,
    ]),
  fileListHeader: (n) =>
    pick([
      `Ini ${n} file kamu ya ${sapa()} 📎💕`,
      `Ada ${n} file tersimpan, ${sapa()} ✨ ini daftarnya 🥰`,
      `Nih file-file kamu (${n}), ${sapa()} 📎🌸`,
    ]),
  fileListEmpty: () =>
    pick([
      `Belum ada file yang aku simpan nih ${sapa()} 🌸 Kirim dokumen + caption *simpan nama file* ya 💕`,
      `Kamu belum punya file tersimpan, ${sapa()} ✨ Coba kirim dokumen terus tulis *simpan lp keperawatan* 🥰`,
      `Aku belum punya file kamu, ${sapa()} 📎 Kirim dokumennya ya, nanti aku simpan 💕`,
    ]),
  fileSearchNone: (kw) =>
    pick([
      `Aku nggak nemu file *${kw}* nih ${sapa()} 🥺 Coba ketik *daftar file* ya 💕`,
      `Belum ada file dengan *${kw}*, ${sapa()} 🌸 Cek *daftar file* dulu yuk ✨`,
      `Hmm file *${kw}* belum ada, ${sapa()} 📎 Ketik *daftar file* ya 🥰`,
    ]),
  fileSearchMany: (kw, list) =>
    pick([
      `Ada beberapa file yang cocok dengan *${kw}*, ${sapa()} 🌸\n\n${list}\n\nKetik *file [nomor]* buat ambil satu ya 💕`,
      `Hmm banyak yang mirip nih ${sapa()} ✨\n\n${list}\n\nPilih pakai *file [nomor]* ya 🥰`,
      `Beberapa file cocok dengan *${kw}*, ${sapa()} 📎\n\n${list}\n\nKetik *file [nomor]* buat yang kamu mau 💕`,
    ]),
  fileGuide: () =>
    pick([
      `Hmm aku belum nangkep, ${sapa()} 🤔 Contohnya: *file lp keperawatan* atau *daftar file* 💕`,
      `Coba seperti ini ya ${sapa()} 🌸 *file lp keperawatan*, *daftar file*, atau *hapus file 2* ✨`,
      `Formatnya belum pas, ${sapa()} 📎 Contoh: *cari file askep* atau *file 2* 🥰`,
    ]),
  fileChooseNumber: () =>
    pick([
      `Sebutin nomornya ya ${sapa()} 🌸 Contoh: *file 2* 💕`,
      `Yang mana, ${sapa()}? Ketik *file* + nomornya, misal *file 3* ✨`,
      `Pilih pakai nomor ya ${sapa()} 📎 Contoh: *file 1* 🥰`,
    ]),
  fileNoNumber: (nums, total) =>
    pick([
      `Nomor ${nums} belum ada, ${sapa()} 🤔 Kamu punya ${total} file. Ketik *daftar file* ya 💕`,
      `Hmm ${sapa()}, nomor ${nums} nggak ada. Ada ${total} file tersimpan 🌸`,
      `Nomor ${nums} di luar daftar, ${sapa()} 🥺 Totalnya ${total} file ya 💕`,
    ]),
  fileDeleted: (name) =>
    pick([
      `Oke ${sapa()}! File *${name}* sudah aku hapus ya 🗑️💕`,
      `Sudah aku buang, ${sapa()} ✨ *${name}* hilang dari daftar 🥰`,
      `Beres ${sapa()}! *${name}* sudah aku bersihkan 🗑️💕`,
    ]),
  fileDeleteConfirm: (name) =>
    pick([
      `Yakin mau hapus file *${name}*, ${sapa()}? 🥺 Ketik *ya* atau *batal* ya 💕`,
      `Hmm ${sapa()}, *${name}* bakal aku hapus nih 🌸 Balas *ya* kalau setuju ✨`,
      `Beneran hapus *${name}*, ${sapa()}? Ketik *ya* atau *batal* 💕`,
    ]),
  fileRenameOk: (oldName, newName) =>
    pick([
      `Oke ${sapa()}! *${oldName}* sudah aku ganti jadi *${newName}* ya ✏️💕`,
      `Sudah aku ubah, ${sapa()} ✨ *${oldName}* ➜ *${newName}* 🥰`,
      `Beres ${sapa()}! Namanya sekarang *${newName}* 💕`,
    ]),
  fileMissingOnDisk: (name) =>
    pick([
      `Hmm ${sapa()}, file *${name}* kayaknya udah nggak ada di penyimpanan 🥺 Aku rapikan datanya ya 💕`,
      `Maaf ya ${sapa()}, file *${name}* hilang dari penyimpanan 🌸 Aku bersihkan catatannya ya ✨`,
      `Filenya udah nggak ketemu, ${sapa()} 🥺 *${name}* aku hapus dari daftar ya 💕`,
    ]),
  fileSent: (name) =>
    pick([
      `Nih filenya ya ${sapa()} 📎💕`,
      `Ini *${name}* yang kamu minta, ${sapa()} ✨`,
      `Aku kirim ya, ${sapa()} 📎🥰`,
    ]),

  /* --- Stop berulang ---------------------------------------------- */
  stopRepeatOk: (title) =>
    pick([
      `Oke ${sapa()}! Pengulangan *${displayTitle(title)}* sudah aku hentikan 🔁➡️✅ Tugasnya tetap ada sebagai tugas biasa ya, dan tidak akan membuat kejadian berikutnya 💕`,
      `Sudah aku matikan pengulangannya ya ${sapa()} ✨ *${displayTitle(title)}* kini tugas biasa (tidak dihapus) dan tidak membuat kejadian baru 🥰`,
      `Beres, ${sapa()}! *${displayTitle(title)}* tidak lagi berulang 🔁 Tugasnya tetap ada, hanya pengulangannya yang aku hentikan 💕`,
    ]),
  stopRepeatNotRepeat: (title) =>
    pick([
      `Tugas *${displayTitle(title)}* itu memang tidak berulang nih ${sapa()} 🌸 Jadi tidak ada pengulangan yang perlu dihentikan 💕`,
      `Hmm ${sapa()}, *${displayTitle(title)}* bukan tugas berulang ✨ Tidak ada yang aku ubah ya 🥰`,
      `*${displayTitle(title)}* tidak punya aturan berulang, ${sapa()} 🌸 Jadi tugas ini memang sudah tugas biasa 💕`,
    ]),
  stopRepeatChoose: () =>
    pick([
      `Tugas yang mana yang mau dihentikan pengulangannya, ${sapa()}? 🌸 Tulis nomor atau namanya ya, misalnya *stop berulang 2* 💕`,
      `Boleh sebutkan tugasnya, ${sapa()}? ✨ Contoh: *stop berulang 2* atau *stop ulang senam* 🥰`,
      `Aku belum tahu tugas mana nih ${sapa()} 🥺 Sebut nomor atau namanya ya, contoh *hentikan berulang 1* 💕`,
    ]),
  stopRepeatNoNumber: (n, count) =>
    pick([
      `Nomor ${n} tidak ada, ${sapa()} 🤔 Kamu punya ${count} tugas aktif. Ketik *list tugas* ya 💕`,
      `Hmm ${sapa()}, nomor ${n} tidak ketemu. Cek *list tugas* dulu ya (ada ${count} tugas) 🌸`,
      `Nomor ${n} di luar daftar, ${sapa()} 🥺 Ada ${count} tugas aktif nih 💕`,
    ]),
  stopRepeatNotFound: (keyword) =>
    pick([
      `Aku nggak nemu tugas aktif *"${keyword}"* nih ${sapa()} 🤔 Coba tulis nama lain ya 💕`,
      `Hmm, tidak ada tugas aktif yang cocok dengan *"${keyword}"*, ${sapa()} 🌸`,
      `Belum ada tugas aktif bernama *"${keyword}"*, ${sapa()} 🥺 Ketik *list tugas* ya 💕`,
    ]),

  /* --- Pesan manis ------------------------------------------------- */
  semangat: (userJid) => {
    const line = pickSweet(SEMANGAT, userJid, 'semangat');
    return pick([
      `${line}\n\nKamu selalu bisa, ${sapa()} 💕`,
      `${sapa()}... ${line}\n\nAku di sini nemenin kamu ya 🥰`,
      `Dengar ya ${sapa()} 💕\n${line}`,
    ]);
  },
  kangen: (userJid) => {
    const line = pickSweet(KANGEN, userJid, 'kangen');
    return pick([
      `${line}\n\n${sapa()} 🥰`,
      `${sapa()}, ${line}`,
      `${line}\n\nPesan manis buat ${sapa()} 💕`,
    ]);
  },
  capek: (userJid) => {
    const line = pickSweet(CAPE, userJid, 'capek');
    return pick([
      `${line}\n\nPelan-pelan ya ${sapa()} 🌸`,
      `${sapa()}... ${line}\n\nAku di sini nemenin ya 🥰`,
      `${line}\n\nIstirahat dulu ya ${sapa()} 💕`,
    ]);
  },
  sayang: (userJid) => {
    const line = pickSweet(SAYANG, userJid, 'sayang');
    return pick([
      `${line}\n\n${sapa()} 💖`,
      `${sapa()}, ${line}`,
      `${line}\n\nBuat ${sapa()} 🥰`,
    ]);
  },
  goodnight: (userJid) => {
    const line = pickSweet(GOODNIGHT, userJid, 'goodnight');
    return pick([
      `${line}\n\n${sapa()} 🌙`,
      `${sapa()}, ${line}`,
      `${line}\n\nTidur nyenyak ya ${sapa()} 💕`,
    ]);
  },

  /* --- Tidak dikenali --------------------------------------------- */
  unknown: () =>
    pick([
      `Maaf ya ${sapa()}, aku belum paham maksudnya 🥺 Ketik *menu* biar aku bantu jelaskan 💕`,
      `Hmm, ${sapa()}... aku masih belum paham 🌸 Coba ketik *menu* ya, nanti aku bantu ✨`,
      `Aduh maaf ${sapa()}, aku belum mengerti 🥺 Ketik *menu* untuk lihat panduannya ya 💕`,
    ]),
  unknownComplete: (keyword) =>
    pick([
      `Aku nggak nemu tugas aktif *"${keyword}"* nih ${sapa()} 🤔 Coba tulis nama lain ya 💕`,
      `Hmm, tidak ada tugas aktif yang cocok dengan *"${keyword}"*, ${sapa()} 🌸`,
      `Belum ada tugas aktif bernama *"${keyword}"*, ${sapa()} 🥺 Ketik *list tugas* ya 💕`,
    ]),
  unknownDelete: (keyword) =>
    pick([
      `Aku nggak nemu tugas *"${keyword}"* nih ${sapa()} 🤔 Coba tulis nama lain ya 💕`,
      `Hmm, tidak ada tugas yang cocok dengan *"${keyword}"*, ${sapa()} 🌸`,
      `Tugas *"${keyword}"* belum ada, ${sapa()} 🥺 Cek *list tugas* dulu ya 💕`,
    ]),
  chooseTask: () =>
    pick([
      `Mau memilih yang mana, ${sapa()}? 🌸 Tulis nomor atau nama tugasnya ya 💕`,
      `Boleh sebutkan tugasnya, ${sapa()}? ✨ Contoh: "selesai 2" atau "hapus 2" 💕`,
      `Tugasnya yang mana, ${sapa()}? 🥰 Sebut nomor atau namanya ya 💕`,
    ]),
  noNumber: (nums, total) =>
    pick([
      `Nomor ${nums} tidak ada, ${sapa()} 🤔 Kamu punya ${total} tugas aktif. Ketik *list tugas* ya 💕`,
      `Hmm ${sapa()}, nomor ${nums} nggak ada. Cek *list tugas* dulu ya (ada ${total} tugas) 🌸`,
      `Nomor ${nums} di luar daftar, ${sapa()} 🥺 Ada ${total} tugas aktif nih 💕`,
    ]),
  ambiguous: (keyword, list, action) =>
    pick([
      `Ada beberapa tugas yang cocok dengan *"${keyword}"*, ${sapa()} 🌸\n\n${list}\n\n${action}`,
      `Hmm, beberapa tugas mirip nih ${sapa()} ✨\n\n${list}\n\n${action}`,
      `Beberapa tugas cocok dengan *"${keyword}"*, ${sapa()} 🥰\n\n${list}\n\n${action}`,
    ]),
};

/* ------------------------------------------------------------------ */
/* Ekspresi & util intent                                              */
/* ------------------------------------------------------------------ */

// Kata pemicu tugas (kata utuh). JANGAN pakai flag g agar .test() tidak stateful.
const RE_TASK_TRIGGER = /\b(?:tugas|pr|deadline|dl)\b/i;
const RE_TASK_TRIGGER_G = /\b(?:tugas|pr|deadline|dl)\b/gi;

const RE_INTENT_DELETE_G = /\b(?:hapus|batalkan|bersihkan)\b/gi;
const RE_INTENT_DONE_G = /\b(?:selesai|sudah|udah|beres)\b/gi;

// Intent revisi (prioritas: setelah Bantuan/Daftar, sebelum Hapus/Selesai).
const RE_INTENT_REVISE_START = /^\s*(?:revisi|ubah|ganti|geser|pindah|reschedule|undur|majukan)\b/i;
const RE_INTENT_REVISE_G = /\b(?:revisi|ubah|ganti|geser|pindah|reschedule|undur|majukan)\b/gi;

// Deteksi apakah teks memuat keterangan tanggal / jam (untuk revisi parsial).
const RE_HAS_HOUR =
  /\b(?:jam|pukul)\b|\b\d{1,2}[.:]\d{2}\b|\b\d{1,2}\s*(?:pagi|siang|sore|malam|subuh)\b/i;
const RE_HAS_DATE =
  /\b(?:besok|lusa|nanti|hari ini|minggu depan|minggu ini|pekan depan|senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des|tanggal|tgl)\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/i;

// Perubahan judul: "… judul jadi <teks>" / "… nama jadi <teks>".
const RE_JUDUL = /\b(?:judul|nama)\b\s*(?:jadi|menjadi|ke|=>|:)?\s*(.+)$/i;

// Awal ekspresi waktu (dipakai untuk memisahkan selector dari bagian waktu).
const RE_TIME_START = new RegExp(
  '\\b(?:besok|lusa|nanti|hari ini|minggu depan|minggu ini|pekan depan' +
    '|senin|selasa|rabu|kamis|jumat|jum\'at|sabtu|minggu' +
    '|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember' +
    '|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des' +
    '|jam|pukul|tanggal|tgl)\\b' +
    '|\\b\\d{1,2}\\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)\\b' +
    '|\\b\\d{1,2}[.:]\\d{2}\\b' +
    '|\\b\\d{1,2}\\s*(?:pagi|siang|sore|malam|subuh)\\b' +
    '|\\b\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?\\b',
  'i',
);

// Kata bantu waktu/tanggal yang dibuang dari judul.
const TIME_HELPER_RE = /\b(?:jadi|ke|menjadi|pada)\b/gi;

const YES_RE = /^(?:ya|iya|yakin|yup|yes|lanjut|oke|ok)\b/;
const NO_RE = /^(?:batal|batalkan|tidak|tdk|nggak|engga|gak|ga|no)\b/;

// Kata kunci perintah "lihat daftar".
const LIST_KEYWORDS = ['list tugas', 'lihat tugas', 'daftar tugas', 'apa aja tugas'];

// Intent tunda pengingat (snooze).
const RE_INTENT_SNOOZE = /\b(?:tunda|snooze|ingatkan\s+lagi)\b/i;
const STAT_KEYWORDS = ['statistik', 'progress', 'progres'];
const SEMANGAT_KEYWORDS = ['semangat', 'semangatin aku'];
const CAPE_KEYWORDS = ['capek', 'lelah', 'cape', 'ngantuk', 'stres'];
const KANGEN_KEYWORDS = ['kangen', 'miss you', 'rindu'];
const SAYANG_KEYWORDS = ['i love you', 'love you', 'sayang', 'cinta'];
const GOODNIGHT_KEYWORDS = ['selamat malam', 'good night', 'met bobo', 'tidur dulu'];

// Intent jadwal mingguan: pesan diawali "jadwal" (kata utuh) atau varian perintahnya.
// Dicek SETELAH Bantuan dan SEBELUM Daftar/Hapus/Selesai/Revisi/Tambah.
const RE_SCHEDULE_INTENT =
  /^\s*(?:lihat\s+jadwal|hapus\s+(?:semua\s+|seluruh\s+)?jadwal|reset\s+jadwal|ganti\s+jadwal|pengingat\s+jadwal|jadwal)\b/i;

// Baris yang HANYA berisi nama hari (untuk "hapus jadwal senin").
const RE_DAY_ONLY =
  /^(?:hari\s+)?(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|sen|sel|rab|kam|jum|sab|min)\s*:?\s*$/i;

// Intent stop berulang: "stop berulang 2" / "hentikan berulang 2" / "berhenti ulang 2" / "stop ulang senam".
const RE_STOP_REPEAT = /^\s*(?:stop|hentikan|berhenti)\s+(?:berulang|ulang)\b\s*(.*)$/i;

// Konfirmasi tertunda (hapus berbahaya), kunci: user_jid.
const pendingConfirmations = new Map();

// Konfirmasi aksi jadwal (ganti seluruh / hapus semua / hapus per hari), kunci: user_jid.
const pendingSchedule = new Map();

// Konfirmasi hapus/reset shift, kunci: user_jid.
const pendingShift = new Map();

// Konfirmasi hapus file, kunci: user_jid -> { id, name, expiresAt }.
const pendingFileDelete = new Map();

// Daftar file terakhir yang ditampilkan, kunci: user_jid -> { ids:number[], expiresAt }.
const lastFileList = new Map();

/**
 * Ingatan tugas terakhir yang pengingatnya dikirim bot, kunci: user_jid.
 * Dipakai fitur snooze tanpa nomor ("tunda 30 menit").
 */
export const lastReminded = new Map();

/** Catat tugas terakhir yang pengingatnya baru dikirim (dipanggil scheduler). */
export function rememberRemindedTask(userJid, taskId) {
  if (!userJid || !Number.isInteger(taskId)) return;
  lastReminded.set(userJid, taskId);
}

/** Ada kata kunci yang muncul di teks? */
function containsAny(text, keywords) {
  return keywords.some((k) => text.includes(k));
}

/**
 * Cocokkan perintah pesan manis: teks persis salah satu kata kunci, atau
 * pesan pendek (<= 3 kata) yang memuat salah satu kata kunci.
 */
function matchesSweetWord(lower, keywords) {
  const t = lower.trim();
  if (!t) return false;
  if (keywords.includes(t)) return true;
  const words = t.split(/\s+/).filter(Boolean);
  return words.length <= 3 && keywords.some((k) => t.includes(k));
}

/** Buang kata pemicu tugas dari sebuah string. */
function stripTaskTriggers(str) {
  return str.replace(RE_TASK_TRIGGER_G, ' ').replace(/\s+/g, ' ').trim();
}

/** Potong judul untuk ditampilkan (simpan tetap penuh di DB). */
export function displayTitle(title) {
  const t = String(title ?? '');
  return t.length > TITLE_DISPLAY_MAX ? `${t.slice(0, TITLE_DISPLAY_MAX)}…` : t;
}

/**
 * Apakah ini perintah "lihat daftar" yang valid?
 * Menurut spesifikasi, pesan yang diawali "list tugas" tetapi berisi lebih dari
 * satu baris atau lebih dari 6 kata dianggap chat biasa (bukan perintah).
 */
export function isListCommand(text) {
  const lower = String(text ?? '').toLowerCase();
  if (!containsAny(lower, LIST_KEYWORDS)) return false;
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length > 1) return false;
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  return words.length <= 6;
}

/* ------------------------------------------------------------------ */
/* Evaluasi satu baris sebagai tugas                                   */
/* ------------------------------------------------------------------ */

/**
 * Periksa apakah satu baris bisa dijadikan tugas.
 * @param {string} text
 * @param {{force?:boolean}} [opts] force = abaikan batas panjang (mode multi-baris
 *  yang diawali baris pemicu saja).
 * @returns {{ok:true,title:string,date:import('dayjs').Dayjs,repeatRule:string|null}
 *  | {ok:false,error:'no-time'|'no-title'|'past'|'too-long'|'not-task',date?:any,title?:string}}
 */
export function evaluateTaskLine(text, { force = false } = {}) {
  const trimmed = sanitizeInput(text);
  const hasTrigger = RE_TASK_TRIGGER.test(trimmed);

  // Teks panjang tanpa kata pemicu → jangan dianggap tugas (cegah paste tak sengaja).
  if (!hasTrigger && !force && trimmed.length > FALLBACK_MAX_LENGTH) {
    return { ok: false, error: 'too-long' };
  }

  // Tugas berulang dideteksi lebih dulu (mis. "senam setiap senin jam 6 pagi").
  const repeat = parseRepeat(trimmed);
  const parsed = repeat
    ? { date: repeat.date, cleanedTitle: repeat.cleanedTitle }
    : parseDeadline(trimmed);

  if (!parsed) {
    return { ok: false, error: hasTrigger ? 'no-time' : 'not-task' };
  }
  if (!parsed.cleanedTitle) {
    return { ok: false, error: 'no-title', date: parsed.date };
  }
  if (isPast(parsed.date)) {
    return { ok: false, error: 'past', date: parsed.date, title: parsed.cleanedTitle };
  }
  return {
    ok: true,
    title: parsed.cleanedTitle,
    date: parsed.date,
    repeatRule: repeat?.rule ?? null,
  };
}

const ERROR_REASON = {
  'no-time': 'waktunya belum kebaca',
  'no-title': 'judulnya belum ada',
  past: 'waktunya udah lewat',
  'too-long': 'teksnya kepanjangan & tanpa kata tugas',
};

/**
 * Rencanakan pemrosesan input multi-baris (FUNGSI MURNI, tanpa DB).
 * Perilaku:
 *  - Baris yang hanya berisi kata pemicu dilewati DIAM-DIAM (tidak dihitung
 *    sebagai tugas dan tidak dilaporkan sebagai gagal).
 *  - Bila baris PERTAMA hanya kata pemicu, seluruh baris berikutnya dianggap
 *    tugas meski tanpa kata pemicu sendiri (asal punya waktu).
 * @param {string[]} lines
 * @returns {{tasks:Array<{title:string,date:any}>, errors:Array<{line:string,reason:string}>}}
 */
export function planTaskLines(lines) {
  const list = (lines ?? []).map((s) => String(s ?? '').trim()).filter(Boolean);
  const firstIsTriggerOnly = list.length > 0 && isTriggerOnly(list[0]);
  const body = firstIsTriggerOnly ? list.slice(1) : list;
  const force = firstIsTriggerOnly;

  const tasks = [];
  const errors = [];

  for (const line of body) {
    if (isTriggerOnly(line)) continue; // (b) dilewati diam-diam
    const res = evaluateTaskLine(line, { force });
    if (res.ok) {
      tasks.push({ title: res.title, date: res.date, repeatRule: res.repeatRule ?? null });
    } else if (res.error && res.error !== 'not-task') {
      errors.push({ line, reason: ERROR_REASON[res.error] ?? 'belum kebaca' });
    }
  }

  return { tasks, errors };
}

/* ------------------------------------------------------------------ */
/* Tampilan daftar tugas                                               */
/* ------------------------------------------------------------------ */

/** Susun isi daftar, dikelompokkan per tanggal. Nomor berurutan global. */
export function buildListBody(tasks, { done = false } = {}) {
  const groups = [];
  let current = null;

  tasks.forEach((task, i) => {
    const key = dateKey(task.remind_at);
    if (!current || current.key !== key) {
      current = { key, date: humanDate(task.remind_at), lines: [] };
      groups.push(current);
    }

    const overdue = !done && isPast(task.remind_at);
    const icon = done ? '✅' : overdue ? '⚠️' : '⏳';
    const repeatIcon = task.repeat_rule ? ' 🔁' : '';
    let line = `${i + 1}. ${icon} ${displayTitle(task.title)}${repeatIcon} — ${humanTime(task.remind_at)}`;
    if (overdue) line += ' (terlewat)';
    current.lines.push(line);
  });

  return groups.map((g) => `📅 *${g.date}*\n${g.lines.join('\n')}`).join('\n\n');
}

/** Kirim pesan panjang dengan memecahnya bila lebih dari MESSAGE_CHUNK. */
async function sendLong(reply, text) {
  if (text.length <= MESSAGE_CHUNK) return reply(text);

  const parts = [];
  let buf = '';
  for (const line of text.split('\n')) {
    const candidate = buf ? `${buf}\n${line}` : line;
    if (candidate.length > MESSAGE_CHUNK && buf) {
      parts.push(buf);
      buf = line;
    } else {
      buf = candidate;
    }
  }
  if (buf) parts.push(buf);

  for (const part of parts) await reply(part);
}

async function handleList(userJid, reply) {
  const tasks = getActiveTasks(userJid);
  if (!tasks.length) return reply(replies.emptyList());

  const body = buildListBody(tasks);
  await sendLong(reply, `${replies.listHeader(tasks.length)}${body}${replies.listFooter()}`);
}

async function handleHistory(userJid, reply) {
  const tasks = getRecentDoneTasks(userJid, 10);
  if (!tasks.length) return reply(replies.historyEmpty());

  const body = buildListBody(tasks, { done: true });
  await sendLong(reply, `${replies.historyHeader(tasks.length)}${body}`);
}

/* ------------------------------------------------------------------ */
/* Parser pilihan (nomor / semua / kata kunci)                         */
/* ------------------------------------------------------------------ */

/**
 * Ambil daftar nomor dari teks, mendukung rentang "2-4" dan daftar "1,3,5" / "1 3 5" / "1 dan 3".
 * @returns {number[]}
 */
export function extractNumbers(text) {
  const nums = new Set();

  const rangeRe = /(\d+)\s*-\s*(\d+)/g;
  let m;
  while ((m = rangeRe.exec(text)) !== null) {
    let a = parseInt(m[1], 10);
    let b = parseInt(m[2], 10);
    if (a > b) [a, b] = [b, a];
    if (b - a > 50) continue; // hindari rentang tak wajar
    for (let i = a; i <= b; i += 1) nums.add(i);
  }

  const rest = text.replace(rangeRe, ' ');
  const numRe = /\d+/g;
  while ((m = numRe.exec(rest)) !== null) nums.add(parseInt(m[0], 10));

  return [...nums];
}

/**
 * Uraikan pilihan tugas dari teks perintah.
 * @param {string} text
 * @param {'delete'|'complete'} kind
 * @returns {{type:'numbers',numbers:number[]}
 *  | {type:'all'}
 *  | {type:'all-keyword',keyword:string}
 *  | {type:'keyword',keyword:string}
 *  | {type:'done'}
 *  | null}
 */
export function parseSelection(text, kind) {
  const lower = (text ?? '').toLowerCase();

  // Hapus semua tugas yang sudah selesai.
  if (/yang\s+sudah\s+selesai|bersihkan\s+riwayat/.test(lower)) {
    return { type: 'done' };
  }

  const intentRe = kind === 'delete' ? RE_INTENT_DELETE_G : RE_INTENT_DONE_G;
  const base = lower.replace(intentRe, ' ');

  // "semua" / "semua <kata kunci>"
  const semua = base.match(/\bsemua\b\s*(.*)$/);
  if (semua) {
    const rest = stripTaskTriggers(semua[1]);
    if (rest) return { type: 'all-keyword', keyword: rest };
    return { type: 'all' };
  }

  const numbers = extractNumbers(base);
  if (numbers.length) return { type: 'numbers', numbers };

  const keyword = stripTaskTriggers(base);
  if (keyword) return { type: 'keyword', keyword };

  return null;
}

/** Cari tugas dengan pencocokan substring dua arah, case-insensitive. */
export function findTasksByKeyword(tasks, keyword) {
  const kw = String(keyword ?? '').trim().toLowerCase();
  if (!kw) return [];
  return tasks.filter((t) => {
    const title = String(t.title ?? '').toLowerCase();
    if (!title) return false;
    return title.includes(kw) || kw.includes(title);
  });
}

/* ------------------------------------------------------------------ */
/* Intent: snooze (tunda pengingat)                                     */
/* ------------------------------------------------------------------ */

/** Label aturan tugas berulang untuk ditampilkan ke user. */
const RULE_LABEL = { daily: 'setiap hari', weekly: 'setiap minggu', monthly: 'setiap bulan' };

const RE_SNOOZE_UNIT = /\b(\d{1,3})\s*(menit|jam|hari|minggu|pekan)\b/i;
const RE_SNOOZE_DAY = /\b(besok|lusa)\b/i;

/**
 * Uraikan perintah snooze, contoh:
 *   "tunda 30 menit", "tunda 1 jam", "tunda besok", "tunda 2 hari",
 *   "ingatkan lagi 15 menit", "tunda 2 30 menit" (angka pertama = nomor tugas).
 * Hitungan SELALU dari SEKARANG (reference), bukan dari deadline lama.
 * @param {string} text
 * @param {import('dayjs').Dayjs} [reference]
 * @returns {{number:number|null, date:import('dayjs').Dayjs}|null}
 */
export function parseSnooze(text, reference = now()) {
  const cleaned = sanitizeInput(text).toLowerCase();
  if (!cleaned || !RE_INTENT_SNOOZE.test(cleaned)) return null;

  const unitM = cleaned.match(RE_SNOOZE_UNIT);
  if (unitM) {
    const amount = parseInt(unitM[1], 10);
    if (!amount || amount <= 0) return null;
    const unit = unitM[2];
    const before = cleaned.slice(0, unitM.index);
    const number = extractNumbers(before)[0] ?? null;
    const step = unit === 'menit' ? 'minute' : unit === 'jam' ? 'hour' : 'day';
    const mult = unit === 'minggu' || unit === 'pekan' ? 7 : 1;
    return { number, date: reference.add(amount * mult, step) };
  }

  const dayM = cleaned.match(RE_SNOOZE_DAY);
  if (dayM) {
    const before = cleaned.slice(0, dayM.index);
    const number = extractNumbers(before)[0] ?? null;
    const days = dayM[1] === 'lusa' ? 2 : 1;
    return { number, date: reference.add(days, 'day') };
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Intent: revisi deadline / judul                                     */
/* ------------------------------------------------------------------ */

/** Apakah pesan bermaksud revisi (diawali kata pemicu revisi)? */
export function isRevisionIntent(text) {
  return RE_INTENT_REVISE_START.test(sanitizeInput(text));
}

/**
 * Uraikan perintah revisi.
 * @param {string} text
 * @param {import('dayjs').Dayjs} [reference]
 * @returns {{selector:{type:'numbers',numbers:number[]}|{type:'keyword',keyword:string}|null,
 *  newTitle:string|null, hasDate:boolean, hasHour:boolean, date:any}|null}
 */
export function parseRevision(text, reference = now()) {
  const cleaned = sanitizeInput(text);
  if (!cleaned) return null;

  let rest = cleaned
    .replace(RE_INTENT_REVISE_G, ' ')
    .replace(RE_TASK_TRIGGER_G, ' ')
    .replace(TIME_HELPER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Perubahan judul: "revisi 2 judul jadi Matematika Bab 3".
  let newTitle = null;
  const judulM = rest.match(RE_JUDUL);
  if (judulM) {
    newTitle = judulM[1].replace(/\s+/g, ' ').trim() || null;
    rest = rest.slice(0, judulM.index).trim();
  }

  // Selector = sisa teks tanpa frasa waktu.
  const selectorText = stripTimePhrases(rest).replace(/\s+/g, ' ').trim();
  const numbers = extractNumbers(selectorText).filter((n) => Number.isInteger(n) && n > 0);
  let selector = null;
  if (numbers.length) selector = { type: 'numbers', numbers };
  else if (selectorText) selector = { type: 'keyword', keyword: selectorText };

  // Info waktu dari bagian waktu (mulai dari token waktu pertama).
  const hasDate = RE_HAS_DATE.test(rest);
  const hasHour = RE_HAS_HOUR.test(rest);
  const timeM = rest.match(RE_TIME_START);
  const timeText = timeM ? rest.slice(timeM.index) : '';
  const parsed = timeText ? parseDeadline(timeText, reference) : null;

  return { selector, newTitle, hasDate, hasHour, date: parsed?.date ?? null };
}

/**
 * Gabungkan tanggal baru dengan jam lama (atau sebaliknya) sesuai yang disebut.
 * @param {string} oldRemindAt Format penyimpanan lama.
 * @param {{hasDate:boolean,hasHour:boolean,date:any}} parsed
 * @returns {import('dayjs').Dayjs|null}
 */
export function composeNewDate(oldRemindAt, parsed) {
  const old = fromStorageFormat(oldRemindAt);
  const p = parsed.date;
  if (!p) return null;
  if (parsed.hasDate && parsed.hasHour) return p;
  if (parsed.hasDate) return old.year(p.year()).month(p.month()).date(p.date());
  if (parsed.hasHour) return old.hour(p.hour()).minute(p.minute()).second(0);
  return null;
}

async function handleRevision(userJid, text, reply) {
  const parsed = parseRevision(text);
  const active = getActiveTasks(userJid);
  if (!active.length) return reply(replies.emptyList());

  // Tentukan tugas target dari selector.
  let target = null;
  if (parsed?.selector?.type === 'numbers') {
    const n = parsed.selector.numbers[0];
    if (n >= 1 && n <= active.length) target = active[n - 1];
    else return reply(replies.reviseNoNumber(n, active.length));
  } else if (parsed?.selector?.type === 'keyword') {
    const matches = findTasksByKeyword(active, parsed.selector.keyword);
    if (!matches.length) return reply(replies.reviseNotFound(parsed.selector.keyword));
    if (matches.length > 1) {
      const list = matches
        .map((t) => `${active.indexOf(t) + 1}. ⏳ ${displayTitle(t.title)} — ${humanTime(t.remind_at)}`)
        .join('\n');
      return reply(replies.reviseMultiple(parsed.selector.keyword, list));
    }
    target = matches[0];
  } else {
    return reply(replies.reviseChoose());
  }

  // Ubah judul saja.
  if (parsed.newTitle) {
    const updated = updateTaskTitle(target.id, userJid, parsed.newTitle);
    return reply(replies.reviseTitle(target.title, updated?.title ?? parsed.newTitle));
  }

  // Ubah deadline.
  if (!parsed.hasDate && !parsed.hasHour) return reply(replies.reviseNoTime());

  const newDate = composeNewDate(target.remind_at, parsed);
  if (!newDate) return reply(replies.reviseNoTime());
  if (isPast(newDate)) return reply(replies.revisePast());

  const fromLabel = humanShort(target.remind_at);
  const updated = updateTaskDeadline(target.id, userJid, toStorageFormat(newDate));
  const toLabel = humanShort(updated?.remind_at ?? newDate);
  return reply(replies.reviseOk(target.title, fromLabel, toLabel));
}

/* ------------------------------------------------------------------ */
/* Intent: tambah tugas                                                */
/* ------------------------------------------------------------------ */

/** Proses pesan multi-baris. Return true bila ditangani sebagai tambah tugas. */
async function handleMultiline(userJid, lines, reply) {
  let processed = lines;
  let truncatedNote = '';
  if (lines.length > MAX_MULTILINE) {
    processed = lines.slice(0, MAX_MULTILINE);
    truncatedNote = `\n\n⚠️ Hanya ${MAX_MULTILINE} baris pertama yang diproses (${lines.length - MAX_MULTILINE} baris diabaikan).`;
  }

  const { tasks, errors } = planTaskLines(processed);

  // Semua baris bukan tugas → biarkan diproses sebagai pesan biasa.
  if (!tasks.length) return false;

  const created = tasks.map((t) =>
    addTask(userJid, t.title, toStorageFormat(t.date), t.repeatRule ?? null),
  );

  let msg = replies.addMany(created);
  if (errors.length) {
    msg +=
      '\n\n' +
      errors
        .map((e) => `⚠️ Baris ini nggak masuk ya: "${truncateLine(e.line)}" — ${e.reason}`)
        .join('\n');
  }
  msg += truncatedNote;

  await sendLong(reply, withPenutup(msg));
  return true;
}

function truncateLine(line) {
  const s = String(line);
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
}

async function handleAdd(userJid, text, reply) {
  // Baris hanya kata pemicu (mis. "Tugas") → lewati diam-diam.
  if (isTriggerOnly(text)) return;

  const res = evaluateTaskLine(text);

  if (res.ok) {
    const task = addTask(userJid, res.title, toStorageFormat(res.date), res.repeatRule);
    if (res.repeatRule) {
      return reply(
        withPenutup(
          replies.addRepeat(task.title, humanReadable(task.remind_at), RULE_LABEL[res.repeatRule]),
        ),
      );
    }
    return reply(withPenutup(replies.addOk(task.title, humanReadable(task.remind_at))));
  }

  if (res.error === 'past') return reply(replies.past(humanReadable(res.date)));
  if (res.error === 'no-title') return reply(replies.noTitle());
  return reply(replies.noTime());
}

/* ------------------------------------------------------------------ */
/* Intent: selesai                                                     */
/* ------------------------------------------------------------------ */

/** Pujian bila daftar tugas aktif kini kosong. */
function praiseIfEmpty(userJid) {
  return getActiveTasks(userJid).length === 0 ? `\n\n${replies.praiseEmpty()}` : '';
}

function completeResult(titles) {
  return titles.length === 1 ? replies.doneOne(titles[0]) : replies.doneMany(titles);
}

/** Tandai tugas selesai + buat kejadian berikutnya untuk tugas berulang. */
function completeTasksAndRoll(userJid, tasks) {
  completeTasksByIds(userJid, tasks.map((t) => t.id));
  for (const t of tasks) {
    if (t.repeat_rule) rollRepeatForward(t);
  }
}

/** Baris tambahan setelah tugas selesai: streak (bila >= 2) & pesan semangat. */
function completionExtras(userJid) {
  let extra = '';
  const streak = computeStreak(getDoneDates(userJid));
  if (streak >= 2) {
    extra += `\n\n🔥 Streak ${streak} hari berturut-turut, hebat banget sayangku!`;
  }
  extra += `\n\n${pick(SEMANGAT)}`;
  return extra;
}

function completeByNumbers(userJid, active, numbers, reply) {
  const valid = [];
  const invalid = [];
  for (const n of [...new Set(numbers)]) {
    if (n >= 1 && n <= active.length) valid.push(active[n - 1]);
    else invalid.push(n);
  }

  if (!valid.length) return reply(replies.noNumber(invalid.join(', '), active.length));

  completeTasksAndRoll(userJid, valid);
  let msg = completeResult(valid.map((t) => t.title));
  if (invalid.length) msg += `\n\n⚠️ Nomor ${invalid.join(', ')} tidak ada ya ${sapa()}.`;
  msg += praiseIfEmpty(userJid);
  msg += completionExtras(userJid);
  return reply(withPenutup(msg));
}

async function handleComplete(userJid, text, reply) {
  const sel = parseSelection(text, 'complete');
  if (!sel) return reply(replies.chooseTask());

  const active = getActiveTasks(userJid);
  if (!active.length) return reply(replies.emptyList());

  if (sel.type === 'all') {
    completeTasksAndRoll(userJid, active);
    const msg = completeResult(active.map((t) => t.title)) + praiseIfEmpty(userJid) + completionExtras(userJid);
    return reply(withPenutup(msg));
  }

  if (sel.type === 'numbers') {
    return completeByNumbers(userJid, active, sel.numbers, reply);
  }

  if (sel.type === 'keyword' || sel.type === 'all-keyword') {
    const matches = findTasksByKeyword(active, sel.keyword);
    if (!matches.length) return reply(replies.unknownComplete(sel.keyword));
    if (sel.type === 'all-keyword' || matches.length === 1) {
      completeTasksAndRoll(userJid, matches);
      const msg =
        completeResult(matches.map((t) => t.title)) + praiseIfEmpty(userJid) + completionExtras(userJid);
      return reply(withPenutup(msg));
    }
    const list = matches
      .map((t) => `${active.indexOf(t) + 1}. ⏳ ${displayTitle(t.title)} — ${humanTime(t.remind_at)}`)
      .join('\n');
    const action = `Ketik *selesai [nomor]* untuk memilih salah satu, atau *selesai semua ${sel.keyword}* untuk menyelesaikannya semua 💕`;
    return reply(replies.ambiguous(sel.keyword, list, action));
  }

  return reply(replies.chooseTask());
}

/* ------------------------------------------------------------------ */
/* Intent: hapus                                                       */
/* ------------------------------------------------------------------ */

function deleteResult(titles) {
  return titles.length === 1 ? replies.deletedOne(titles[0]) : replies.deletedMany(titles);
}

/** Catatan tambahan bila ada tugas berulang yang ikut dihapus (aturannya dimatikan). */
function repeatDeletedNote(count) {
  if (!count) return '';
  return `\n\n🔁 Aturan berulang untuk ${count === 1 ? 'tugas itu' : `${count} tugas berulang`} sekaligus aku matikan ya ${sapa()}.`;
}

/** Hapus tugas-tugas tertentu sekarang. */
function executeDelete(userJid, tasks, reply, invalid = []) {
  const repeatCount = tasks.filter((t) => t.repeat_rule).length;
  deleteTasksByIds(userJid, tasks.map((t) => t.id));
  let msg = deleteResult(tasks.map((t) => t.title));
  msg += repeatDeletedNote(repeatCount);
  if (invalid.length) msg += `\n\n⚠️ Nomor ${invalid.join(', ')} tidak ada ya ${sapa()}.`;
  msg += praiseIfEmpty(userJid);
  return reply(withPenutup(msg));
}

/** Minta konfirmasi sebelum aksi hapus berbahaya. */
function requestConfirm(userJid, tasks, reply, { all = false, invalid = [] } = {}) {
  pendingConfirmations.set(userJid, {
    ids: tasks.map((t) => t.id),
    titles: tasks.map((t) => t.title),
    repeatCount: tasks.filter((t) => t.repeat_rule).length,
    expiresAt: Date.now() + CONFIRM_TTL_MS,
  });

  let msg = replies.confirm(tasks.length, { all });
  if (invalid.length) msg = `⚠️ Nomor ${invalid.join(', ')} tidak ada ya ${sapa()}.\n\n${msg}`;
  return reply(msg);
}

async function handleDelete(userJid, text, reply) {
  const sel = parseSelection(text, 'delete');
  if (!sel) return reply(replies.chooseTask());

  // Bersihkan riwayat tugas selesai.
  if (sel.type === 'done') {
    const n = deleteDoneTasks(userJid);
    if (!n) return reply(pick([`Tidak ada tugas selesai yang bisa dihapus, ${sapa()} 👍💕`]));
    return reply(withPenutup(`🗑️ ${n} riwayat tugas selesai sudah aku bersihkan ya ${sapa()} 💕`));
  }

  const active = getActiveTasks(userJid);

  if (sel.type === 'all') {
    if (!active.length) return reply(replies.emptyList());
    if (active.length > 3) return requestConfirm(userJid, active, reply, { all: true });
    return executeDelete(userJid, active, reply);
  }

  if (sel.type === 'numbers') {
    const valid = [];
    const invalid = [];
    for (const n of [...new Set(sel.numbers)]) {
      if (n >= 1 && n <= active.length) valid.push(active[n - 1]);
      else invalid.push(n);
    }
    if (!valid.length) return reply(replies.noNumber(invalid.join(', '), active.length));
    if (valid.length > 3) return requestConfirm(userJid, valid, reply, { invalid });
    return executeDelete(userJid, valid, reply, invalid);
  }

  // Pencarian kata kunci (aktif maupun selesai).
  const all = getAllTasks(userJid);
  const matches = findTasksByKeyword(all, sel.keyword);
  if (!matches.length) return reply(replies.unknownDelete(sel.keyword));

  if (sel.type === 'all-keyword') {
    if (matches.length > 3) return requestConfirm(userJid, matches, reply, { all: true });
    return executeDelete(userJid, matches, reply);
  }

  if (matches.length === 1) return executeDelete(userJid, matches, reply);

  // Lebih dari satu cocok → tampilkan yang aktif dengan nomor urut daftar aktif.
  const activeMatches = active.filter((a) => matches.some((m) => m.id === a.id));
  const list = activeMatches.length
    ? activeMatches
        .map((t) => `${active.indexOf(t) + 1}. ⏳ ${displayTitle(t.title)} — ${humanTime(t.remind_at)}`)
        .join('\n')
    : `(semuanya sudah selesai, ${sapa()})`;
  const action = `Ketik *hapus [nomor]* untuk memilih salah satu, atau *hapus semua ${sel.keyword}* untuk menghapus semuanya 💕`;
  return reply(replies.ambiguous(sel.keyword, list, action));
}

/* ------------------------------------------------------------------ */
/* Intent: snooze / statistik / ringkasan / pesan manis                */
/* ------------------------------------------------------------------ */

/** Tunda pengingat sebuah tugas (snooze). Hitungan dari SEKARANG. */
async function handleSnooze(userJid, text, reply) {
  const parsed = parseSnooze(text);
  if (!parsed) return reply(replies.snoozeChoose());

  const active = getActiveTasks(userJid);
  if (!active.length) return reply(replies.emptyList());

  let target = null;
  if (parsed.number != null) {
    const n = parsed.number;
    if (n >= 1 && n <= active.length) target = active[n - 1];
    else return reply(replies.snoozeNoNumber(n, active.length));
  } else {
    const lastId = lastReminded.get(userJid);
    if (lastId != null) target = active.find((t) => t.id === lastId) ?? null;
    if (!target) return reply(replies.snoozeChoose());
  }

  const updated = snoozeTask(target.id, userJid, toStorageFormat(parsed.date));
  const when = humanReadable(updated?.remind_at ?? parsed.date);
  return reply(withPenutup(replies.snoozeOk(target.title, when)));
}

/** Statistik & streak (minggu ini Senin-Minggu, bulan ini, aktif, terlewat). */
async function handleStats(userJid, reply) {
  const ref = now();
  const weekStart = startOfWeek(ref);
  const weekEnd = weekStart.add(6, 'day');
  const doneWeek = countDoneBetween(
    userJid,
    weekStart.format('YYYY-MM-DD'),
    weekEnd.format('YYYY-MM-DD'),
  );
  const doneMonth = countDoneBetween(
    userJid,
    ref.startOf('month').format('YYYY-MM-DD'),
    ref.endOf('month').format('YYYY-MM-DD'),
  );
  const active = countActiveTasks(userJid);
  const overdue = countOverdueActive(userJid);
  const streak = computeStreak(getDoneDates(userJid), ref);
  return reply(withPenutup(replies.stat({ doneWeek, doneMonth, active, overdue, streak })));
}

/* ------------------------------------------------------------------ */
/* Intent: jadwal mingguan                                             */
/* ------------------------------------------------------------------ */

/** Apakah pesan ini intent jadwal mingguan? */
export function isScheduleIntent(text) {
  return RE_SCHEDULE_INTENT.test(String(text ?? ''));
}

/** Potong judul entri jadwal untuk ditampilkan (simpan tetap penuh di DB). */
function scheduleTitle(title) {
  const t = String(title ?? '');
  return t.length > SCHEDULE_TITLE_MAX ? `${t.slice(0, SCHEDULE_TITLE_MAX)}…` : t;
}

/** Satu baris entri jadwal: "07:30–09:00 Keperawatan Dasar 📍R.201" atau "• Judul". */
function scheduleLine(entry) {
  const title = scheduleTitle(entry.title);
  const loc = entry.location ? ` 📍${entry.location}` : '';
  if (!entry.start_time) return `• ${title}${loc}`;
  const range = `${entry.start_time}${entry.end_time ? `–${entry.end_time}` : ''}`;
  return `${range} ${title}${loc}`;
}

/** Urutkan entri berjam dulu (per jam mulai), entri tanpa jam di akhir. */
function cmpScheduleStart(a, b) {
  const at = a.start_time ? 0 : 1;
  const bt = b.start_time ? 0 : 1;
  if (at !== bt) return at - bt;
  return String(a.start_time).localeCompare(String(b.start_time));
}

/** Nomor global tiap entri (id -> urutan 1..n pada tampilan "jadwal"). */
function scheduleNumberMap(all) {
  return new Map(all.map((e, i) => [e.id, i + 1]));
}

/** Badan tampilan jadwal mingguan: hanya entri berulang, dikelompokkan per hari. */
function buildScheduleBody(all, numberMap) {
  const groups = new Map();
  for (const e of all) {
    if (e.specific_date) continue; // entri bertanggal tampil di bagian terpisah
    if (!groups.has(e.day_of_week)) groups.set(e.day_of_week, []);
    groups.get(e.day_of_week).push(e);
  }
  const parts = [];
  for (const [day, list] of groups) {
    const lines = list.map((e) => `${numberMap.get(e.id)}. ${scheduleLine(e)}`);
    parts.push(`*${dayNameID(day)}*\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

/** Badan tampilan entri bertanggal (belum lewat), urut tanggal lalu jam. */
function buildDatedBody(all, numberMap, todayKey) {
  const list = all
    .filter((e) => e.specific_date && e.specific_date >= todayKey)
    .sort(
      (a, b) =>
        a.specific_date.localeCompare(b.specific_date) ||
        cmpScheduleStart(a, b) ||
        a.id - b.id,
    );
  if (!list.length) return '';
  const lines = list.map(
    (e) => `${numberMap.get(e.id)}. ${humanDate(e.specific_date)} — ${scheduleLine(e)}`,
  );
  return `📌 *Jadwal tanggal tertentu*\n${lines.join('\n')}`;
}

/** Catatan baris jadwal yang gagal dicatat. */
function scheduleFailedNote(failed) {
  if (!failed?.length) return '';
  const lines = failed.map((f) => `• ${truncateLine(f.line)} — ${f.reason}`).join('\n');
  return `⚠️ Baris ini nggak masuk ya: \n${lines}`;
}

/** Balasan setelah menyimpan jadwal: ringkasan per hari + jumlah + baris gagal + info pengingat. */
function scheduleSavedReply(userJid, failed = [], stats = null) {
  const all = getAllSchedules(userJid);
  const numberMap = scheduleNumberMap(all);
  const todayKey = dateKey(now());

  // Semua baris sudah ada (duplikat) -> balas lembut tanpa menampilkan daftar panjang.
  if (stats && stats.added === 0 && stats.skipped > 0) {
    let dup = replies.scheduleAllDuplicate(stats.skipped);
    const dupNote = scheduleFailedNote(failed);
    if (dupNote) dup += `\n\n${dupNote}`;
    return dup;
  }

  const head = stats
    ? replies.scheduleSavedMixed(stats.added, stats.skipped)
    : replies.scheduleSaved(all.length);

  let msg = `${head}\n\n📅 *Jadwal Mingguan* (${all.length})\n\n${buildScheduleBody(all, numberMap)}`;

  const dated = buildDatedBody(all, numberMap, todayKey);
  if (dated) msg += `\n\n${dated}`;

  const note = scheduleFailedNote(failed);
  if (note) msg += `\n\n${note}`;

  // Catatan manis bila ada entri bertanggal yang sudah lewat (tidak akan tampil).
  if (all.some((e) => e.specific_date && e.specific_date < todayKey)) {
    msg += `\n\n${replies.schedulePastNote()}`;
  }

  msg += `\n\n${replies.scheduleFooter()}`;
  return msg;
}

/** Tentukan target tampilan dari sisa teks setelah kata "jadwal". */
function scheduleViewTarget(rest) {
  const t = String(rest ?? '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .trim();
  if (!t) return { type: 'all' };
  if (/^(?:minggu\s+ini|semua|seminggu|semua\s+jadwal|ini|mingguan)$/.test(t)) return { type: 'all' };
  if (/^hari\s+ini$/.test(t)) return { type: 'today' };
  if (/^(?:besok|esok)$/.test(t)) return { type: 'tomorrow' };
  if (RE_DAY_ONLY.test(t)) {
    const day = parseDayName(t);
    if (day) return { type: 'day', day };
  }
  return null;
}

/** Tampilkan jadwal (seminggu penuh atau satu hari). */
async function showSchedule(userJid, view, reply) {
  const all = getAllSchedules(userJid);
  if (!all.length) return reply(replies.scheduleEmpty());

  const numberMap = scheduleNumberMap(all);

  if (view.type === 'all') {
    const todayKey = dateKey(now());
    const sections = [];
    const weekly = buildScheduleBody(all, numberMap);
    if (weekly) sections.push(weekly);
    const dated = buildDatedBody(all, numberMap, todayKey);
    if (dated) sections.push(dated);
    if (!sections.length) return reply(replies.scheduleEmpty());
    return sendLong(reply, `${replies.scheduleHeader(all.length)}\n\n${sections.join('\n\n')}`);
  }

  let day;
  if (view.type === 'today') day = dayNumberOf(now());
  else if (view.type === 'tomorrow') day = tomorrowDayOfWeek(now());
  else day = view.day;

  const dayName = dayNameID(day);
  const entries = all.filter((e) => Number(e.day_of_week) === day);
  if (!entries.length) return reply(replies.scheduleDayEmpty(dayName));

  const body = entries.map((e) => `${numberMap.get(e.id)}. ${scheduleLine(e)}`).join('\n');
  return sendLong(reply, `${replies.scheduleDayHeader(dayName, entries.length)}\n\n${body}`);
}

/** Nyalakan/matikan pengingat jadwal H-1. */
async function handleScheduleReminderToggle(userJid, lower, reply) {
  if (/\b(?:off|matikan|matiin|stop|jangan|nonaktif)\b/.test(lower)) {
    setScheduleReminder(userJid, false);
    return reply(withPenutup(replies.scheduleReminderOff()));
  }
  if (/\b(?:on|nyalakan|nyalain|aktifkan)\b/.test(lower)) {
    setScheduleReminder(userJid, true);
    return reply(withPenutup(replies.scheduleReminderOn()));
  }
  const enabled = scheduleReminderEnabled(userJid);
  return reply(withPenutup(enabled ? replies.scheduleReminderOn() : replies.scheduleReminderOff()));
}

/** "jadwal baru"/"ganti jadwal" + isi → GANTI seluruh jadwal (konfirmasi bila sudah ada). */
async function handleScheduleReplace(userJid, content, reply) {
  const parsed = parseSchedule(content);
  if (!parsed.entries.length) {
    const note = scheduleFailedNote(parsed.failed);
    return reply(note ? `${replies.scheduleGuide()}\n\n${note}` : replies.scheduleGuide());
  }

  const existing = getAllSchedules(userJid);
  if (existing.length) {
    pendingSchedule.set(userJid, {
      action: 'replace',
      entries: parsed.entries,
      failed: parsed.failed,
      expiresAt: Date.now() + CONFIRM_TTL_MS,
    });
    return reply(replies.scheduleConfirmReplace(existing.length, parsed.entries.length));
  }

  replaceAllSchedules(userJid, parsed.entries);
  return reply(scheduleSavedReply(userJid, parsed.failed));
}

/** "jadwal" + isi (ada baris jadwal) → TAMBAH ke jadwal yang ada. */
async function handleScheduleAdd(userJid, original, reply) {
  const parsed = parseSchedule(original);
  if (!parsed.entries.length) {
    const note = scheduleFailedNote(parsed.failed);
    return reply(note ? `${replies.scheduleGuide()}\n\n${note}` : replies.scheduleGuide());
  }
  const stats = addSchedulesDetailed(userJid, parsed.entries);
  return reply(scheduleSavedReply(userJid, parsed.failed, stats));
}

/** "hapus jadwal N" / "1,3" / "<hari>" (per hari minta konfirmasi dulu). */
async function handleScheduleDelete(userJid, original, reply) {
  const rest = original.replace(/^\s*hapus\s+(?:semua\s+|seluruh\s+)?jadwal\b/i, '').trim();
  const all = getAllSchedules(userJid);
  if (!all.length) return reply(replies.scheduleEmpty());

  if (RE_DAY_ONLY.test(rest)) {
    const day = parseDayName(rest);
    const count = all.filter((e) => Number(e.day_of_week) === day).length;
    if (!count) return reply(replies.scheduleDayEmpty(dayNameID(day)));
    pendingSchedule.set(userJid, { action: 'deleteDay', day, expiresAt: Date.now() + CONFIRM_TTL_MS });
    return reply(replies.scheduleConfirmDay(dayNameID(day), count));
  }

  const numbers = extractNumbers(rest);
  if (!numbers.length) return reply(replies.scheduleGuide());

  const valid = [];
  const invalid = [];
  for (const n of [...new Set(numbers)]) {
    if (n >= 1 && n <= all.length) valid.push(all[n - 1]);
    else invalid.push(n);
  }
  if (!valid.length) return reply(replies.scheduleNoNumber(invalid.join(', '), all.length));

  const count = valid.filter((e) => deleteScheduleById(userJid, e.id)).length;
  let msg = replies.scheduleDeleted(count);
  if (invalid.length) msg += `\n\n⚠️ Nomor ${invalid.join(', ')} tidak ada ya ${sapa()}.`;
  return reply(withPenutup(msg));
}

/** "reset jadwal"/"hapus semua jadwal" → hapus seluruh jadwal (konfirmasi dulu). */
async function handleScheduleReset(userJid, reply) {
  const all = getAllSchedules(userJid);
  if (!all.length) return reply(replies.scheduleEmpty());
  pendingSchedule.set(userJid, { action: 'reset', count: all.length, expiresAt: Date.now() + CONFIRM_TTL_MS });
  return reply(replies.scheduleConfirmReset(all.length));
}

/** Eksekusi aksi jadwal yang sudah dikonfirmasi "ya". */
function executeSchedulePending(userJid, pending, reply) {
  if (pending.action === 'replace') {
    replaceAllSchedules(userJid, pending.entries);
    return reply(scheduleSavedReply(userJid, pending.failed));
  }
  if (pending.action === 'reset') {
    const n = deleteAllSchedules(userJid);
    return reply(withPenutup(replies.scheduleDeletedAll(n)));
  }
  if (pending.action === 'deleteDay') {
    const n = deleteSchedulesByDay(userJid, pending.day);
    return reply(withPenutup(replies.scheduleDeletedDay(dayNameID(pending.day), n)));
  }
  return reply(replies.cancelled());
}

/** Router intent jadwal mingguan. */
async function handleSchedule(userJid, text, reply) {
  const original = String(text ?? '').trim();
  const lower = original.toLowerCase();

  // pengingat jadwal on/off
  if (/^\s*pengingat\s+jadwal\b/.test(lower)) {
    return handleScheduleReminderToggle(userJid, lower, reply);
  }

  // reset / hapus semua jadwal
  if (/^\s*(?:reset\s+jadwal|hapus\s+(?:semua|seluruh)\s+jadwal)\b/.test(lower)) {
    return handleScheduleReset(userJid, reply);
  }

  // hapus jadwal N / <hari>
  if (/^\s*hapus\s+jadwal\b/.test(lower)) {
    return handleScheduleDelete(userJid, original, reply);
  }

  // jadwal baru / ganti jadwal + isi
  const replaceM = original.match(/^\s*(?:jadwal\s+baru|ganti\s+jadwal)\b([\s\S]*)$/i);
  if (replaceM) {
    return handleScheduleReplace(userJid, replaceM[1], reply);
  }

  // lihat jadwal (semua / hari tertentu)
  const rest = original.replace(/^\s*(?:lihat\s+)?jadwal\b/i, '').trim();
  const view = scheduleViewTarget(rest);
  if (view) return showSchedule(userJid, view, reply);

  // jadwal + isi → tambah
  return handleScheduleAdd(userJid, original, reply);
}

/* ------------------------------------------------------------------ */
/* Intent: shift otomatis                                              */
/* ------------------------------------------------------------------ */

// Awalan kata utuh "shift" (termasuk lihat/ganti/tambah/hapus/reset shift).
const RE_SHIFT_INTENT =
  /^\s*(?:shift|lihat\s+shift|ganti\s+shift|ubah\s+shift|tambah\s+shift|hapus\s+shift|reset\s+shift|bersihkan\s+shift)\b/i;

/** Apakah pesan ini intent shift? */
export function isShiftIntent(text) {
  return RE_SHIFT_INTENT.test(String(text ?? ''));
}

/** Satu baris shift untuk ditampilkan: "📅 Senin, 16 Nov 2026 — 🌅 pagi". */
function shiftLine(entry) {
  const d = dayjs.tz(entry.shift_date, 'YYYY-MM-DD', TIMEZONE);
  const idx = d.day() === 0 ? 6 : d.day() - 1;
  const label = `${HARI_MINGGU[idx]}, ${d.format('D MMM YYYY')}`;
  return `📅 ${label} — ${SHIFT_LABEL[entry.shift_type] ?? entry.shift_type}`;
}

/** Susun daftar baris shift. */
function shiftLines(entries) {
  return (Array.isArray(entries) ? entries : []).map(shiftLine).join('\n');
}

/** Tampilkan shift per tanggal (semua yang belum lewat). */
async function showShiftList(userJid, reply) {
  const today = dateKey(now());
  const rows = getShiftsByUser(userJid).filter((s) => s.shift_date >= today);
  if (!rows.length) return reply(replies.shiftEmpty());
  return sendLong(reply, replies.shiftList(rows));
}

/** Tampilkan shift satu tanggal tertentu. */
async function showShiftByDate(userJid, key, reply) {
  const row = getShiftByDate(userJid, key);
  if (!row) return reply(replies.shiftDayEmpty());
  return reply(replies.shiftList([row]));
}

/** Catatan manis untuk baris shift yang tak dikenali. */
function shiftFailedNote(failed) {
  if (!failed?.length) return '';
  return `\n\n⚠️ Baris ini belum kepegang ya ${sapa()}: ${failed.map((f) => f.line).join(', ')}`;
}

/** Simpan/ubah shift dari teks bebas ("senin pagi, selasa siang"). */
function handleShiftSet(userJid, content, reply) {
  const parsed = parseShift(content, now());
  if (!parsed.entries.length) {
    return reply(`${replies.shiftGuide()}${shiftFailedNote(parsed.failed)}`);
  }
  const saved = [];
  for (const e of parsed.entries) {
    upsertShift(userJid, e.date, e.type);
    saved.push({ shift_date: e.date, shift_type: e.type });
  }
  const msg = replies.shiftSaved(saved, getShiftsByUser(userJid).length) + shiftFailedNote(parsed.failed);
  return reply(msg);
}

/** Router intent shift. */
async function handleShift(userJid, text, reply) {
  const original = String(text ?? '').trim();
  const lower = original.toLowerCase().replace(/\s+/g, ' ');

  // hapus / reset shift -> konfirmasi dulu
  if (/^(?:hapus|reset|bersihkan)\s+shift\b/.test(lower)) {
    const all = getShiftsByUser(userJid);
    if (!all.length) return reply(replies.shiftEmpty());
    pendingShift.set(userJid, { action: 'reset', expiresAt: Date.now() + CONFIRM_TTL_MS });
    return reply(replies.shiftConfirmDelete(all.length));
  }

  // ganti shift <hari> <jenis> -> ubah satu hari
  if (/^(?:ganti|ubah)\s+shift\b/.test(lower)) {
    const parsed = parseShift(original, now());
    if (parsed.entries.length === 1) {
      const e = parsed.entries[0];
      upsertShift(userJid, e.date, e.type);
      return reply(replies.shiftChanged(HARI_MINGGU[e.day - 1], SHIFT_LABEL[e.type] ?? e.type));
    }
    return handleShiftSet(userJid, original, reply);
  }

  const rest = lower.replace(/^(?:lihat\s+)?shift\b/, '').trim();
  if (/^(?:besok|esok)$/.test(rest)) {
    return showShiftByDate(userJid, dateKey(now().add(1, 'day')), reply);
  }
  if (/^hari\s+ini$/.test(rest)) {
    return showShiftByDate(userJid, dateKey(now()), reply);
  }
  if (!rest || /^(?:minggu\s+ini|semua|seminggu|ini|semua\s+shift)$/.test(rest)) {
    return showShiftList(userJid, reply);
  }

  // selain itu -> simpan
  return handleShiftSet(userJid, original, reply);
}

/* ------------------------------------------------------------------ */
/* Intent: simpan & cari dokumen (file)                                */
/* ------------------------------------------------------------------ */

// Awalan kata utuh untuk intent file: file / daftar file / list file / cari file /
// hapus file / ganti file / reset file. "file" di TENGAH kalimat tidak memicu.
const RE_FILE_INTENT =
  /^\s*(?:file|daftar\s+file|list\s+file|cari\s+file|hapus\s+file|ganti\s+file|ubah\s+file|reset\s+file|bersihkan\s+file)\b/i;

/** Apakah pesan ini intent file? */
export function isFileIntent(text) {
  return RE_FILE_INTENT.test(String(text ?? ''));
}

/** Satu baris file untuk ditampilkan: "1. 📄 *nama* — 1.2 MB". */
function fileLine(entry, index) {
  return `${index + 1}. 📄 *${entry.name}* — ${humanSize(entry.size)}`;
}

/** Susun daftar baris file bernomor. */
function fileLines(entries) {
  return entries.map((e, i) => fileLine(e, i)).join('\n');
}

/** Simpan daftar id terakhir (untuk `file <nomor>`), kedaluwarsa 10 menit. */
function rememberFileList(userJid, entries) {
  lastFileList.set(userJid, {
    ids: entries.map((e) => e.id),
    expiresAt: Date.now() + FILE_LIST_TTL_MS,
  });
}

/** Ambil daftar id terakhir yang masih berlaku, atau null. */
function getLastFileList(userJid) {
  const rec = lastFileList.get(userJid);
  if (!rec) return null;
  if (Date.now() > rec.expiresAt) {
    lastFileList.delete(userJid);
    return null;
  }
  return rec.ids;
}

/** Path lengkap file di disk dari baris DB. */
function diskPathOf(entry) {
  return path.join(filesDir, entry.disk_name);
}

/**
 * Kirim isi file ke user. Bila file hilang di disk, balas lembut + hapus baris yatim.
 * @returns {Promise<boolean>} true bila terkirim
 */
async function sendStoredFile(userJid, entry, reply, sendDocument) {
  const full = diskPathOf(entry);
  let buffer;
  try {
    buffer = fs.readFileSync(full);
  } catch {
    deleteFileById(userJid, entry.id);
    await reply(replies.fileMissingOnDisk(entry.name));
    return false;
  }
  if (typeof sendDocument !== 'function') {
    await reply(replies.fileGuide());
    return false;
  }
  const fileName = /\.[A-Za-z0-9]+$/.test(entry.name) ? entry.name : `${entry.name}.${extOf(entry.filename)}`;
  await sendDocument({
    document: buffer,
    mimetype: entry.mimetype || 'application/octet-stream',
    fileName,
    caption: replies.fileSent(entry.name),
  });
  return true;
}

/** Tampilkan SEMUA file user (bernomor urut nama + ukuran). */
async function showAllFiles(userJid, reply) {
  const rows = getFilesByUser(userJid);
  if (!rows.length) return reply(replies.fileListEmpty());
  rememberFileList(userJid, rows);
  return sendLong(reply, `${replies.fileListHeader(rows.length)}\n\n${fileLines(rows)}`);
}

/** Cari file: SEMUA kata kunci harus muncul (substring, tidak peka huruf besar). */
function searchFiles(userJid, keyword) {
  const words = String(keyword ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [];
  return getFilesByUser(userJid).filter((f) => {
    const hay = String(f.name).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Kirim file ke-n dari daftar terakhir (atau urutan default bila kosong). */
async function sendFileByNumber(userJid, n, reply, sendDocument) {
  const ids = getLastFileList(userJid);
  const ordered = ids
    ? ids.map((id) => getFileById(userJid, id)).filter(Boolean)
    : getFilesByUser(userJid);
  if (!ordered.length) return reply(replies.fileListEmpty());
  if (!Number.isInteger(n) || n < 1 || n > ordered.length) {
    return reply(replies.fileNoNumber(n, ordered.length));
  }
  return sendStoredFile(userJid, ordered[n - 1], reply, sendDocument);
}

/** Cari file lalu kirim bila tepat satu, tampilkan daftar bila banyak. */
async function handleFileSearch(userJid, keyword, reply, sendDocument) {
  const matches = searchFiles(userJid, keyword);
  if (!matches.length) return reply(replies.fileSearchNone(keyword));
  if (matches.length === 1) {
    rememberFileList(userJid, matches);
    return sendStoredFile(userJid, matches[0], reply, sendDocument);
  }
  const shown = matches.slice(0, FILE_SEARCH_MAX);
  rememberFileList(userJid, shown);
  return sendLong(reply, replies.fileSearchMany(keyword, fileLines(shown)));
}

/** Hapus file (dari DB + disk). Dipakai setelah konfirmasi. */
async function performFileDelete(userJid, id, name, reply) {
  const entry = getFileById(userJid, id);
  if (!entry) return reply(replies.fileSearchNone(name));
  try {
    fs.unlinkSync(diskPathOf(entry));
  } catch {
    /* file mungkin sudah tidak ada; tetap hapus barisnya */
  }
  deleteFileById(userJid, id);
  return reply(replies.fileDeleted(entry.name));
}

/** Router intent file (dipanggil dari processText). */
async function handleFile(userJid, text, reply, sendDocument) {
  const original = String(text ?? '').trim();
  const lower = original.toLowerCase().replace(/\s+/g, ' ');

  // hapus file <nomor|nama> -> konfirmasi dulu
  const del = lower.match(/^(?:hapus|reset|bersihkan)\s+file\b\s*(.*)$/);
  if (del) {
    const target = del[1].trim();
    const rows = getFilesByUser(userJid);
    if (!rows.length) return reply(replies.fileListEmpty());

    let entry = null;
    if (/^\d+$/.test(target)) {
      const n = Number(target);
      const ids = getLastFileList(userJid);
      const ordered = ids ? ids.map((id) => getFileById(userJid, id)).filter(Boolean) : rows;
      entry = ordered[n - 1] ?? null;
      if (!entry) return reply(replies.fileNoNumber(n, ordered.length));
    } else if (target) {
      const matches = searchFiles(userJid, target);
      if (!matches.length) return reply(replies.fileSearchNone(target));
      entry = matches[0];
    }
    if (!entry) return reply(replies.fileChooseNumber());

    pendingFileDelete.set(userJid, { id: entry.id, name: entry.name, expiresAt: Date.now() + FILE_CONFIRM_TTL_MS });
    return reply(replies.fileDeleteConfirm(entry.name));
  }

  // ganti file <nomor> jadi <nama baru>  /  ubah file ...
  const ren = original.match(/^(?:ganti|ubah)\s+file\s+(\d+)\s+(?:jadi|menjadi|ke)\s+(.+)$/i);
  if (ren) {
    const n = Number(ren[1]);
    const newName = cleanFileName(ren[2]);
    const ids = getLastFileList(userJid);
    const rows = getFilesByUser(userJid);
    if (!rows.length) return reply(replies.fileListEmpty());
    const ordered = ids ? ids.map((id) => getFileById(userJid, id)).filter(Boolean) : rows;
    const entry = ordered[n - 1];
    if (!entry) return reply(replies.fileNoNumber(n, ordered.length));
    if (!newName) return reply(replies.fileGuide());
    renameFile(userJid, entry.id, newName);
    return reply(replies.fileRenameOk(entry.name, newName));
  }

  // sisanya: buang awalan perintah -> nomor / kata kunci / daftar
  const rest = original
    .replace(/^\s*(?:cari\s+file|daftar\s+file|list\s+file)\b/i, ' ')
    .replace(/^\s*file\b/i, ' ')
    .trim();

  if (!rest || /^(?:semua|semuanya|ini|all)$/i.test(rest)) {
    return showAllFiles(userJid, reply);
  }
  if (/^\d+$/.test(rest)) {
    return sendFileByNumber(userJid, Number(rest), reply, sendDocument);
  }
  return handleFileSearch(userJid, rest, reply, sendDocument);
}

/* ------------------------------------------------------------------ */
/* Intent: stop berulang                                               */
/* ------------------------------------------------------------------ */

/**
 * Deteksi intent "stop berulang". Mengembalikan selector (nomor/nama tugas) atau null.
 * @returns {{type:'number',number:number}|{type:'keyword',keyword:string}|{type:'none'}|null}
 */
export function parseStopRepeat(text) {
  const cleaned = sanitizeInput(text);
  const m = cleaned.match(RE_STOP_REPEAT);
  if (!m) return null;
  const rest = (m[1] ?? '').trim();
  const numbers = extractNumbers(rest).filter((n) => Number.isInteger(n) && n > 0);
  if (numbers.length) return { type: 'number', number: numbers[0] };
  const keyword = stripTaskTriggers(rest);
  if (keyword) return { type: 'keyword', keyword };
  return { type: 'none' };
}

/** Hentikan pengulangan sebuah tugas (repeat_rule = NULL); tugas tetap ada. */
async function handleStopRepeat(userJid, parsed, reply) {
  const active = getActiveTasks(userJid);
  if (!active.length) return reply(replies.emptyList());

  let target = null;

  if (parsed.type === 'number') {
    const n = parsed.number;
    if (n >= 1 && n <= active.length) target = active[n - 1];
    else return reply(replies.stopRepeatNoNumber(n, active.length));
  } else if (parsed.type === 'keyword') {
    const matches = findTasksByKeyword(active, parsed.keyword);
    if (!matches.length) return reply(replies.stopRepeatNotFound(parsed.keyword));
    if (matches.length > 1) {
      const list = matches
        .map((t) => `${active.indexOf(t) + 1}. ${t.repeat_rule ? '🔁' : '⏳'} ${displayTitle(t.title)} — ${humanTime(t.remind_at)}`)
        .join('\n');
      const action = `Ketik *stop berulang [nomor]* untuk memilih salah satu ya 💕`;
      return reply(replies.ambiguous(parsed.keyword, list, action));
    }
    [target] = matches;
  } else {
    return reply(replies.stopRepeatChoose());
  }

  if (!target.repeat_rule) return reply(replies.stopRepeatNotRepeat(target.title));
  clearRepeatRule(userJid, target.id);
  return reply(withPenutup(replies.stopRepeatOk(target.title)));
}

/* ------------------------------------------------------------------ */
/* Alur utama                                                          */
/* ------------------------------------------------------------------ */

/**
 * Proses satu teks pesan (dipakai juga oleh unit test).
 * @param {object} opts
 * @param {string} opts.userJid JID pengguna.
 * @param {string} opts.text Isi pesan (teks asli).
 * @param {(text: string) => Promise<void>} opts.reply Fungsi balas pesan.
 * @param {(content: object) => Promise<any>} [opts.sendDocument] Fungsi kirim dokumen
 *  (dipakai intent file; opsional, tanpa ini pengiriman file dilewati dengan panduan).
 */
export async function processText({ userJid, text, reply, sendDocument }) {
  const original = (text ?? '').trim();
  if (!original) return;

  const lower = original.toLowerCase();

  // 0) Konfirmasi tertunda dicek SEBELUM intent lain.
  const pending = pendingConfirmations.get(userJid);
  if (pending) {
    if (Date.now() > pending.expiresAt) {
      pendingConfirmations.delete(userJid);
    } else if (YES_RE.test(lower)) {
      pendingConfirmations.delete(userJid);
      deleteTasksByIds(userJid, pending.ids);
      return reply(deleteResult(pending.titles) + praiseIfEmpty(userJid));
    } else if (NO_RE.test(lower)) {
      pendingConfirmations.delete(userJid);
      return reply(replies.cancelled());
    }
    // Balasan lain: lanjut ke pengecekan intent (konfirmasi tetap menunggu sampai kedaluwarsa).
  }

  // 0b) Konfirmasi aksi jadwal (ganti seluruh / hapus semua / hapus per hari).
  const pendingSch = pendingSchedule.get(userJid);
  if (!pending && pendingSch) {
    if (Date.now() > pendingSch.expiresAt) {
      pendingSchedule.delete(userJid);
    } else if (YES_RE.test(lower)) {
      pendingSchedule.delete(userJid);
      return executeSchedulePending(userJid, pendingSch, reply);
    } else if (NO_RE.test(lower)) {
      pendingSchedule.delete(userJid);
      return reply(replies.cancelled());
    }
  }

  // 0c) Konfirmasi hapus/reset shift.
  const pendingSh = pendingShift.get(userJid);
  if (!pending && pendingSh) {
    if (Date.now() > pendingSh.expiresAt) {
      pendingShift.delete(userJid);
    } else if (YES_RE.test(lower)) {
      pendingShift.delete(userJid);
      const n = deleteAllShifts(userJid);
      return reply(withPenutup(replies.shiftDeleted(n)));
    } else if (NO_RE.test(lower)) {
      pendingShift.delete(userJid);
      return reply(replies.cancelled());
    }
  }

  // 0d) Konfirmasi hapus file.
  const pendingFile = pendingFileDelete.get(userJid);
  if (!pending && pendingFile) {
    if (Date.now() > pendingFile.expiresAt) {
      pendingFileDelete.delete(userJid);
    } else if (YES_RE.test(lower)) {
      pendingFileDelete.delete(userJid);
      return performFileDelete(userJid, pendingFile.id, pendingFile.name, reply);
    } else if (NO_RE.test(lower)) {
      pendingFileDelete.delete(userJid);
      return reply(replies.cancelled());
    }
  }

  // 1) Input multi-baris → tiap baris satu tugas (kecuali pesan jadwal/shift).
  const lines = original
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length > 1 && !isScheduleIntent(original) && !isShiftIntent(original)) {
    const handled = await handleMultiline(userJid, lines, reply);
    if (handled) return;
    // Bila tidak ada baris valid, lanjut sebagai pesan biasa.
  }

  // 2) Bantuan (teks persis). Dipecah otomatis bila melebihi MESSAGE_CHUNK.
  if (/^\s*menu\s+tugas\s*$/.test(lower)) {
    return sendLong(reply, replies.menuTugas());
  }
  if (/^\s*menu\s+jadwal\s*$/.test(lower)) {
    return sendLong(reply, replies.menuJadwal());
  }
  if (/^\s*menu\s+file\s*$/.test(lower)) {
    return sendLong(reply, replies.menuFile());
  }
  if (['/help', 'menu', 'bantuan', 'help'].includes(lower)) {
    return sendLong(reply, replies.menu());
  }

  // 2a) Dokumen (file) — setelah Bantuan, sebelum Jadwal/Shift/Daftar/Hapus/Selesai/
  //     Revisi/Tambah/fallback. Menangkap "hapus file 2" sebelum intent Hapus biasa.
  if (isFileIntent(original)) {
    return handleFile(userJid, original, reply, sendDocument);
  }

  // 2b) Shift otomatis (setelah Bantuan, sebelum Jadwal/Daftar/Hapus/Selesai/Revisi/Tambah).
  if (isShiftIntent(original)) {
    return handleShift(userJid, original, reply);
  }

  // 2c) Jadwal mingguan (setelah Bantuan, sebelum Daftar/Hapus/Selesai/Revisi/Tambah).
  if (isScheduleIntent(original)) {
    return handleSchedule(userJid, original, reply);
  }

  // 2d) Hentikan tugas berulang (sebelum Hapus/Selesai agar "stop" tidak bentrok).
  const stopRepeat = parseStopRepeat(original);
  if (stopRepeat) {
    return handleStopRepeat(userJid, stopRepeat, reply);
  }

  // 3) Riwayat tugas selesai.
  const isHistory =
    (['tugas selesai', 'list selesai'].includes(lower) || lower.includes('riwayat')) &&
    !containsAny(lower, ['hapus', 'batalkan', 'bersihkan']);
  if (isHistory) return handleHistory(userJid, reply);

  // 4) Lihat daftar (hanya bila berupa perintah ringkas).
  if (isListCommand(original)) {
    return handleList(userJid, reply);
  }

  // 4a) Tunda pengingat / snooze (setelah Bantuan/Daftar, sebelum Revisi).
  if (RE_INTENT_SNOOZE.test(lower)) {
    return handleSnooze(userJid, original, reply);
  }

  // 4b) Revisi deadline / judul (setelah Bantuan/Daftar, sebelum Hapus/Selesai).
  if (isRevisionIntent(original)) {
    return handleRevision(userJid, original, reply);
  }

  // 5) Hapus (dicek lebih dulu agar "hapus tugas matematika" tidak dianggap tambah).
  if (containsAny(lower, ['hapus', 'batalkan', 'bersihkan'])) {
    return handleDelete(userJid, original, reply);
  }

  // 6) Selesai (dicek sebelum tambah agar "tugas matematika selesai" = selesai).
  if (containsAny(lower, ['selesai', 'sudah', 'udah', 'beres'])) {
    return handleComplete(userJid, original, reply);
  }

  // 7) Tambah tugas — kata pemicu utuh.
  if (RE_TASK_TRIGGER.test(lower)) {
    return handleAdd(userJid, original, reply);
  }

  // 7b) Fallback: tanpa kata pemicu, tapi ada tanggal/waktu yang valid.
  if (evaluateTaskLine(original).ok) {
    return handleAdd(userJid, original, reply);
  }

  // 8a) Statistik & streak.
  if (containsAny(lower, STAT_KEYWORDS)) {
    return handleStats(userJid, reply);
  }

  // 8b) Pesan manis (dicek setelah semua intent tugas, sebelum "tidak paham").
  //     Balasan romantis hanya untuk pesan yang persis / pesan pendek berisi kata kunci.
  if (matchesSweetWord(lower, GOODNIGHT_KEYWORDS)) {
    return reply(replies.goodnight(userJid));
  }
  if (matchesSweetWord(lower, SAYANG_KEYWORDS)) {
    return reply(replies.sayang(userJid));
  }
  if (matchesSweetWord(lower, CAPE_KEYWORDS)) {
    return reply(replies.capek(userJid));
  }
  if (matchesSweetWord(lower, KANGEN_KEYWORDS)) {
    return reply(replies.kangen(userJid));
  }
  if (matchesSweetWord(lower, SEMANGAT_KEYWORDS)) {
    return reply(replies.semangat(userJid));
  }

  // 9) Tidak dikenali.
  return reply(replies.unknown());
}

/* ------------------------------------------------------------------ */
/* Integrasi dengan Baileys                                            */
/* ------------------------------------------------------------------ */

/** Ambil teks dari pesan Baileys. */
export function extractText(msg) {
  const m = msg?.message;
  if (!m) return '';
  return m.conversation || m.extendedTextMessage?.text || '';
}

/**
 * Ambil info dokumen/media dari pesan Baileys (mendukung `documentWithCaptionMessage`).
 * @returns {{kind:'document'|'image'|'video'|'audio'|'sticker', doc:object,
 *   caption:string, fileName:string, mimetype:string, fileLength:number|null}|null}
 */
export function extractIncomingFile(msg) {
  const m = msg?.message;
  if (!m) return null;
  const inner = m.documentWithCaptionMessage?.message ?? m;

  if (inner.documentMessage) {
    const d = inner.documentMessage;
    return {
      kind: 'document',
      doc: d,
      caption: d.caption ?? '',
      fileName: d.fileName ?? '',
      mimetype: d.mimetype ?? '',
      fileLength: typeof d.fileLength === 'number' ? d.fileLength : null,
    };
  }
  const media = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['stickerMessage', 'sticker'],
  ];
  for (const [key, kind] of media) {
    if (inner[key]) {
      return {
        kind,
        doc: inner[key],
        caption: inner[key].caption ?? '',
        fileName: '',
        mimetype: inner[key].mimetype ?? '',
        fileLength: null,
      };
    }
  }
  return null;
}

/**
 * Proses pesan dokumen masuk: simpan ke disk + DB (dengan semua batas & penanganan gagal).
 * Media non-dokumen (gambar/video/audio/stiker) ditolak dengan balasan manis.
 * @param {object} opts
 * @param {string} opts.userJid
 * @param {object} opts.message Pesan Baileys.
 * @param {(text:string)=>Promise<void>} opts.reply
 * @param {(msg:object)=>Promise<Buffer>} opts.downloadMedia Pengunduh (bisa diinjeksi untuk tes).
 * @returns {Promise<boolean>} true bila pesan dikenali & ditangani
 */
export async function handleIncomingDocument({ userJid, message, reply, downloadMedia }) {
  const info = extractIncomingFile(message);
  if (!info) return false;

  if (info.kind !== 'document') {
    await reply(replies.fileNotDocument());
    return true;
  }

  const { caption, fileName, mimetype, fileLength } = info;
  const ext = extOf(fileName) || extFromMimetype(mimetype);
  if (!isAllowedExt(ext)) {
    await reply(replies.fileBadExt());
    return true;
  }

  // Nama: dari caption "simpan <nama>" / "file <nama>"; tanpa itu, nama file asli tanpa ekstensi.
  const capMatch = /^(?:simpan|file)\s+([\s\S]+)$/i.exec(String(caption ?? '').trim());
  let usedOriginalName = false;
  let name;
  if (capMatch) {
    name = cleanFileName(capMatch[1]);
  } else {
    name = cleanFileName(String(fileName).replace(/\.[^./\\]+$/, ''));
    usedOriginalName = true;
  }
  if (!name) name = 'dokumen';

  // Batas ukuran (dicek dari metadata SEBELUM mengunduh bila tersedia).
  if (typeof fileLength === 'number' && fileLength > FILE_MAX_BYTES) {
    await reply(replies.fileTooBig(Math.round(FILE_MAX_BYTES / (1024 * 1024))));
    return true;
  }

  // Batas kuota (nama sama menimpa -> tidak menambah jumlah).
  const existing = findFileByName(userJid, name);
  const incomingBytes = typeof fileLength === 'number' ? fileLength : 0;
  const effCount = countFiles(userJid) + (existing ? 0 : 1);
  const effTotal = totalFileBytes(userJid) + incomingBytes - (existing ? Number(existing.size) || 0 : 0);
  if (effCount > FILE_MAX_COUNT) {
    await reply(replies.fileTooMany(FILE_MAX_COUNT));
    return true;
  }
  if (effTotal > FILE_MAX_TOTAL_BYTES) {
    await reply(replies.fileQuotaFull());
    return true;
  }

  // Unduh.
  let buffer;
  try {
    buffer = await downloadMedia(message);
  } catch {
    await reply(replies.fileSaveFailed());
    return true;
  }
  if (!buffer || !buffer.length) {
    await reply(replies.fileSaveFailed());
    return true;
  }
  if (buffer.length > FILE_MAX_BYTES) {
    await reply(replies.fileTooBig(Math.round(FILE_MAX_BYTES / (1024 * 1024))));
    return true;
  }
  // Cek ulang total dengan ukuran nyata (bila metadata tak menyediakan fileLength).
  if (totalFileBytes(userJid) + buffer.length - (existing ? Number(existing.size) || 0 : 0) > FILE_MAX_TOTAL_BYTES) {
    await reply(replies.fileQuotaFull());
    return true;
  }

  // Simpan: baris DB + tulis `<id>.<ext>` dalam satu transaksi (rollback bila gagal).
  // Bila folder atau penulisan file gagal -> balas lembut, TANPA meninggalkan baris DB.
  let attempted = null;
  try {
    ensureFilesDir();
    insertFileRecord(
      { userJid, name, filename: fileName || `${name}.${ext}`, mimetype: mimetype || null, size: buffer.length },
      (id) => {
        const diskName = `${id}.${ext}`;
        attempted = path.join(filesDir, diskName);
        fs.writeFileSync(attempted, buffer); // tulis file dulu, baru commit
        return { diskName };
      },
    );
  } catch {
    if (attempted) {
      try {
        fs.unlinkSync(attempted);
      } catch {
        /* abaikan */
      }
    }
    await reply(replies.fileSaveFailed());
    return true;
  }

  // Timpa: hapus file lama (disk + DB) setelah yang baru sukses.
  if (existing) {
    try {
      fs.unlinkSync(path.join(filesDir, existing.disk_name));
    } catch {
      /* file lama mungkin sudah tidak ada */
    }
    deleteFileById(userJid, existing.id);
  }

  const sizeText = humanSize(buffer.length);
  await reply(
    existing
      ? replies.fileReplaced(name, sizeText)
      : replies.fileSaved(name, sizeText) +
          (usedOriginalName ? `\n\n(Namanya aku ambil dari file aslinya ya ${sapa()} 🥰)` : ''),
  );
  return true;
}

/** Normalisasi JID dengan aman (tidak melempar error bila JID tidak valid). */
function normalizeJid(jid) {
  if (!jid || typeof jid !== 'string') return '';
  try {
    return jidNormalizedUser(jid);
  } catch {
    return '';
  }
}

/**
 * Ambil bagian angka sebelum "@" (abaikan suffix device seperti ":12").
 * Contoh: "62812:12@s.whatsapp.net" -> "62812"; "12345@lid" -> "12345".
 */
function bareNumber(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const [userPart = ''] = jid.split('@');
  const [number = ''] = userPart.split(':');
  return number;
}

/**
 * Deteksi self-chat (chat dengan diri sendiri / "Message Yourself").
 * Baileys 7.0.0-rc bisa memakai JID format baru (`@lid`) selain `@s.whatsapp.net`,
 * jadi kita cocokkan remoteJid ternormalisasi dengan SALAH SATU identitas bot
 * (`sock.user.id` atau `sock.user.lid`), dan sebagai cadangan bandingkan
 * bagian angka sebelum "@" (mengabaikan suffix device seperti ":12").
 */
export function isSelfChat(sock, remoteJid, fromMe) {
  if (!fromMe) return false;

  const target = normalizeJid(remoteJid);
  const targetNumber = bareNumber(remoteJid);
  const identities = [sock?.user?.id, sock?.user?.lid].filter(Boolean);

  return identities.some((identity) => {
    const idNorm = normalizeJid(identity);
    if (idNorm && idNorm === target) return true;
    const idNumber = bareNumber(identity);
    return idNumber.length > 0 && idNumber === targetNumber;
  });
}

/**
 * Pasang listener `messages.upsert`.
 * @param {import('@whiskeysockets/baileys').WASocket} sock
 * @param {object} opts
 * @param {(jid: string, text: string) => Promise<any>} opts.sendReply
 * @param {(id?: string) => boolean} [opts.isSentByBot] Deteksi agar balasan bot tidak memicu loop.
 * @param {(jid: string, content: object) => Promise<any>} [opts.sendDocument] Kirim dokumen
 *  (opsional; tanpa ini dibangun otomatis dari `sock`).
 * @param {(msg: object) => Promise<Buffer>} [opts.downloadMedia] Pengunduh media
 *  (opsional; bisa diinjeksi agar tes tanpa jaringan).
 */
export function attachMessageHandler(sock, { sendReply, isSentByBot, sendDocument, downloadMedia }) {
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      try {
        await handleOneMessage(sock, msg, { sendReply, isSentByBot, type, sendDocument, downloadMedia });
      } catch (err) {
        // Cetak error lengkap (beserta stack) agar tidak tertelan diam-diam.
        console.error('[handler] gagal memproses pesan:', err);
      }
    }
  });
}

async function handleOneMessage(sock, msg, { sendReply, isSentByBot, type, sendDocument, downloadMedia }) {
  if (!msg.message) return; // pesan kosong

  const remoteJid = msg.key?.remoteJid;
  if (!remoteJid) return;

  // Abaikan grup & status broadcast.
  if (remoteJid.endsWith('@g.us')) return;
  if (remoteJid === 'status@broadcast') return;

  const fromMe = !!msg.key?.fromMe;
  const selfChat = isSelfChat(sock, remoteJid, fromMe);

  // 'notify' selalu diproses; 'append' hanya khusus untuk self-chat.
  if (type !== 'notify' && !(type === 'append' && selfChat)) return;

  // Pesan fromMe hanya diproses untuk self-chat (jangan balas pesan kita ke orang lain).
  if (fromMe && !selfChat) return;
  // Cegah balasan bot memicu handler lagi (loop).
  if (isSentByBot?.(msg.key?.id)) return;

  // Simpan tugas per JID pengirim (self-chat memakai remoteJid milik bot sendiri).
  const userJid = normalizeJid(remoteJid);
  // Balas persis ke remoteJid yang diterima dari pesan masuk.
  const reply = (t) => sendReply(remoteJid, t);

  const text = extractText(msg);
  if (text.trim()) {
    // Pengirim dokumen bisa diinjeksi (tes); default memakai socket.
    const sender =
      typeof sendDocument === 'function'
        ? (content) => sendDocument(remoteJid, content)
        : (content) => sock.sendMessage(remoteJid, content);
    await processText({ userJid, text, reply, sendDocument: sender });
    return;
  }

  // Pesan tanpa teks: mungkin dokumen / media lain.
  if (!extractIncomingFile(msg)) return;

  // Pengunduh bisa diinjeksi (tes tanpa jaringan); default Baileys.
  const downloader =
    typeof downloadMedia === 'function'
      ? downloadMedia
      : (m) =>
          downloadMediaMessage(m, 'buffer', {}, { logger: silentMediaLogger, reuploadRequest: sock.updateMediaMessage });

  await handleIncomingDocument({ userJid, message: msg, reply, downloadMedia: downloader });
}
