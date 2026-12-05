// test/file.test.js
// Tes fitur simpan & cari dokumen (penyimpanan lokal) memakai `node --test`.
// SEMUA tes memakai folder SEMENTARA (mkdtemp) — folder `files/` asli tidak disentuh.
// Pengunggah (downloadMedia) & pengirim (sendDocument) diinjeksi agar tes tanpa jaringan.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  handleIncomingDocument,
  extractIncomingFile,
  setFilesDir,
  processText,
} from '../src/handler.js';
import {
  db,
  deleteAllFiles,
  getFilesByUser,
  countFiles,
  insertFileRecord,
} from '../src/database.js';
import { FILES_DIR, FILE_MAX_BYTES, FILE_MAX_TOTAL_BYTES } from '../src/config.js';

/* ------------------------------------------------------------------ */
/* Helper                                                              */
/* ------------------------------------------------------------------ */

/** Folder sementara baru (per tes) agar tidak menyentuh `files/` asli. */
function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'coba-bot-files-'));
}

/** Pesan dokumen Baileys tiruan. */
function docMessage({ fileName = 'lp.pdf', mimetype = 'application/pdf', caption = '', fileLength } = {}) {
  const d = { fileName, mimetype, caption };
  if (typeof fileLength === 'number') d.fileLength = fileLength;
  return { key: { remoteJid: 'x@s.whatsapp.net' }, message: { documentMessage: d } };
}

/** Dokumen terbungkus `documentWithCaptionMessage` (format Baileys lain). */
function wrappedDocMessage(opts) {
  return {
    key: { remoteJid: 'x@s.whatsapp.net' },
    message: { documentWithCaptionMessage: { message: docMessage(opts).message } },
  };
}

/** Kumpulkan balasan bot ke dalam array. */
function collector() {
  const out = [];
  return { out, reply: async (t) => { out.push(String(t)); } };
}

const buf = (s) => Buffer.from(s, 'utf8');

/** Bersihkan folder sementara + kembalikan FILES_DIR + hapus baris DB user. */
function cleanup(dir, jid) {
  setFilesDir(FILES_DIR);
  deleteAllFiles(jid);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ------------------------------------------------------------------ */
/* §2 Menyimpan                                                        */
/* ------------------------------------------------------------------ */

test('simpan dokumen dengan caption "simpan <nama>" (nama disk = <id>.<ext>)', async () => {
  const dir = tmpDir();
  const jid = 'file-cap@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    const ok = await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp keperawatan' }),
      reply,
      downloadMedia: async () => buf('isi dokumen'),
    });
    assert.equal(ok, true);
    const rows = getFilesByUser(jid);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, 'lp keperawatan');
    // Nama di disk = <id>.<ext>, TIDAK memakai input user (aman path traversal).
    assert.match(rows[0].disk_name, /^\d+\.pdf$/);
    assert.ok(!rows[0].disk_name.includes('lp'), 'nama disk tidak memuat input user');
    assert.ok(fs.existsSync(path.join(dir, rows[0].disk_name)), 'file ada di disk');
    assert.ok(out.some((t) => /lp keperawatan/.test(t)));
  } finally {
    cleanup(dir, jid);
  }
});

test('caption "file <nama>" juga menyimpan + dukung documentWithCaptionMessage', async () => {
  const dir = tmpDir();
  const jid = 'file-cap2@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { reply } = collector();
    await handleIncomingDocument({
      userJid: jid,
      message: wrappedDocMessage({ fileName: 'askep.pdf', caption: 'file Askep Anak' }),
      reply,
      downloadMedia: async () => buf('x'),
    });
    const rows = getFilesByUser(jid);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, 'Askep Anak');
  } finally {
    cleanup(dir, jid);
  }
});

test('tanpa caption -> pakai nama file asli (tanpa ekstensi) & beri tahu namanya', async () => {
  const dir = tmpDir();
  const jid = 'file-nocap@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ fileName: 'Catatan Kuliah.docx', mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', caption: '' }),
      reply,
      downloadMedia: async () => buf('y'),
    });
    const rows = getFilesByUser(jid);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, 'Catatan Kuliah');
    assert.match(rows[0].disk_name, /^\d+\.docx$/);
    assert.ok(out.join('\n').includes('Catatan Kuliah'));
  } finally {
    cleanup(dir, jid);
  }
});

test('nama sama (tidak peka huruf besar) menimpa file lama di disk + DB', async () => {
  const dir = tmpDir();
  const jid = 'file-overwrite@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { reply } = collector();
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan LP Keperawatan' }),
      reply,
      downloadMedia: async () => buf('versi lama'),
    });
    const first = getFilesByUser(jid)[0];
    const firstPath = path.join(dir, first.disk_name);

    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp keperawatan' }),
      reply,
      downloadMedia: async () => buf('versi baru'),
    });

    const rows = getFilesByUser(jid);
    assert.equal(rows.length, 1, 'tetap satu baris (menimpa)');
    assert.notEqual(rows[0].disk_name, first.disk_name, 'disk baru dipakai');
    assert.ok(!fs.existsSync(firstPath), 'file lama dihapus dari disk');
    assert.equal(fs.readdirSync(dir).length, 1, 'hanya satu file tersisa di disk');
  } finally {
    cleanup(dir, jid);
  }
});

test('tolak gambar / video / audio / stiker dengan balasan manis', async () => {
  const dir = tmpDir();
  setFilesDir(dir);
  const jid = 'file-media@s.whatsapp.net';
  deleteAllFiles(jid);
  try {
    for (const kind of ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage']) {
      const { out, reply } = collector();
      const ok = await handleIncomingDocument({
        userJid: jid,
        message: { message: { [kind]: { mimetype: 'image/jpeg' } } },
        reply,
        downloadMedia: async () => buf('x'),
      });
      assert.equal(ok, true, `${kind} harus ditangani`);
      assert.ok(/dokumen/i.test(out.join(' ')), `${kind} -> balasan menyebut dokumen`);
    }
    assert.equal(countFiles(jid), 0, 'tidak ada yang tersimpan');
  } finally {
    cleanup(dir, jid);
  }
});

test('tolak ekstensi yang tidak diizinkan', async () => {
  const dir = tmpDir();
  const jid = 'file-ext@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ fileName: 'virus.exe', mimetype: 'application/octet-stream' }),
      reply,
      downloadMedia: async () => buf('x'),
    });
    assert.equal(countFiles(jid), 0);
    assert.ok(/belum|nggak|cuma|dukung/i.test(out.join(' ')), 'balasan lembut menolak ekstensi');
  } finally {
    cleanup(dir, jid);
  }
});

test('tolak file > 20 MB TANPA mengunduh (cek fileLength lebih dulu)', async () => {
  const dir = tmpDir();
  const jid = 'file-big@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    let downloaded = false;
    const ok = await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ fileLength: FILE_MAX_BYTES + 1 }),
      reply,
      downloadMedia: async () => { downloaded = true; return buf('x'); },
    });
    assert.equal(ok, true);
    assert.equal(downloaded, false, 'tidak boleh mengunduh');
    assert.equal(countFiles(jid), 0);
    assert.ok(/20\s*MB/i.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('tolak bila user sudah punya 100 file', async () => {
  const dir = tmpDir();
  const jid = 'file-maxcount@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const ins = db.prepare(
      `INSERT INTO files (user_jid, name, filename, disk_name, mimetype, size) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (let i = 0; i < 100; i += 1) ins.run(jid, `berkas ${i}`, `berkas${i}.pdf`, `d${i}.pdf`, 'application/pdf', 10);

    const { out, reply } = collector();
    let downloaded = false;
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan berkas baru', fileLength: 5 }),
      reply,
      downloadMedia: async () => { downloaded = true; return buf('x'); },
    });
    assert.equal(downloaded, false);
    assert.equal(countFiles(jid), 100, 'tidak bertambah');
    assert.ok(/100/.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('tolak bila total melebihi 1 GB', async () => {
  const dir = tmpDir();
  const jid = 'file-quota@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    db.prepare(
      `INSERT INTO files (user_jid, name, filename, disk_name, mimetype, size) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(jid, 'besar', 'besar.pdf', 'z.pdf', 'application/pdf', FILE_MAX_TOTAL_BYTES);

    const { out, reply } = collector();
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lagi', fileLength: 5 }),
      reply,
      downloadMedia: async () => buf('x'),
    });
    assert.equal(countFiles(jid), 1, 'tidak bertambah');
    assert.ok(/1\s*GB/i.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('gagal unduh -> balas lembut & TIDAK ada baris DB', async () => {
  const dir = tmpDir();
  const jid = 'file-dlfail@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    const ok = await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan gagal' }),
      reply,
      downloadMedia: async () => { throw new Error('jaringan putus'); },
    });
    assert.equal(ok, true, 'tidak crash');
    assert.equal(countFiles(jid), 0);
    assert.ok(/kirim ulang|belum berhasil/i.test(out.join(' ')));
    assert.equal(fs.readdirSync(dir).length, 0, 'tidak ada file tertulis');
  } finally {
    cleanup(dir, jid);
  }
});

test('gagal tulis ke folder -> balas lembut, tidak crash & TIDAK ada baris DB', async () => {
  const dir = tmpDir();
  const jid = 'file-wfail@s.whatsapp.net';
  deleteAllFiles(jid);
  try {
    // Arahkan folder penyimpanan ke PATH SEBUAH FILE -> penulisan pasti gagal.
    const blocker = path.join(dir, 'bukan-folder');
    fs.writeFileSync(blocker, 'x');
    setFilesDir(blocker);

    const { out, reply } = collector();
    const ok = await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan apa saja' }),
      reply,
      downloadMedia: async () => buf('isi'),
    });
    assert.equal(ok, true, 'tidak crash');
    assert.equal(countFiles(jid), 0, 'tidak ada baris DB tanpa file');
    assert.ok(/kirim ulang|belum berhasil/i.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('insertFileRecord: penulis disk gagal -> transaksi di-rollback (tanpa baris DB)', () => {
  const jid = 'file-rollback@s.whatsapp.net';
  deleteAllFiles(jid);
  assert.throws(() =>
    insertFileRecord({ userJid: jid, name: 'x', filename: 'x.pdf', size: 1 }, () => {
      throw new Error('disk penuh');
    }),
  );
  assert.equal(countFiles(jid), 0, 'tidak ada baris yatim');
  deleteAllFiles(jid);
});

/* ------------------------------------------------------------------ */
/* §3 Mengambil & mengelola                                            */
/* ------------------------------------------------------------------ */

test('file <kata kunci>: 1 cocok -> kirim dokumennya', async () => {
  const dir = tmpDir();
  const jid = 'file-1match@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp keperawatan' }),
      reply: async () => {},
      downloadMedia: async () => buf('isi lp'),
    });

    const sent = [];
    const { reply } = collector();
    await processText({
      userJid: jid,
      text: 'file lp keperawatan',
      reply,
      sendDocument: async (c) => { sent.push(c); },
    });
    assert.equal(sent.length, 1);
    assert.ok(Buffer.isBuffer(sent[0].document));
    assert.equal(sent[0].mimetype, 'application/pdf');
    assert.match(sent[0].fileName, /lp keperawatan\.pdf$/);
  } finally {
    cleanup(dir, jid);
  }
});

test('file <kata kunci>: banyak cocok -> daftar bernomor, lalu "file 2" mengirim yang ke-2', async () => {
  const dir = tmpDir();
  const jid = 'file-many@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    for (const n of ['lp keperawatan', 'lp anak']) {
      await handleIncomingDocument({
        userJid: jid,
        message: docMessage({ caption: `simpan ${n}` }),
        reply: async () => {},
        downloadMedia: async () => buf(`isi ${n}`),
      });
    }

    const first = collector();
    await processText({ userJid: jid, text: 'file lp', reply: first.reply, sendDocument: async () => {} });
    assert.ok(/file\s*\[nomor\]/i.test(first.out.join(' ')), 'menyuruh ketik *file [nomor]*');

    const sent = [];
    const second = collector();
    await processText({
      userJid: jid,
      text: 'file 2',
      reply: second.reply,
      sendDocument: async (c) => { sent.push(c); },
    });
    assert.equal(sent.length, 1);
    // Urut nama (A->Z): "lp anak" (1), "lp keperawatan" (2).
    assert.match(sent[0].fileName, /lp keperawatan\.pdf$/);
  } finally {
    cleanup(dir, jid);
  }
});

test('file <kata kunci>: tidak ada cocok -> manis + saran "daftar file"', async () => {
  const dir = tmpDir();
  const jid = 'file-0match@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    const { out, reply } = collector();
    await processText({ userJid: jid, text: 'file zzz tidak ada', reply, sendDocument: async () => {} });
    assert.ok(/daftar file/i.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('"daftar file" menampilkan seluruh file bernomor + ukuran', async () => {
  const dir = tmpDir();
  const jid = 'file-list@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    for (const n of ['askep', 'lp keperawatan']) {
      await handleIncomingDocument({
        userJid: jid,
        message: docMessage({ caption: `simpan ${n}` }),
        reply: async () => {},
        downloadMedia: async () => buf('a'.repeat(2048)),
      });
    }
    const { out, reply } = collector();
    await processText({ userJid: jid, text: 'daftar file', reply, sendDocument: async () => {} });
    const text = out.join('\n');
    assert.match(text, /1\./);
    assert.match(text, /2\./);
    assert.match(text, /KB/i, 'menampilkan ukuran');
  } finally {
    cleanup(dir, jid);
  }
});

test('hapus file: konfirmasi "ya" menghapus DB + disk', async () => {
  const dir = tmpDir();
  const jid = 'file-del-yes@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp hapus' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    const disk = path.join(dir, getFilesByUser(jid)[0].disk_name);

    const c1 = collector();
    await processText({ userJid: jid, text: 'hapus file 1', reply: c1.reply, sendDocument: async () => {} });
    assert.ok(/ya|batal/i.test(c1.out.join(' ')), 'minta konfirmasi');

    const c2 = collector();
    await processText({ userJid: jid, text: 'ya', reply: c2.reply, sendDocument: async () => {} });
    assert.equal(countFiles(jid), 0);
    assert.ok(!fs.existsSync(disk), 'file di disk terhapus');
  } finally {
    cleanup(dir, jid);
  }
});

test('hapus file: "batal" tidak menghapus apa pun', async () => {
  const dir = tmpDir();
  const jid = 'file-del-no@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp batal' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    await processText({ userJid: jid, text: 'hapus file 1', reply: async () => {}, sendDocument: async () => {} });
    await processText({ userJid: jid, text: 'batal', reply: async () => {}, sendDocument: async () => {} });
    assert.equal(countFiles(jid), 1, 'file tetap ada');
  } finally {
    cleanup(dir, jid);
  }
});

test('hapus file: konfirmasi kedaluwarsa setelah 2 menit', async (t) => {
  const dir = tmpDir();
  const jid = 'file-del-exp@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp kedaluwarsa' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    await processText({ userJid: jid, text: 'hapus file 1', reply: async () => {}, sendDocument: async () => {} });
    t.mock.timers.tick(2 * 60 * 1000 + 1000);
    await processText({ userJid: jid, text: 'ya', reply: async () => {}, sendDocument: async () => {} });
    assert.equal(countFiles(jid), 1, 'konfirmasi kedaluwarsa -> file tetap ada');
  } finally {
    t.mock.timers.reset();
    cleanup(dir, jid);
  }
});

test('hapus file <nama> dengan konfirmasi', async () => {
  const dir = tmpDir();
  const jid = 'file-del-name@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp nama' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    await processText({ userJid: jid, text: 'hapus file lp nama', reply: async () => {}, sendDocument: async () => {} });
    await processText({ userJid: jid, text: 'ya', reply: async () => {}, sendDocument: async () => {} });
    assert.equal(countFiles(jid), 0);
  } finally {
    cleanup(dir, jid);
  }
});

test('ganti nama file: "ganti file 1 jadi <nama baru>"', async () => {
  const dir = tmpDir();
  const jid = 'file-rename@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp lama' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    const { out, reply } = collector();
    await processText({
      userJid: jid,
      text: 'ganti file 1 jadi lp baru',
      reply,
      sendDocument: async () => {},
    });
    assert.equal(getFilesByUser(jid)[0].name, 'lp baru');
    assert.ok(/lp baru/.test(out.join(' ')));
  } finally {
    cleanup(dir, jid);
  }
});

test('file hilang di disk -> balas lembut & baris yatim dibersihkan', async () => {
  const dir = tmpDir();
  const jid = 'file-orphan@s.whatsapp.net';
  deleteAllFiles(jid);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jid,
      message: docMessage({ caption: 'simpan lp yatim' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });
    fs.rmSync(path.join(dir, getFilesByUser(jid)[0].disk_name));

    const { out, reply } = collector();
    await processText({ userJid: jid, text: 'file lp yatim', reply, sendDocument: async () => {} });
    assert.ok(/nggak ada|hilang|nggak ketemu/i.test(out.join(' ')));
    assert.equal(countFiles(jid), 0, 'baris yatim dibersihkan');
  } finally {
    cleanup(dir, jid);
  }
});

/* ------------------------------------------------------------------ */
/* Isolasi antar user & batas intent                                   */
/* ------------------------------------------------------------------ */

test('data file antar user TIDAK bocor', async () => {
  const dir = tmpDir();
  const jidA = 'file-iso-a@s.whatsapp.net';
  const jidB = 'file-iso-b@s.whatsapp.net';
  deleteAllFiles(jidA);
  deleteAllFiles(jidB);
  setFilesDir(dir);
  try {
    await handleIncomingDocument({
      userJid: jidA,
      message: docMessage({ caption: 'simpan lp punya a' }),
      reply: async () => {},
      downloadMedia: async () => buf('x'),
    });

    const c1 = collector();
    await processText({ userJid: jidB, text: 'daftar file', reply: c1.reply, sendDocument: async () => {} });
    assert.ok(/belum (ada|punya)/i.test(c1.out.join(' ')), 'user B tidak melihat file user A');

    const sent = [];
    const c2 = collector();
    await processText({
      userJid: jidB,
      text: 'file lp punya a',
      reply: c2.reply,
      sendDocument: async (c) => { sent.push(c); },
    });
    assert.equal(sent.length, 0, 'user B tidak bisa mengunduh file user A');
    assert.ok(/daftar file/i.test(c2.out.join(' ')));
  } finally {
    cleanup(dir, jidA);
    cleanup(dir, jidB);
  }
});

test('extractIncomingFile: pesan teks biasa -> null', () => {
  assert.equal(extractIncomingFile({ message: { conversation: 'halo' } }), null);
  assert.equal(extractIncomingFile({}), null);
});
