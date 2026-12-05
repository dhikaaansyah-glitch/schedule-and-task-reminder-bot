// src/database.js
// Inisialisasi SQLite (better-sqlite3) + seluruh fungsi CRUD.
// Semua query memakai prepared statement dan data user difilter dengan user_jid.

import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dayjs, { nowStorage, fromStorageFormat, now, toStorageFormat, nextRepeatDate, dateKey, TIMEZONE } from './utils/time.js';
import { PESAN_PAGI_PENERIMA, JADWAL_KADALUWARSA_HARI } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'database.sqlite');

const db = new Database(DB_PATH);

// WAL agar baca/tulis lebih tahan lama & cepat.
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_jid     TEXT NOT NULL,
    title        TEXT NOT NULL,
    remind_at    TEXT NOT NULL,
    is_reminded  INTEGER DEFAULT 0,
    is_done      INTEGER DEFAULT 0,
    done_at      TEXT,
    repeat_rule  TEXT,
    remind_h1d   INTEGER DEFAULT 0,
    remind_h1h   INTEGER DEFAULT 0,
    created_at   TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_jid, is_done);
  CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(is_reminded, is_done, remind_at);

  CREATE TABLE IF NOT EXISTS user_state (
    user_jid          TEXT PRIMARY KEY,
    summary_enabled   INTEGER DEFAULT 1,
    last_summary_date TEXT,
    morning_greeting  INTEGER,
    last_greeting_date TEXT,
    last_greeting_idx INTEGER,
    schedule_reminder INTEGER,
    last_schedule_reminder_date TEXT
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_jid     TEXT NOT NULL,
    day_of_week  INTEGER NOT NULL,
    start_time   TEXT NOT NULL,
    end_time     TEXT,
    title        TEXT NOT NULL,
    location     TEXT,
    specific_date TEXT,
    created_at   TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_schedules_user
    ON schedules(user_jid, day_of_week, start_time);
`);

/** Definisi tabel `files` (dokumen tersimpan) — dipakai ulang agar migrasi idempoten. */
const FILES_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS files (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_jid   TEXT NOT NULL,
    name       TEXT NOT NULL,
    filename   TEXT NOT NULL,
    disk_name  TEXT NOT NULL,
    mimetype   TEXT,
    size       INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_files_user_name ON files(user_jid, name);
`;

/** Tambah kolom hanya bila belum ada (migrasi aman, tidak menghapus data). */
function ensureColumn(table, column, ddl) {
  const cols = db.pragma(`table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

/** Jalankan migrasi skema. Idempoten: aman dipanggil berkali-kali. */
export function runMigrations() {
  ensureColumn('tasks', 'remind_h1d', 'remind_h1d INTEGER DEFAULT 0');
  ensureColumn('tasks', 'remind_h1h', 'remind_h1h INTEGER DEFAULT 0');
  ensureColumn('tasks', 'repeat_rule', 'repeat_rule TEXT');
  ensureColumn('tasks', 'done_at', 'done_at TEXT');
  // Tabel state per user (ringkasan pagi + pesan semangat pagi), aman dijalankan berulang.
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_state (
      user_jid          TEXT PRIMARY KEY,
      summary_enabled   INTEGER DEFAULT 1,
      last_summary_date TEXT,
      morning_greeting  INTEGER,
      last_greeting_date TEXT,
      last_greeting_idx INTEGER,
      schedule_reminder INTEGER,
      last_schedule_reminder_date TEXT
    );
  `);
  // Migrasi aman untuk DB lama: tambah kolom hanya bila belum ada.
  // `morning_greeting` NULL berarti "ikut default" (lihat PESAN_PAGI_PENERIMA).
  ensureColumn('user_state', 'morning_greeting', 'morning_greeting INTEGER');
  ensureColumn('user_state', 'last_greeting_date', 'last_greeting_date TEXT');
  ensureColumn('user_state', 'last_greeting_idx', 'last_greeting_idx INTEGER');
  // Pengingat jadwal H-1: `schedule_reminder` NULL/1 = ON, 0 = OFF.
  ensureColumn('user_state', 'schedule_reminder', 'schedule_reminder INTEGER');
  ensureColumn('user_state', 'last_schedule_reminder_date', 'last_schedule_reminder_date TEXT');
  // Indeks variasi teks shift terakhir per jenis (cegah variasi sama dua hari berturut).
  ensureColumn('user_state', 'shift_idx_pagi', 'shift_idx_pagi INTEGER');
  ensureColumn('user_state', 'shift_idx_siang', 'shift_idx_siang INTEGER');
  ensureColumn('user_state', 'shift_idx_malam', 'shift_idx_malam INTEGER');
  ensureColumn('user_state', 'shift_idx_libur', 'shift_idx_libur INTEGER');
  // Tabel jadwal mingguan (tanpa menyentuh tabel lain).
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedules (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_jid     TEXT NOT NULL,
      day_of_week  INTEGER NOT NULL,
      start_time   TEXT NOT NULL,
      end_time     TEXT,
      title        TEXT NOT NULL,
      location     TEXT,
      specific_date TEXT,
      created_at   TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  // Migrasi aman untuk DB lama: kolom tanggal sekali-jalan (nullable).
  ensureColumn('schedules', 'specific_date', 'specific_date TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_schedules_user
      ON schedules(user_jid, day_of_week, start_time);
  `);
  // Indeks bantu dedupe (bukan unik, aman walau masih ada data lama) + tabel shift.
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_schedules_dedupe
      ON schedules(user_jid, specific_date, day_of_week, start_time);
  `);
  // Tabel shift otomatis (fitur shift) — tanpa menyentuh tabel lain.
  db.exec(`
    CREATE TABLE IF NOT EXISTS shifts (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      user_jid       TEXT NOT NULL,
      shift_date     TEXT NOT NULL,
      shift_type     TEXT NOT NULL,
      last_sent_date TEXT,
      created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_jid, shift_date)
    );
    CREATE INDEX IF NOT EXISTS idx_shifts_user_date ON shifts(user_jid, shift_date);
    CREATE INDEX IF NOT EXISTS idx_shifts_date ON shifts(shift_date);
  `);
  // Pastikan baris state ada untuk JID penerima default (upsert tanpa menimpa data).
  ensureMorningGreetingUsers();
  // Tabel dokumen tersimpan (fitur simpan & cari file) — tanpa menyentuh tabel lain.
  db.exec(FILES_TABLE_DDL);
}

runMigrations();

/* ------------------------------------------------------------------ */
/* Penanda pengingat bertahap                                          */
/* ------------------------------------------------------------------ */

const H24_MS = 24 * 60 * 60 * 1000;
const H1_MS = 60 * 60 * 1000;

/**
 * Tentukan penanda awal pengingat bertahap untuk sebuah deadline.
 * Bila jendela waktu (H-1 hari / 1 jam) SUDAH terlewat saat tugas dibuat,
 * penanda langsung diset 1 supaya tidak memicu pengingat yang sudah basi.
 * @param {string} remindAt Format "YYYY-MM-DD HH:mm" (WIB)
 * @returns {{h1d:number, h1h:number}}
 */
function stageFlagsFor(remindAt) {
  const diff = fromStorageFormat(remindAt).valueOf() - now().valueOf();
  return {
    h1d: diff <= H24_MS ? 1 : 0,
    h1h: diff <= H1_MS ? 1 : 0,
  };
}

// --- Prepared statements (dibuat sekali, dipakai berulang) ---------------
const stmtInsert = db.prepare(
  `INSERT INTO tasks (user_jid, title, remind_at, repeat_rule, remind_h1d, remind_h1h)
   VALUES (?, ?, ?, ?, ?, ?)`,
);

const stmtSelectDue = db.prepare(
  `SELECT * FROM tasks
   WHERE is_reminded = 0 AND is_done = 0 AND remind_at <= ?
   ORDER BY remind_at ASC`,
);

const stmtMarkReminded = db.prepare(`UPDATE tasks SET is_reminded = 1 WHERE id = ?`);

const stmtSelectActive = db.prepare(
  `SELECT * FROM tasks
   WHERE user_jid = ? AND is_done = 0
   ORDER BY remind_at ASC`,
);

const stmtSelectAll = db.prepare(
  `SELECT * FROM tasks
   WHERE user_jid = ?
   ORDER BY remind_at ASC`,
);

const stmtSelectOne = db.prepare(`SELECT * FROM tasks WHERE id = ? AND user_jid = ?`);

const stmtMarkDone = db.prepare(
  `UPDATE tasks SET is_done = 1, is_reminded = 1, done_at = ?
   WHERE id = ? AND user_jid = ?`,
);

const stmtDelete = db.prepare(`DELETE FROM tasks WHERE id = ? AND user_jid = ?`);

const stmtDeleteDone = db.prepare(`DELETE FROM tasks WHERE user_jid = ? AND is_done = 1`);

const stmtDeleteAll = db.prepare(`DELETE FROM tasks WHERE user_jid = ?`);

const stmtCompleteAll = db.prepare(
  `UPDATE tasks SET is_done = 1, is_reminded = 1, done_at = ?
   WHERE user_jid = ? AND is_done = 0`,
);

const stmtCountActive = db.prepare(
  `SELECT COUNT(*) AS n FROM tasks WHERE user_jid = ? AND is_done = 0`,
);

const stmtCountOverdue = db.prepare(
  `SELECT COUNT(*) AS n FROM tasks
   WHERE user_jid = ? AND is_done = 0 AND remind_at < ?`,
);

const stmtCountDoneBetween = db.prepare(
  `SELECT COUNT(*) AS n FROM tasks
   WHERE user_jid = ? AND is_done = 1 AND done_at IS NOT NULL
     AND substr(done_at, 1, 10) BETWEEN ? AND ?`,
);

const stmtDoneDates = db.prepare(
  `SELECT DISTINCT substr(done_at, 1, 10) AS d FROM tasks
   WHERE user_jid = ? AND is_done = 1 AND done_at IS NOT NULL`,
);

const stmtSelectRecentDone = db.prepare(
  `SELECT * FROM tasks
   WHERE user_jid = ? AND is_done = 1
   ORDER BY id DESC
   LIMIT ?`,
);

const stmtSelectActiveAll = db.prepare(
  `SELECT * FROM tasks
   WHERE is_done = 0
   ORDER BY remind_at ASC`,
);

const stmtUpdateDeadline = db.prepare(
  `UPDATE tasks
   SET remind_at = ?, is_reminded = 0, remind_h1d = ?, remind_h1h = ?
   WHERE id = ? AND user_jid = ?`,
);

const stmtUpdateTitle = db.prepare(`UPDATE tasks SET title = ? WHERE id = ? AND user_jid = ?`);

// Hentikan pengulangan: set repeat_rule = NULL (tugas tetap ada, tidak dihapus).
const stmtClearRepeat = db.prepare(
  `UPDATE tasks SET repeat_rule = NULL WHERE id = ? AND user_jid = ?`,
);

// Snooze: geser deadline dari SEKARANG; penanda bertahap diset 1 karena
// jendela H-1/1 jam lama sudah terlewat (hindari pengingat ganda).
const stmtSnooze = db.prepare(
  `UPDATE tasks
   SET remind_at = ?, is_reminded = 0, remind_h1d = 1, remind_h1h = 1
   WHERE id = ? AND user_jid = ?`,
);

const stmtMarkH1d = db.prepare(`UPDATE tasks SET remind_h1d = 1 WHERE id = ?`);
const stmtMarkH1h = db.prepare(`UPDATE tasks SET remind_h1h = 1 WHERE id = ?`);

// Cari kejadian berikutnya yang masih menunggu (cegah tugas berulang menumpuk).
const stmtFindPendingRepeat = db.prepare(
  `SELECT id FROM tasks
   WHERE user_jid = ? AND title = ? AND repeat_rule = ? AND is_done = 0 AND is_reminded = 0
   LIMIT 1`,
);

// --- Prepared statements state per user (ringkasan pagi) -----------------
const stmtEnsureState = db.prepare(
  `INSERT INTO user_state (user_jid, summary_enabled) VALUES (?, 1)
   ON CONFLICT(user_jid) DO NOTHING`,
);

const stmtSelectState = db.prepare(`SELECT * FROM user_state WHERE user_jid = ?`);

const stmtSetSummary = db.prepare(
  `UPDATE user_state SET summary_enabled = ? WHERE user_jid = ?`,
);

const stmtSetLastSummary = db.prepare(
  `UPDATE user_state SET last_summary_date = ? WHERE user_jid = ?`,
);

const stmtUsersWithActive = db.prepare(
  `SELECT DISTINCT user_jid FROM tasks WHERE is_done = 0`,
);

// --- Prepared statements pesan semangat pagi (morning greeting) ----------
const stmtSetMorning = db.prepare(
  `UPDATE user_state SET morning_greeting = ? WHERE user_jid = ?`,
);

const stmtSetMorningSent = db.prepare(
  `UPDATE user_state
   SET last_greeting_date = ?, last_greeting_idx = ?
   WHERE user_jid = ?`,
);

/** JID penerima default (dari config), dipakai untuk status efektif & daftar target. */
const DEFAULT_MORNING_JIDS = Array.isArray(PESAN_PAGI_PENERIMA) ? [...PESAN_PAGI_PENERIMA] : [];

// Status pesan pagi SELALU ON: penerima = seluruh JID di PESAN_PAGI_PENERIMA.
// (Kolom `morning_greeting` dibiarkan di DB agar data lama aman, tetapi tidak lagi dibaca.)
const stmtMorningTargets = db.prepare(
  DEFAULT_MORNING_JIDS.length
    ? `SELECT * FROM user_state WHERE user_jid IN (${placeholders(DEFAULT_MORNING_JIDS.length)})`
    : `SELECT * FROM user_state WHERE 0`,
);

// --- Prepared statements jadwal mingguan (schedules) ---------------------
const stmtInsertSchedule = db.prepare(
  `INSERT INTO schedules (user_jid, day_of_week, start_time, end_time, title, location, specific_date)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
);

const stmtSelectScheduleOne = db.prepare(`SELECT * FROM schedules WHERE id = ? AND user_jid = ?`);

// Entri tanpa jam (`start_time = ''`) selalu ditampilkan SETELAH entri berjam.
const stmtSchedulesAll = db.prepare(
  `SELECT * FROM schedules
   WHERE user_jid = ?
   ORDER BY day_of_week ASC, CASE WHEN start_time = '' THEN 1 ELSE 0 END ASC,
            start_time ASC, id ASC`,
);

const stmtSchedulesByDay = db.prepare(
  `SELECT * FROM schedules
   WHERE user_jid = ? AND day_of_week = ? AND specific_date IS NULL
   ORDER BY CASE WHEN start_time = '' THEN 1 ELSE 0 END ASC, start_time ASC, id ASC`,
);

const stmtSchedulesBySpecificDate = db.prepare(
  `SELECT * FROM schedules
   WHERE user_jid = ? AND specific_date = ?
   ORDER BY CASE WHEN start_time = '' THEN 1 ELSE 0 END ASC, start_time ASC, id ASC`,
);

const stmtDeleteSchedule = db.prepare(`DELETE FROM schedules WHERE id = ? AND user_jid = ?`);

const stmtDeleteSchedulesByDay = db.prepare(
  `DELETE FROM schedules WHERE user_jid = ? AND day_of_week = ?`,
);

const stmtDeleteAllSchedules = db.prepare(`DELETE FROM schedules WHERE user_jid = ?`);

// Bersihkan entri bertanggal yang sudah lewat (dipakai scheduler).
const stmtDeletePastSchedules = db.prepare(
  `DELETE FROM schedules WHERE specific_date IS NOT NULL AND specific_date < ?`,
);

// Bersihkan entri MINGGUAN yang umurnya lebih dari batas (dipakai bila retention > 0).
const stmtDeleteOldWeeklySchedules = db.prepare(
  `DELETE FROM schedules
   WHERE specific_date IS NULL AND date(created_at) < ?`,
);

const stmtScheduleUsers = db.prepare(`SELECT DISTINCT user_jid FROM schedules`);

// Urut id (dipakai saat dedupe: pertahankan id terkecil).
const stmtSchedulesAllById = db.prepare(
  `SELECT * FROM schedules WHERE user_jid = ? ORDER BY id ASC`,
);

// --- Prepared statements state pengingat jadwal (user_state) -------------
const stmtSetScheduleReminder = db.prepare(
  `UPDATE user_state SET schedule_reminder = ? WHERE user_jid = ?`,
);

const stmtSetLastScheduleReminder = db.prepare(
  `UPDATE user_state SET last_schedule_reminder_date = ? WHERE user_jid = ?`,
);

// Transaksi: ganti SELURUH jadwal user (hapus lalu isi ulang) secara atomik.
const replaceSchedulesTxn = db.transaction((userJid, list) => {
  stmtDeleteAllSchedules.run(userJid);
  for (const item of list) {
    stmtInsertSchedule.run(
      userJid,
      item.day,
      item.start,
      item.end ?? null,
      item.title,
      item.location ?? null,
      item.specificDate ?? null,
    );
  }
});

/* ------------------------------------------------------------------ */
/* API publik                                                          */
/* ------------------------------------------------------------------ */

/**
 * Tambah tugas baru.
 * @param {string} userJid JID pengguna.
 * @param {string} title Nama tugas.
 * @param {string} remindAt Format "YYYY-MM-DD HH:mm" (WIB).
 * @param {string|null} [repeatRule] 'daily' | 'weekly' | 'monthly' | null.
 * @returns {object} baris tugas yang baru dibuat.
 */
export function addTask(userJid, title, remindAt, repeatRule = null) {
  const { h1d, h1h } = stageFlagsFor(remindAt);
  const info = stmtInsert.run(userJid, title, remindAt, repeatRule ?? null, h1d, h1h);
  return stmtSelectOne.get(info.lastInsertRowid, userJid);
}

/**
 * Daftar tugas aktif (belum selesai), terurut berdasarkan waktu.
 * @param {string} userJid
 */
export function getActiveTasks(userJid) {
  return stmtSelectActive.all(userJid);
}

/**
 * Daftar seluruh tugas user (aktif + selesai).
 * @param {string} userJid
 */
export function getAllTasks(userJid) {
  return stmtSelectAll.all(userJid);
}

/** Ambil satu tugas milik user. */
export function getTask(userJid, id) {
  return stmtSelectOne.get(id, userJid);
}

/**
 * Ambil tugas berdasarkan nomor urut pada daftar aktif (1-based),
 * seperti yang ditampilkan bot ke pengguna.
 */
export function getActiveTaskByNumber(userJid, number) {
  const tasks = stmtSelectActive.all(userJid);
  const idx = number - 1;
  if (idx < 0 || idx >= tasks.length) return null;
  return tasks[idx];
}

/** Tandai tugas selesai (hanya milik user). Return true bila berubah. */
export function completeTask(userJid, id) {
  return stmtMarkDone.run(nowStorage(), id, userJid).changes > 0;
}

/** Hapus tugas (hanya milik user). Return true bila terhapus. */
export function deleteTask(userJid, id) {
  return stmtDelete.run(id, userJid).changes > 0;
}

/** Hapus semua tugas yang sudah selesai milik user. Return jumlah terhapus. */
export function deleteDoneTasks(userJid) {
  return stmtDeleteDone.run(userJid).changes;
}

/** Hapus SEMUA tugas milik user (aktif + selesai). Return jumlah terhapus. */
export function deleteAllTasks(userJid) {
  return stmtDeleteAll.run(userJid).changes;
}

/** Tandai semua tugas aktif milik user sebagai selesai. Return jumlah berubah. */
export function completeAllTasks(userJid) {
  return stmtCompleteAll.run(nowStorage(), userJid).changes;
}

/**
 * Ambil `limit` tugas selesai terakhir milik user (paling baru di atas).
 * @param {string} userJid
 * @param {number} [limit=10]
 */
export function getRecentDoneTasks(userJid, limit = 10) {
  return stmtSelectRecentDone.all(userJid, limit);
}

/** Bangun placeholder "?, ?, ?" untuk klausa IN. */
function placeholders(count) {
  return new Array(count).fill('?').join(', ');
}

/**
 * Hapus beberapa tugas sekaligus (berdasarkan array id, hanya milik user).
 * @param {string} userJid
 * @param {number[]} ids
 * @returns {number} jumlah baris terhapus
 */
export function deleteTasksByIds(userJid, ids) {
  const list = (ids || []).filter((n) => Number.isInteger(n));
  if (!list.length) return 0;
  const stmt = db.prepare(
    `DELETE FROM tasks WHERE user_jid = ? AND id IN (${placeholders(list.length)})`,
  );
  return stmt.run(userJid, ...list).changes;
}

/**
 * Tandai beberapa tugas sekaligus selesai (berdasarkan array id, hanya milik user).
 * Sekaligus set is_reminded = 1.
 * @param {string} userJid
 * @param {number[]} ids
 * @returns {number} jumlah baris berubah
 */
export function completeTasksByIds(userJid, ids) {
  const list = (ids || []).filter((n) => Number.isInteger(n));
  if (!list.length) return 0;
  const stmt = db.prepare(
    `UPDATE tasks SET is_done = 1, is_reminded = 1, done_at = ?
     WHERE user_jid = ? AND id IN (${placeholders(list.length)})`,
  );
  return stmt.run(nowStorage(), userJid, ...list).changes;
}

/**
 * Ubah deadline tugas. Sekaligus reset seluruh penanda pengingat
 * (is_reminded, remind_h1d, remind_h1h) agar pengingat dikirim ulang
 * sesuai waktu baru. Penanda H-1/1 jam diset ulang berdasarkan jendela waktu baru.
 * @returns {object|null} baris tugas terbaru, atau null bila tidak ditemukan
 */
export function updateTaskDeadline(id, userJid, remindAt) {
  const { h1d, h1h } = stageFlagsFor(remindAt);
  const changes = stmtUpdateDeadline.run(remindAt, h1d, h1h, id, userJid).changes;
  return changes > 0 ? stmtSelectOne.get(id, userJid) : null;
}

/** Ubah judul tugas (hanya milik user). Return baris terbaru atau null. */
export function updateTaskTitle(id, userJid, title) {
  const changes = stmtUpdateTitle.run(title, id, userJid).changes;
  return changes > 0 ? stmtSelectOne.get(id, userJid) : null;
}

/**
 * Hentikan pengulangan sebuah tugas: set `repeat_rule = NULL`.
 * Tugas TETAP ada sebagai tugas biasa (kejadian saat ini tidak dihapus),
 * hanya tidak akan membuat kejadian berikutnya.
 * @returns {boolean} true bila ada baris yang diubah
 */
export function clearRepeatRule(userJid, id) {
  return stmtClearRepeat.run(id, userJid).changes > 0;
}

/**
 * Tunda (snooze) pengingat sebuah tugas ke waktu baru (dihitung dari sekarang).
 * Reset is_reminded ke 0, dan set penanda bertahap ke 1 (sudah lewat).
 * @returns {object|null} baris tugas terbaru, atau null bila tidak ditemukan
 */
export function snoozeTask(id, userJid, remindAt) {
  const changes = stmtSnooze.run(remindAt, id, userJid).changes;
  return changes > 0 ? stmtSelectOne.get(id, userJid) : null;
}

/** Semua tugas aktif (belum selesai) dari SEMUA user, urut remind_at ASC. */
export function getAllActiveTasks() {
  return stmtSelectActiveAll.all();
}

/**
 * Tandai sebuah tahap pengingat sudah terkirim.
 * @param {number} id
 * @param {'main'|'h1d'|'h1h'} stage
 */
export function markRemindStage(id, stage) {
  if (stage === 'h1d') return stmtMarkH1d.run(id).changes > 0;
  if (stage === 'h1h') return stmtMarkH1h.run(id).changes > 0;
  return stmtMarkReminded.run(id).changes > 0;
}

/**
 * Ambil tugas yang jatuh tempo (belum diingatkan & belum selesai)
 * pada waktu <= `nowStr` (format penyimpanan WIB).
 * @param {string} nowStr
 */
export function getDueTasks(nowStr = nowStorage()) {
  return stmtSelectDue.all(nowStr);
}

/** Tandai sebuah tugas sudah diingatkan. */
export function markReminded(id) {
  return stmtMarkReminded.run(id).changes > 0;
}

/** Jumlah tugas aktif milik user. */
export function countActiveTasks(userJid) {
  return stmtCountActive.get(userJid).n;
}

/** Jumlah tugas aktif yang sudah terlewat tenggat (remind_at < nowStr). */
export function countOverdueActive(userJid, nowStr = nowStorage()) {
  return stmtCountOverdue.get(userJid, nowStr).n;
}

/** Jumlah tugas selesai milik user dengan tanggal selesai antara dua tanggal (inklusif). */
export function countDoneBetween(userJid, fromDateKey, toDateKey) {
  return stmtCountDoneBetween.get(userJid, fromDateKey, toDateKey).n;
}

/** Daftar tanggal (YYYY-MM-DD) saat user menyelesaikan minimal satu tugas. */
export function getDoneDates(userJid) {
  return stmtDoneDates.all(userJid).map((r) => r.d);
}

/**
 * Buat kejadian berikutnya untuk tugas berulang (roll-forward).
 * - Menyalin judul & repeat_rule, menggeser remind_at sesuai aturan.
 * - Semua penanda pengingat direset ke 0 oleh addTask (berdasarkan waktu baru).
 * - Tidak menumpuk: dilewati bila sudah ada kejadian berikutnya yang menunggu.
 * @param {object} task Baris tugas berulang (harus punya repeat_rule).
 * @returns {object|null} baris tugas baru, atau null bila tidak dibuat.
 */
export function rollRepeatForward(task) {
  if (!task || !task.repeat_rule) return null;

  const pending = stmtFindPendingRepeat.get(task.user_jid, task.title, task.repeat_rule);
  if (pending) return null; // sudah ada kejadian berikutnya yang menunggu

  const nextAt = toStorageFormat(nextRepeatDate(task.remind_at, task.repeat_rule));
  return addTask(task.user_jid, task.title, nextAt, task.repeat_rule);
}

/* ------------------------------------------------------------------ */
/* State per user (ringkasan pagi)                                     */
/* ------------------------------------------------------------------ */

/** Pastikan baris state user ada, lalu kembalikan barisnya. */
export function getUserState(userJid) {
  stmtEnsureState.run(userJid);
  return stmtSelectState.get(userJid);
}

/** Nyalakan/matikan ringkasan pagi untuk user. */
export function setSummaryEnabled(userJid, enabled) {
  getUserState(userJid); // pastikan baris ada
  stmtSetSummary.run(enabled ? 1 : 0, userJid);
  return stmtSelectState.get(userJid);
}

/** Catat tanggal terakhir ringkasan pagi dikirim untuk user. */
export function setLastSummaryDate(userJid, dateKey) {
  getUserState(userJid);
  stmtSetLastSummary.run(dateKey, userJid);
  return stmtSelectState.get(userJid);
}

/** Daftar JID user yang masih punya tugas aktif. */
export function getUsersWithActiveTasks() {
  return stmtUsersWithActive.all().map((r) => r.user_jid);
}

/* ------------------------------------------------------------------ */
/* Pesan semangat pagi per user                                        */
/* ------------------------------------------------------------------ */

/** Pastikan baris state ada untuk semua JID penerima default (upsert, tanpa menimpa data). */
export function ensureMorningGreetingUsers() {
  // Dibuat sendiri (bukan memakai statement global) agar aman dipanggil saat migrasi awal.
  const stmt = db.prepare(
    `INSERT INTO user_state (user_jid, summary_enabled) VALUES (?, 1)
     ON CONFLICT(user_jid) DO NOTHING`,
  );
  const list = Array.isArray(PESAN_PAGI_PENERIMA) ? PESAN_PAGI_PENERIMA : [];
  for (const jid of list) stmt.run(jid);
}

/**
 * Status efektif pesan semangat pagi untuk user.
 * Selalu `true` (status pesan pagi selalu ON; kolom `morning_greeting` tidak lagi dibaca).
 */
export function morningGreetingEnabled() {
  return true;
}

/** Nyalakan/matikan pesan semangat pagi untuk user (menyimpan 1/0). */
export function setMorningGreeting(userJid, enabled) {
  getUserState(userJid);
  stmtSetMorning.run(enabled ? 1 : 0, userJid);
  return stmtSelectState.get(userJid);
}

/**
 * Catat tanggal (WIB) pesan pagi terakhir terkirim + indeks variasi yang dipakai.
 * Dipanggil scheduler SETELAH pesan benar-benar terkirim.
 */
export function markMorningGreetingSent(userJid, dateKeyValue, idx = null) {
  getUserState(userJid);
  stmtSetMorningSent.run(dateKeyValue, idx ?? null, userJid);
  return stmtSelectState.get(userJid);
}

/**
 * Daftar user yang HARUS dikirimi pesan pagi (status efektif ON).
 * Baris state JID penerima default dipastikan ada lebih dulu.
 * @returns {Array<{user_jid:string,last_greeting_date:string|null,last_greeting_idx:number|null}>}
 */
export function getMorningGreetingTargets() {
  ensureMorningGreetingUsers();
  return DEFAULT_MORNING_JIDS.length
    ? stmtMorningTargets.all(...DEFAULT_MORNING_JIDS)
    : stmtMorningTargets.all();
}

/* ------------------------------------------------------------------ */
/* Jadwal mingguan (schedules)                                         */
/* ------------------------------------------------------------------ */

/**
 * Tambah satu entri jadwal.
 * @param {string} userJid
 * @param {{day:number,start:string,end?:string|null,title:string,location?:string|null}} item
 * @returns {object} baris jadwal yang baru dibuat
 */
export function addSchedule(userJid, item) {
  const info = stmtInsertSchedule.run(
    userJid,
    item.day,
    item.start,
    item.end ?? null,
    item.title,
    item.location ?? null,
    item.specificDate ?? null,
  );
  return stmtSelectScheduleOne.get(info.lastInsertRowid, userJid);
}

/**
 * Normalisasi judul entri jadwal untuk pembanding duplikat:
 * huruf kecil, spasi rapi, tanpa bullet/nomor di awal.
 * @param {string} title
 * @returns {string}
 */
export function normalizeScheduleTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/^\s*(?:[•*·\-–—]|\d+[.)])\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kunci pembanding duplikat entri jadwal.
 * Dua entri dianggap sama bila hari (atau specific_date), jam mulai, dan judul sama.
 * Menerima baris DB (snake_case) maupun objek input (camelCase).
 * @param {object} item
 * @returns {string}
 */
export function scheduleKey(item) {
  const date = item.specificDate ?? item.specific_date ?? null;
  const day = item.day ?? item.day_of_week ?? null;
  const dayKey = date ? `t:${date}` : `d:${day}`;
  const start = String(item.start ?? item.start_time ?? '').trim();
  return `${dayKey}|${start}|${normalizeScheduleTitle(item.title)}`;
}

/** Kunci duplikat untuk seluruh jadwal user (untuk pengecekan cepat). */
function existingScheduleKeys(userJid) {
  const set = new Set();
  for (const row of stmtSchedulesAll.all(userJid)) set.add(scheduleKey(row));
  return set;
}

/**
 * Tambah BANYAK entri jadwal, LEWATI yang duplikat (termasuk duplikat dalam
 * satu daftar). Entri dianggap sama bila hari (atau specific_date), jam mulai,
 * dan judul (huruf kecil, spasi rapi, tanpa bullet) sama.
 * @returns {{added:number, skipped:number, entries:Array<object>}}
 */
export function addSchedulesDetailed(userJid, list) {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return { added: 0, skipped: 0, entries: [] };

  const existing = existingScheduleKeys(userJid);
  const seen = new Set();
  const toInsert = [];
  let skipped = 0;

  for (const item of items) {
    const key = scheduleKey(item);
    if (existing.has(key) || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    toInsert.push(item);
  }

  if (toInsert.length) {
    const txn = db.transaction(() => {
      for (const item of toInsert) {
        stmtInsertSchedule.run(
          userJid,
          item.day,
          item.start,
          item.end ?? null,
          item.title,
          item.location ?? null,
          item.specificDate ?? null,
        );
      }
    });
    txn();
  }

  return { added: toInsert.length, skipped, entries: toInsert };
}

/**
 * Tambah BANYAK entri jadwal dalam satu transaksi (lewati duplikat).
 * @returns {number} jumlah entri BARU yang ditambahkan
 */
export function addSchedules(userJid, list) {
  return addSchedulesDetailed(userJid, list).added;
}

/** Jadwal satu hari (1=Senin .. 7=Minggu), urut jam mulai (entri tanpa jam di akhir). */
export function getSchedulesByDay(userJid, dayOfWeek) {
  return stmtSchedulesByDay.all(userJid, dayOfWeek);
}

/** Jadwal bertanggal tertentu (kunci "YYYY-MM-DD"), urut jam mulai. */
export function getSchedulesBySpecificDate(userJid, dateKeyValue) {
  return stmtSchedulesBySpecificDate.all(userJid, dateKeyValue);
}

/** Seluruh jadwal user, urut hari lalu jam mulai. */
export function getAllSchedules(userJid) {
  return stmtSchedulesAll.all(userJid);
}

/** Hapus satu jadwal milik user (berdasarkan id). Return true bila terhapus. */
export function deleteScheduleById(userJid, id) {
  return stmtDeleteSchedule.run(id, userJid).changes > 0;
}

/** Hapus SEMUA jadwal pada satu hari milik user. Return jumlah terhapus. */
export function deleteSchedulesByDay(userJid, dayOfWeek) {
  return stmtDeleteSchedulesByDay.run(userJid, dayOfWeek).changes;
}

/** Hapus SELURUH jadwal milik user. Return jumlah terhapus. */
export function deleteAllSchedules(userJid) {
  return stmtDeleteAllSchedules.run(userJid).changes;
}

/**
 * Ganti SELURUH jadwal user dengan daftar baru, dalam SATU transaksi
 * (hapus semua lalu isi ulang). Bila gagal di tengah, tidak ada perubahan.
 * @returns {number} jumlah entri pada jadwal baru
 */
export function replaceAllSchedules(userJid, list) {
  const items = (Array.isArray(list) ? list : []).map((item) => ({
    day: item.day,
    start: item.start,
    end: item.end ?? null,
    title: item.title,
    location: item.location ?? null,
    specificDate: item.specificDate ?? null,
  }));
  replaceSchedulesTxn(userJid, items);
  return items.length;
}

/**
 * Hapus entri jadwal BERTANGGAL yang sudah lewat (sebelum `todayKey`).
 * Entri mingguan (specific_date NULL) tidak tersentuh.
 * @returns {number} jumlah baris terhapus
 */
export function deletePastSchedules(todayKey = dateKey(now())) {
  return stmtDeletePastSchedules.run(todayKey).changes;
}

/**
 * Hapus entri MINGGUAN yang umurnya lebih dari `retentionDays` hari.
 * `retentionDays <= 0` -> mati (tidak menghapus apa pun).
 * @param {string} todayKey "YYYY-MM-DD" (WIB)
 * @param {number} retentionDays
 * @returns {number} jumlah baris terhapus
 */
export function deleteOldWeeklySchedules(todayKey = dateKey(now()), retentionDays = JADWAL_KADALUWARSA_HARI) {
  const days = Number(retentionDays);
  if (!Number.isFinite(days) || days <= 0) return 0;
  const cutoff = dayjs.tz(todayKey, 'YYYY-MM-DD', TIMEZONE).subtract(days, 'day').format('YYYY-MM-DD');
  return stmtDeleteOldWeeklySchedules.run(cutoff).changes;
}

/**
 * Bersihkan jadwal kadaluwarsa: entri bertanggal yang sudah lewat + (bila aktif)
 * entri mingguan yang umurnya melewati `JADWAL_KADALUWARSA_HARI`.
 * Idempoten; dipanggil cron harian & saat bot start.
 * @returns {number} total baris terhapus
 */
export function cleanupExpiredSchedules(todayKey = dateKey(now()), retentionDays = JADWAL_KADALUWARSA_HARI) {
  let removed = deletePastSchedules(todayKey);
  removed += deleteOldWeeklySchedules(todayKey, retentionDays);
  return removed;
}

/** Daftar JID user yang punya minimal satu jadwal. */
export function getUsersWithSchedules() {
  return stmtScheduleUsers.all().map((r) => r.user_jid);
}

/**
 * Hapus jadwal duplikat milik satu user (pertahankan id terkecil).
 * Idempoten: aman dipanggil berkali-kali.
 * @returns {number} jumlah baris duplikat yang dihapus
 */
export function dedupeSchedules(userJid) {
  const rows = stmtSchedulesAllById.all(userJid);
  const seen = new Set();
  const toDelete = [];
  for (const row of rows) {
    const key = scheduleKey(row);
    if (seen.has(key)) toDelete.push(row.id);
    else seen.add(key);
  }
  if (!toDelete.length) return 0;
  const txn = db.transaction(() => {
    for (const id of toDelete) stmtDeleteSchedule.run(id, userJid);
  });
  txn();
  return toDelete.length;
}

/**
 * Jalankan dedupe untuk SEMUA user yang punya jadwal.
 * @returns {number} total baris duplikat yang dihapus
 */
export function dedupeAllSchedules() {
  let total = 0;
  for (const userJid of stmtScheduleUsers.all().map((r) => r.user_jid)) {
    total += dedupeSchedules(userJid);
  }
  return total;
}

/**
 * Status efektif pengingat jadwal H-1 untuk user.
 * `schedule_reminder = 0` -> OFF; NULL atau 1 -> ON.
 */
export function scheduleReminderEnabled(userJid) {
  const state = getUserState(userJid);
  const value = state?.schedule_reminder;
  if (value === null || value === undefined) return true;
  return Number(value) === 1;
}

/** Nyalakan/matikan pengingat jadwal H-1 untuk user. */
export function setScheduleReminder(userJid, enabled) {
  getUserState(userJid);
  stmtSetScheduleReminder.run(enabled ? 1 : 0, userJid);
  return stmtSelectState.get(userJid);
}

/** Catat tanggal (WIB) pengingat jadwal terakhir terkirim (cegah ganda sehari). */
export function markScheduleReminderSent(userJid, dateKeyValue) {
  getUserState(userJid);
  stmtSetLastScheduleReminder.run(dateKeyValue, userJid);
  return stmtSelectState.get(userJid);
}

/* ------------------------------------------------------------------ */
/* Shift otomatis (tabel shifts)                                       */
/* ------------------------------------------------------------------ */

// Simpan/ubah shift satu tanggal. Bila jenisnya berubah, tanda kirim di-reset
// (biar notifikasi jenis baru tetap terkirim); bila sama, tanda dipertahankan.
const stmtUpsertShift = db.prepare(
  `INSERT INTO shifts (user_jid, shift_date, shift_type, last_sent_date)
   VALUES (?, ?, ?, NULL)
   ON CONFLICT(user_jid, shift_date) DO UPDATE SET
     shift_type = excluded.shift_type,
     last_sent_date = CASE
       WHEN shifts.shift_type = excluded.shift_type THEN shifts.last_sent_date
       ELSE NULL
     END`,
);

const stmtSelectShiftsByUser = db.prepare(
  `SELECT * FROM shifts WHERE user_jid = ? ORDER BY shift_date ASC, id ASC`,
);

const stmtSelectShiftByDate = db.prepare(
  `SELECT * FROM shifts WHERE user_jid = ? AND shift_date = ?`,
);

const stmtSelectShiftsOnDate = db.prepare(
  `SELECT * FROM shifts WHERE shift_date = ? ORDER BY user_jid ASC`,
);

const stmtDeleteShiftByDate = db.prepare(
  `DELETE FROM shifts WHERE user_jid = ? AND shift_date = ?`,
);

const stmtDeleteAllShifts = db.prepare(`DELETE FROM shifts WHERE user_jid = ?`);

const stmtMarkShiftSent = db.prepare(
  `UPDATE shifts SET last_sent_date = ? WHERE user_jid = ? AND shift_date = ?`,
);

const stmtDeletePastShifts = db.prepare(`DELETE FROM shifts WHERE shift_date < ?`);

const stmtShiftUsers = db.prepare(`SELECT DISTINCT user_jid FROM shifts`);

/**
 * Simpan/ubah shift satu tanggal (unuk per user_jid + shift_date).
 * @returns {number} jumlah baris terpengaruh (selalu 1)
 */
export function upsertShift(userJid, shiftDate, shiftType) {
  return stmtUpsertShift.run(userJid, shiftDate, shiftType).changes;
}

/** Seluruh shift milik user, urut tanggal. */
export function getShiftsByUser(userJid) {
  return stmtSelectShiftsByUser.all(userJid);
}

/** Shift satu tanggal (satu baris) atau undefined. */
export function getShiftByDate(userJid, shiftDate) {
  return stmtSelectShiftByDate.get(userJid, shiftDate);
}

/** Seluruh shift pada satu tanggal untuk semua user (dipakai scheduler). */
export function getShiftsOnDate(shiftDate) {
  return stmtSelectShiftsOnDate.all(shiftDate);
}

/** Hapus shift satu tanggal milik user. Return true bila terhapus. */
export function deleteShiftByDate(userJid, shiftDate) {
  return stmtDeleteShiftByDate.run(userJid, shiftDate).changes > 0;
}

/** Hapus SELURUH shift milik user. Return jumlah terhapus. */
export function deleteAllShifts(userJid) {
  return stmtDeleteAllShifts.run(userJid).changes;
}

/** Tandai shift sudah terkirim pada tanggal tertentu (cegah ganda). */
export function markShiftSent(userJid, shiftDate) {
  return stmtMarkShiftSent.run(shiftDate, userJid, shiftDate).changes > 0;
}

/**
 * Hapus shift yang tanggalnya sudah lewat (sebelum `todayKey`).
 * @returns {number} jumlah baris terhapus
 */
export function deletePastShifts(todayKey = dateKey(now())) {
  return stmtDeletePastShifts.run(todayKey).changes;
}

/** Daftar JID user yang punya data shift. */
export function getUsersWithShifts() {
  return stmtShiftUsers.all().map((r) => r.user_jid);
}

/* ------------------------------------------------------------------ */
/* Indeks variasi teks shift terakhir (cegah variasi sama beruntun)    */
/* ------------------------------------------------------------------ */

/** Kolom `user_state` penyimpan indeks variasi terakhir tiap jenis shift. */
const SHIFT_IDX_COLUMN = {
  pagi: 'shift_idx_pagi',
  siang: 'shift_idx_siang',
  malam: 'shift_idx_malam',
  libur: 'shift_idx_libur',
};

const stmtShiftIdxGet = {};
const stmtShiftIdxSet = {};
for (const [type, col] of Object.entries(SHIFT_IDX_COLUMN)) {
  stmtShiftIdxGet[type] = db.prepare(`SELECT ${col} AS idx FROM user_state WHERE user_jid = ?`);
  stmtShiftIdxSet[type] = db.prepare(`UPDATE user_state SET ${col} = ? WHERE user_jid = ?`);
}

/**
 * Indeks variasi teks shift terakhir yang dikirim ke user untuk satu jenis.
 * @returns {number|null} null bila belum pernah / kolom kosong
 */
export function getShiftTextIndex(userJid, type) {
  const stmt = stmtShiftIdxGet[type];
  if (!stmt) return null;
  const row = stmt.get(userJid);
  return row && Number.isInteger(row.idx) ? row.idx : null;
}

/** Simpan indeks variasi teks shift terakhir untuk user + jenis. */
export function setShiftTextIndex(userJid, type, idx) {
  const stmt = stmtShiftIdxSet[type];
  if (!stmt) return 0;
  stmtEnsureState.run(userJid); // pastikan baris state ada sebelum update
  return stmt.run(idx, userJid).changes;
}

/* ------------------------------------------------------------------ */
/* Dokumen tersimpan (tabel files)                                     */
/* ------------------------------------------------------------------ */

const stmtInsertFileStub = db.prepare(
  `INSERT INTO files (user_jid, name, filename, disk_name, mimetype, size)
   VALUES (?, ?, ?, '', ?, ?)`,
);

const stmtSetFileDiskName = db.prepare(`UPDATE files SET disk_name = ? WHERE id = ?`);

const stmtFilesByUser = db.prepare(
  `SELECT * FROM files WHERE user_jid = ? ORDER BY name COLLATE NOCASE ASC, id ASC`,
);

const stmtFileById = db.prepare(`SELECT * FROM files WHERE user_jid = ? AND id = ?`);

const stmtFileByName = db.prepare(
  `SELECT * FROM files WHERE user_jid = ? AND lower(name) = lower(?) ORDER BY id ASC LIMIT 1`,
);

const stmtCountFiles = db.prepare(`SELECT COUNT(*) AS n FROM files WHERE user_jid = ?`);

const stmtSumFileSizes = db.prepare(
  `SELECT COALESCE(SUM(size), 0) AS total FROM files WHERE user_jid = ?`,
);

const stmtDeleteFile = db.prepare(`DELETE FROM files WHERE user_jid = ? AND id = ?`);

const stmtDeleteAllFiles = db.prepare(`DELETE FROM files WHERE user_jid = ?`);

const stmtRenameFile = db.prepare(`UPDATE files SET name = ? WHERE user_jid = ? AND id = ?`);

/**
 * Simpan baris file + tulis isinya ke disk dalam SATU transaksi.
 * Alur: insert baris (dapat `id`) → panggil `writeToDisk(id)` untuk menulis
 * `<id>.<ext>` → catat `disk_name`. Bila salah satu langkah gagal, transaksi
 * di-rollback sehingga **tidak pernah ada baris DB tanpa file**.
 * @param {{userJid:string,name:string,filename:string,mimetype?:string,size?:number}} meta
 * @param {(id:number)=>{diskName:string}} writeToDisk Penulis file (dipanggil dengan id baru).
 * @returns {{id:number, diskName:string}}
 */
export function insertFileRecord({ userJid, name, filename, mimetype = null, size = null }, writeToDisk) {
  const tx = db.transaction(() => {
    const info = stmtInsertFileStub.run(userJid, name, filename, mimetype, size);
    const id = Number(info.lastInsertRowid);
    const { diskName } = writeToDisk(id);
    stmtSetFileDiskName.run(diskName, id);
    return { id, diskName };
  });
  return tx();
}

/** Seluruh file milik user, urut nama (tidak peka huruf besar). */
export function getFilesByUser(userJid) {
  return stmtFilesByUser.all(userJid);
}

/** Satu file milik user berdasarkan id, atau undefined. */
export function getFileById(userJid, id) {
  return stmtFileById.get(userJid, id);
}

/** File milik user dengan nama sama (tidak peka huruf besar), atau undefined. */
export function findFileByName(userJid, name) {
  return stmtFileByName.get(userJid, name);
}

/** Jumlah file milik user. */
export function countFiles(userJid) {
  return stmtCountFiles.get(userJid).n;
}

/** Total ukuran (byte) seluruh file milik user. */
export function totalFileBytes(userJid) {
  return stmtSumFileSizes.get(userJid).total;
}

/** Hapus satu file milik user. Return true bila terhapus. */
export function deleteFileById(userJid, id) {
  return stmtDeleteFile.run(userJid, id).changes > 0;
}

/** Hapus SEMUA file milik user. Return jumlah terhapus (dipakai tes). */
export function deleteAllFiles(userJid) {
  return stmtDeleteAllFiles.run(userJid).changes;
}

/** Ganti nama file. Return true bila berubah. */
export function renameFile(userJid, id, newName) {
  return stmtRenameFile.run(newName, userJid, id).changes > 0;
}

/** Tutup koneksi database dengan rapi (dipakai saat shutdown). */
export function closeDatabase() {
  try {
    db.close();
  } catch {
    /* abaikan bila sudah tertutup */
  }
}

export { db };
