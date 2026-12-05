// src/index.js
// Entry point: koneksi WhatsApp (Baileys), auto-reconnect, dan start scheduler.

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { attachMessageHandler } from './handler.js';
import { startScheduler, stopScheduler } from './scheduler.js';
import { closeDatabase } from './database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.join(__dirname, '..', 'auth_info_baileys');
const RECONNECT_DELAY_MS = 3000;

// Level silent agar log Baileys tidak menutupi QR di terminal.
const logger = pino({ level: 'silent' });

let sock = null;
let isConnected = false;
let schedulerStarted = false;
let reconnectTimer = null;
let shuttingDown = false;

// ID pesan yang dikirim bot, agar balasan bot tidak ikut diproses (cegah loop).
const sentIds = new Set();
const MAX_SENT_IDS = 200;

function rememberSent(id) {
  if (!id) return;
  sentIds.add(id);
  if (sentIds.size > MAX_SENT_IDS) {
    sentIds.delete(sentIds.values().next().value); // buang yang paling lama
  }
}

function isSentByBot(id) {
  return id ? sentIds.has(id) : false;
}

/** Kirim pesan memakai socket aktif (dipakai handler & scheduler). */
async function sendMessage(jid, text) {
  if (!sock || !isConnected) throw new Error('WhatsApp belum terhubung');
  const sent = await sock.sendMessage(jid, { text });
  rememberSent(sent?.key?.id);
  return sent;
}

/** Reconnect tunggal (cegah reconnect ganda). */
function scheduleReconnect() {
  if (shuttingDown || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    start().catch((err) => {
      console.error('[index] gagal reconnect:', err?.message ?? err);
      scheduleReconnect();
    });
  }, RECONNECT_DELAY_MS);
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined; // pakai versi bawaan Baileys bila gagal ambil versi
  }

  sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: false, // deprecated; QR ditampilkan via qrcode-terminal
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\n📱 Scan QR di bawah dengan WhatsApp > Perangkat Tertaut:\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      isConnected = true;
      console.log('✅ Bot terhubung ke WhatsApp.');
      if (!schedulerStarted) {
        startScheduler(sendMessage, () => isConnected);
        schedulerStarted = true;
      }
    }

    if (connection === 'close') {
      isConnected = false;
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;

      if (statusCode === DisconnectReason.loggedOut) {
        console.log(
          '⚠️ Sesi logout. Silakan hapus folder "auth_info_baileys" lalu jalankan ulang ' +
            'bot (npm start) untuk scan QR baru.',
        );
        return; // jangan reconnect otomatis
      }

      console.log(
        `🔌 Koneksi terputus (kode ${statusCode ?? 'tidak diketahui'}). ` +
          `Menyambung ulang dalam ${RECONNECT_DELAY_MS / 1000} detik...`,
      );
      scheduleReconnect();
    }
  });

  attachMessageHandler(sock, { sendReply: sendMessage, isSentByBot });
}

/** Tutup semuanya dengan rapi. */
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${signal}] Mematikan bot...`);

  if (reconnectTimer) clearTimeout(reconnectTimer);
  stopScheduler();
  closeDatabase();

  try {
    sock?.end?.(undefined);
  } catch {
    /* abaikan */
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => console.error('[index] unhandledRejection:', err));
process.on('uncaughtException', (err) => console.error('[index] uncaughtException:', err));

console.log('🤖 Memulai Bot WhatsApp To-Do & Reminder...');
start().catch((err) => {
  console.error('[index] gagal memulai:', err?.message ?? err);
  scheduleReconnect();
});
