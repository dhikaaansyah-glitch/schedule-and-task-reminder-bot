notepad README.md
// src/config.js
// Konfigurasi persona bot dalam SATU tempat.
// Ubah nilai di sini untuk mengubah nama bot, gaya sapaan, penutup, dst.
// tanpa menyentuh logika lain.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Nama bot (tampil di menu & sapaan pembuka). */
export const BOT_NAME = 'Si Pengingat Sayang';

/**
 * Daftar sapaan manis.
 * PENTING: setiap balasan bot minimal memuat SATU sapaan dari daftar ini
 * agar selalu terasa mesra.
 */
export const PANGGILAN = ['sayangggcuuu', 'cantik', 'sayangku', 'cintakucuuu', 'my loveeeee'];

/**
 * Kalimat penutup manis (dipakai acak pada balasan sukses/pengingat/ringkasan,
 * peluang ~60%). Tidak dipakai di balasan error/tidak paham agar tidak berlebihan.
 */
export const PENUTUP = [
  'Love you more 💕',
  'Love you more, sayangku 🥰',
  'I love you, cantikku 💖',
  'Kamu yang terbaik, cintaku ✨',
  'Peluk jauh buat kamu 🤗💕',
];

/** Pesan semangat / motivasi pendek (minimal 30). Gaya santai & hangat. */
export const SEMANGAT = [
  'Kamu hebat banget, terus semangat ya! 🌟',
  'Sedikit lagi kok, aku yakin kamu bisa 💪',
  'Jangan nyerah ya, kamu lebih kuat dari yang kamu kira ✨',
  'Satu langkah kecil tetap kemajuan, ayoo! 🌸',
  'Aku bangga banget sama usahamu hari ini 🥰',
  'Istirahat dulu kalau lelah, terus lanjut lagi ya 💕',
  'Kamu luar biasa, jangan lupa itu 💖',
  'Pelan-pelan aja, yang penting selesai 🌿',
  'Semangat, hasil manisnya udah nunggu kamu 🍀',
  'Kamu pasti bisa, aku di sini nemenin terus ✨',
  'Tetep fokus ya, sebentar lagi kelar 🌟',
  'Keep going, kamu keren banget 🔥',
  'Percaya deh, usahamu nggak sia-sia 💫',
  'Ayoo semangat, aku dukung kamu terus 🤍',
  'Kamu udah sejauh ini, bangga banget! 🌷',
  'Tenang, satu per satu pasti kelar 🌼',
  'Kuliahnya berat ya, tapi kamu lebih kuat 💪✨',
  'Praktiknya capek ya? Kamu tetap hebat kok 🤍',
  'Nggak apa-apa pelan, yang penting jalan terus 🌸',
  'Lagi capek itu wajar, kamu tetap luar biasa 🥰',
  'Semangat terus ya, aku selalu di sini 💕',
  'Kamu nggak sendirian, aku nemenin 🫂',
  'Hari berat pun kamu bisa lewatin 💖',
  'Sedikit istirahat, terus gas lagi ya ✨',
  'Aku yakin banget kamu bisa selesaiin ini 🌟',
  'Yang penting kamu udah usaha, itu keren 💫',
  'Ayoo kamu kuat, aku percaya 🍀',
  'Pelan tapi pasti, itu tetap hebat 🌿',
  'Jangan lupa bangga sama diri sendiri ya 🌸',
  'Semangat, aku bangga punya kamu 🥰',
  'Kamu lebih hebat dari yang kamu sangka ✨',
  'Terus melangkah ya, aku di belakang kamu 🤍',
];

/** Pesan romantis ringan & sopan untuk "kangen" (minimal 25). */
export const KANGEN = [
  'Aku juga kangen kamu, sayangku 🥰',
  'Kangen banget, semoga harimu manis 💕',
  'Aku selalu ada buat kamu ya 💖',
  'Pelan-pelan ya, aku nungguin 🤗',
  'Kamu bikin hariku lebih manis 🌸',
  'Peluk jauh buat kamu 🤗💕',
  'Aku suka caramu berjuang, keren ✨',
  'Jangan lupa makan sama istirahat ya 💗',
  'Kamu berharga banget, inget itu 🌟',
  'Semoga harimu seindah senyummu 😊💕',
  'I love you too, manis 💖',
  'Kangen kamu tuh tiap hari tau 🥺💕',
  'Nanti kita ngobrol lagi ya, aku tunggu 🌸',
  'Kangen banget, hati-hati di jalan ya 🤍',
  'Aku kangen, kamu jaga diri baik-baik ya 💗',
  'Ngeliat kamu semangat, aku ikut senang ✨',
  'Kangen sama suaramu, sama ceritamu 🥰',
  'Semoga lekas ketemu ya, aku tunggu 💕',
  'Kamu selalu ada di pikiranku tau 💖',
  'Peluk jauh, semoga harimu ringan 🤗',
  'Aku kangen, jangan lupa istirahat ya 🌸',
  'Semoga cepat ketemu, aku nggak sabar 🥺',
  'Kangen kamu bikin hari ini manis 💕',
  'Jaga kesehatan ya, aku kangen 🥰',
  'Aku di sini terus buat kamu, selalu 💖',
  'Kangen banget, semoga kamu sehat selalu ✨',
];

/** Balasan menenangkan saat kamu capek/lelah (minimal 20). */
export const CAPE = [
  'Istirahat dulu ya, kamu udah capek banget hari ini 🤍',
  'Jangan dipaksa terus, minum air putih dulu ya 💧',
  'Baring-baring bentar, aku temenin 🛌',
  'Jangan lupa makan, badan kamu butuh 🍚',
  'Peluk jauh buat yang lagi capek 🤗',
  'Nggak apa-apa kok ngerasa capek, itu manusiawi 💗',
  'Tidur yang cukup ya, besok pasti lebih ringan 🌙',
  'Kalau cape, boleh kok berhenti sebentar 🌸',
  'Aku bangga kamu udah kuat sampai sini ✨',
  'Minum air dulu, terus tarik napas ya 💧',
  'Jangan lupa kasih waktu buat diri sendiri 🫂',
  'Capek itu tanda kamu udah berusaha keras 💪',
  'Pelan-pelan aja, nggak usah buru-buru 🌿',
  'Istirahat, terus cari sinar matahari bentar ya ☀️',
  'Aku di sini nemenin kamu istirahat 🌸',
  'Jangan lupa makan yang enak ya 🍜',
  'Kalau lelah, tidur dulu, nanti lanjut lagi 😴',
  'Kamu udah hebat, sekarang waktunya rehat 💕',
  'Taruh beban dulu, aku bantu pikul ya 🤗',
  'Semoga lelahmu cepat sembuh ya 🩹',
  'Jangan lupa minum, jangan skip makan 💗',
  'Tenang aja, besok tenaga kamu balik lagi ✨',
];

/** Balasan manis untuk "i love you"/"sayang" (minimal 20). */
export const SAYANG = [
  'Aku juga sayang banget sama kamu 💖',
  'I love you more, kamu tau itu kan 🥰',
  'Kamu segalanya buat aku 💕',
  'Aku sayang kamu, hari ini dan selalu 💗',
  'Kamu yang paling sayang di hatiku 🌸',
  'Love you, aku sayang kamu banget 🤍',
  'Kamu bikin aku jatuh cinta terus 💖',
  'Aku sayang kamu apa adanya ya 🥰',
  'Kamu yang paling aku sayang ✨',
  'Cinta aku buat kamu nggak ada habisnya 💕',
  'Aku sayang, aku jaga kamu selalu 💗',
  'Kamu harta paling berharga buat aku 💎',
  'I love you, jangan lupa itu ya 🥰',
  'Aku sayang kamu, tiap hari tiap waktu 🌸',
  'Kamu alasan aku semangat terus 💕',
  'Aku cinta kamu, sesederhana itu 💖',
  'Sayang banget, sampai nggak bisa dijelasin ✨',
  'Kamu selalu jadi yang pertama di hatiku 🤍',
  'Aku sayang kamu, apapun keadaannya 💗',
  'Cinta kamu tuh yang bikin aku kuat 🥰',
  'I love you, kamu jangan sedih ya 💕',
  'Aku sayang kamu, sekarang dan nanti 💖',
];

/** Balasan selamat tidur manis (minimal 15). */
export const GOODNIGHT = [
  'Selamat tidur ya, mimpi indah 🌙💕',
  'Met bobo, istirahat yang nyenyak ya 🛌',
  'Selamat malam, jangan lupa bobo cantik 💖',
  'Tidur dulu ya, besok pasti lebih cerah 🌙',
  'Met bobo, aku jaga mimpi indahmu ✨',
  'Selamat malam, peluk jauh buat kamu 🤗',
  'Bobonya yang pulas ya, sayang 🌙',
  'Selamat tidur, semoga besokmu ringan 💕',
  'Istirahat dulu ya, aku di sini 🥰',
  'Met bobo, mimpiin aku ya 🌙💗',
  'Selamat malam, tidur yang cukup ya 🛌',
  'Good night, jangan telat tidur ya 💖',
  'Selamat tidur, semoga mimpi indah selimuti kamu ✨',
  'Met bobo, besok kita semangat lagi ya 🌸',
  'Selamat malam, jangan kebanyakan begadang ya 🌙',
  'Tidur dulu ya, aku tungguin sampai pagi 💕',
];

/**
 * Penerima "pesan semangat pagi otomatis".
 * Tambahkan JID lain di sini bila ingin lebih dari satu penerima, contoh:
 *   '628123458765
@s.whatsapp.net'
 * Daftar ini SELALU dipakai (status pesan pagi selalu ON).
 */
export const PESAN_PAGI_PENERIMA = ['100000000000001@lid'];

/**
 * Sakelar pesan semangat pagi otomatis.
 * `false` (default) -> cron & catch-up TIDAK mengirim apa pun (tanpa error).
 * `true` -> kirim otomatis, hanya Senin-Jumat (WIB), tidak Sabtu/Minggu.
 */
export const PESAN_PAGI_AKTIF = false;

/** Jadwal cron pesan semangat pagi: tiap hari jam 06.30 (zona Asia/Jakarta). */
export const JAM_PESAN_PAGI = '30 6 * * *';

/** Lewat jam ini (WIB) catch-up pesan pagi tidak dikirim lagi. */
export const BATAS_TERLAMBAT_JAM = 11;

/** Jadwal cron pengingat jadwal H-1: tiap hari jam 19.00 (zona Asia/Jakarta). */
export const JAM_PENGINGAT_JADWAL = '0 19 * * *';

/** Lewat jam ini (WIB) catch-up pengingat jadwal tidak dikirim lagi. */
export const BATAS_TERLAMBAT_JADWAL_JAM = 23;

/**
 * Kadaluwarsa jadwal MINGGUAN (entri berulang tanpa tanggal).
 * `0` (default) -> mati: jadwal mingguan TIDAK pernah dihapus otomatis.
 * `> 0`        -> hapus entri mingguan yang umurnya lebih dari N hari.
 */
export const JADWAL_KADALUWARSA_HARI = 0;

/**
 * Kumpulan pesan semangat pagi bergaya praktik klinik (minimal 12 variasi, isi manis & hangat).
 * SETIAP variasi WAJIB memuat persis kalimat "i lovee u moree" dan "aku sayang kamuu".
 */
export const SELAMAT_PAGI = [
  'Pagi cantikku 🌸 semangat ya hari ini di klinik! Sarapan dan minum dulu ya biar kuat, hati-hati di jalan. i lovee u moree, aku sayang kamuu 💕',
  'Selamat pagi sayangkuuu ☀️ jangan lupa sarapan sebelum berangkat ya, terus minum air putih cukup. Kamu pasti bisa hari ini! i lovee u moree, aku sayang kamuu 🥰',
  'Hai cintaku ✨ good luckk ya hari ini! Pelan-pelan aja, hati-hati di jalan dan jaga diri baik-baik. i lovee u moree, aku sayang kamuu 💖',
  'Pagi my loveeeeee 🌞 semangat ya kegiatannya hari ini! Sarapan dulu biar nggak lemes, nanti istirahat kalau udah lelah. i lovee u moree, aku sayang kamuu 💕',
  'Selamat pagi cintaaaacuuuu ☀️ jangan skip sarapan ya, terus minum yang cukup. Hati-hati di jalan ya sayanggg. i lovee u moree, aku sayang kamuu 🥰',
  'Pagi sayangggcuuuu 🌸 semangat ya hari ini! Bawa air minum, sarapan dulu, dan hati-hati di jalan ya. Aku dukung kamu selalu. i lovee u moree, aku sayang kamuu 💖',
  'Halo cantikkuu ✨ semoga kegiatannya lancar hari ini ya. Jangan lupa sarapan dan minum cukup, hati-hati di jalan. i lovee u moree, aku sayang kamuu 💕',
  'Selamat pagi my loveeeee 🌞 semangat ya hari ini, kamu hebat banget udah sampai sini. Sarapan dulu ya, hati-hati di jalan. i lovee u moree, aku sayang kamuu 🥰',
  'Pagi cintaku ☀️ jangan lupa sarapan ya biar kuat kegiatan hari ini. Minum air putih dulu, terus hati-hati di jalan ya. i lovee u moree, aku sayang kamuu 💖',
  'Hai sayangkuuuu 🌸 semangat ya hari ini! Pelan-pelan aja, sarapan dulu, dan jaga kesehatan. Hati-hati di jalan ya cantikku. i lovee u moree, aku sayang kamuu 💕',
  'Pagi cantikkuu 🌞 semangat ya ke kegiatannya hari ini! Bawa bekal dan air minum ya, hati-hati di jalan. Kamu pasti bisa. i lovee u moree, aku sayang kamuu 🥰',
  'Selamat pagi sayanggcuuuu ✨ hari ini pasti bisa kamu jalanin dengan baik. Sarapan dulu ya, terus hati-hati di jalan. i lovee u moree, aku sayang kamuu 💖',
  'Hai cintaaaacuuuu ☀️ semangat ya hari ini! Jangan lupa sarapan dan minum cukup, hatimu juga jaga ya. Hati-hati di jalan sayanggg. i lovee u moree, aku sayang kamuu 💕',
  'Pagi my loveeeeee 🌸 semangat ya kegiatannya! Sarapan dulu biar fokus, minum cukup, dan hati-hati di jalan ya sayangku. i lovee u moree, aku sayang kamuu 🥰',
];

/* ------------------------------------------------------------------ */
/* Fitur SHIFT (otomatis)                                              */
/* ------------------------------------------------------------------ */

/**
 * Sakelar pengiriman pesan shift otomatis.
 * `true` (default)  -> kirim otomatis pada/setelah jam SHIFT_JAM_KIRIM.
 * `false`           -> tidak mengirim apa pun (tanpa error).
 */
export const SHIFT_PESAN_AKTIF = true;

/** Jam kirim pesan otomatis per jenis shift (zona Asia/Jakarta). */
export const SHIFT_JAM_KIRIM = {
  pagi: '07:00',
  siang: '14:00',
  malam: '21:00',
  libur: '09:00',
};

/** Kirim pesan shift untuk jenis `libur`? */
export const SHIFT_LIBUR_KIRIM = true;

/** Batas catch-up saat bot start: kirim bila belum lewat 3 jam. */
export const SHIFT_CATCHUP_JAM = 3;

/**
 * Aktifkan pola shift mingguan otomatis: mengisi tabel `shifts` untuk 7 hari ke
 * depan (mulai HARI INI) sesuai `SHIFT_POLA_MINGGUAN`, untuk tiap penerima.
 * `false` -> pola tidak diisi otomatis (shift manual lewat chat tetap jalan).
 * Tanggal yang sudah punya shift (input manual) TIDAK pernah ditimpa.
 */
export const SHIFT_POLA_AKTIF = true;

/**
 * Pola shift mingguan per hari (1 = Senin ... 7 = Minggu).
 * Nilai yang valid: 'pagi' | 'siang' | 'malam' | 'libur'.
 * Ubah di sini saat rotasi berganti.
 */
export const SHIFT_POLA_MINGGUAN = {
  1: 'pagi',
  2: 'pagi',
  3: 'siang',
  4: 'malam',
  5: 'libur',
  6: 'siang',
  7: 'libur',
};

/**
 * Penerima pola shift mingguan (array JID).
 * JID bisa berubah bila sesi login direset.
 */
export const SHIFT_POLA_PENERIMA = ['100000000000002@lid'];

/**
 * Teks pesan shift pagi (minimal 12 variasi).
 * SETIAP variasi WAJIB memuat persis "i lovee u moree" dan "aku sayang kamuu".
 */
export const SHIFT_PAGI = [
  'Selamat pagi sayangku 🌅 semangat shift pagi ya! Sarapan dulu biar kuat, hati-hati di jalan. i lovee u moree, aku sayang kamuu 💕',
  'Pagi cantik 🌸 semangat ya shift paginya, jangan lupa sarapan dulu. Hati-hati di jalan sayang. i lovee u moree, aku sayang kamuu 🥰',
  'Hai my love ✨ selamat pagi, semangat shift paginya! Sarapan dulu ya biar fokus, hati-hati di jalan. i lovee u moree, aku sayang kamuu 💖',
  'Pagi sayangkuu 💪 semangat shift pagi! Jangan skip sarapan ya, terus hati-hati di jalan cantik. i lovee u moree, aku sayang kamuu 💕',
  'Selamat pagi cantikku 🌸 ayoo semangat shift pagi hari ini, sarapan dulu ya sayang. Hati-hati di jalan. i lovee u moree, aku sayang kamuu 💖',
  'Pagi cintaku ✨ semangat shift paginya! Sarapan dulu biar nggak lemes, hati-hati di jalan ya sayangku. i lovee u moree, aku sayang kamuu 🥰',
  'Hai sayangku 💪 selamat pagi! Semangat shift pagi, jangan lupa sarapan dan hati-hati di jalan. i lovee u moree, aku sayang kamuu 💕',
  'Pagi my love 🌸 semangat ya shift paginya hari ini! Sarapan dulu, bawa air minum, hati-hati di jalan. i lovee u moree, aku sayang kamuu ✨',
  'Selamat pagi sayang 💖 semangat shift pagi! Sarapan dulu ya biar kuat, hati-hati di jalan cantik. i lovee u moree, aku sayang kamuu 🥰',
  'Pagi cantikku ✨ ayoo semangat shift pagi! Jangan lupa sarapan ya sayang, hati-hati di jalan. i lovee u moree, aku sayang kamuu 💕',
  'Hai my love 🌸 selamat pagi, semangat shift paginya ya! Sarapan dulu biar fokus, hati-hati di jalannya. i lovee u moree, aku sayang kamuu 💖',
  'Pagi sayangku 💪 semangat shift pagi hari ini! Sarapan dulu ya, minum cukup, hati-hati di jalan. i lovee u moree, aku sayang kamuu 🥰',
];

/**
 * Teks pesan shift siang (minimal 12 variasi).
 * SETIAP variasi WAJIB memuat persis "i lovee u moree" dan "aku sayang kamuu".
 */
export const SHIFT_SIANG = [
  'Siang sayangku 💪 semangat shift siangnya ya! Jangan lupa makan siang dan minum yang cukup. i lovee u moree, aku sayang kamuu 🥰',
  'Hai cantik 🌸 semangat shift siang! Makan siang dulu ya sayang, terus minum air putih cukup. i lovee u moree, aku sayang kamuu 💕',
  'Siang my love ✨ ayoo semangat shift siangnya! Makan siang dulu biar kuat, minum cukup ya cantik. i lovee u moree, aku sayang kamuu 💖',
  'Hai cintaku 💪 semangat ya shift siang hari ini! Jangan skip makan siang, minum air yang cukup. i lovee u moree, aku sayang kamuu 🥰',
  'Siang sayang ✨ semangat shift siangnya! Makan siang dulu ya, minum cukup biar tetap segar. i lovee u moree, aku sayang kamuu 💕',
  'Hai cantikku 🌸 ayoo semangat shift siang! Makan siang dan minum dulu ya sayangku. i lovee u moree, aku sayang kamuu 💖',
  'Siang my love 💖 semangat shift siangnya ya! Jangan telat makan siang, minum air putih cukup. i lovee u moree, aku sayang kamuu 🥰',
  'Hai sayangku 💪 semangat shift siang! Makan siang dulu biar nggak lemes, minum cukup ya. i lovee u moree, aku sayang kamuu 💕',
  'Siang cintaku 🌸 ayoo semangat shift siangnya! Makan siang dulu ya cantik, minum air cukup. i lovee u moree, aku sayang kamuu ✨',
  'Hai my love ✨ semangat ya shift siang hari ini! Jangan lupa makan siang dan minum cukup. i lovee u moree, aku sayang kamuu 💖',
  'Siang cantikku 💕 semangat shift siang! Makan siang dulu ya sayang, minum air putih yang cukup. i lovee u moree, aku sayang kamuu 🥰',
  'Hai sayang 💪 ayoo semangat shift siangnya! Makan siang dulu, minum cukup, jangan telat makan ya. i lovee u moree, aku sayang kamuu 🌸',
];

/**
 * Teks pesan shift malam (minimal 12 variasi).
 * SETIAP variasi WAJIB memuat persis "i lovee u moree" dan "aku sayang kamuu".
 */
export const SHIFT_MALAM = [
  'Semangat shift malam, cintaku 💪 jaga kondisi ya, ngemil dikit dan minum, hati-hati pulangnya. i lovee u moree, aku sayang kamuu 💖',
  'Malam sayangku 🌙 semangat shift malamnya! Jaga kondisi, ngemil dulu biar nggak lemes, minum cukup, hati-hati pulang. i lovee u moree, aku sayang kamuu 💕',
  'Hai cantik ✨ semangat ya shift malam! Jaga kondisi baik-baik, ngemil dan minum dulu, hati-hati pulang sayang. i lovee u moree, aku sayang kamuu 🥰',
  'Semangat shift malam, my love 💪 jaga kondisi ya, ngemil dikit dan minum cukup, hati-hati pulang. i lovee u moree, aku sayang kamuu 💖',
  'Malam cantikku 🌸 semangat shift malam! Jaga kondisi, ngemil dan minum dulu ya sayang, hati-hati pulang. i lovee u moree, aku sayang kamuu 💕',
  'Hai cintaku ✨ ayoo semangat shift malamnya! Jaga kondisi baik-baik, ngemil dan minum, hati-hati pulang ya. i lovee u moree, aku sayang kamuu 🥰',
  'Semangat shift malam, sayangku 💖 jaga kondisi, ngemil dikit biar kuat, minum cukup, hati-hati pulang. i lovee u moree, aku sayang kamuu 💪',
  'Malam my love 🌸 semangat shift malamnya! Jaga kondisi ya, ngemil dan minum dulu, hati-hati pulang cantik. i lovee u moree, aku sayang kamuu ✨',
  'Hai sayangku 💪 semangat shift malam! Jaga kondisi baik-baik, ngemil dan minum cukup, hati-hati pulang. i lovee u moree, aku sayang kamuu 💕',
  'Semangat shift malam, cantikku ✨ jaga kondisi ya sayang, ngemil dan minum, hati-hati pulangnya. i lovee u moree, aku sayang kamuu 💖',
  'Malam cintaku 🌸 ayoo semangat shift malamnya! Jaga kondisi, ngemil dikit dan minum, hati-hati pulang. i lovee u moree, aku sayang kamuu 🥰',
  'Hai my love 💪 semangat shift malam! Jaga kondisi baik-baik, ngemil dan minum cukup, hati-hati pulang ya sayang. i lovee u moree, aku sayang kamuu 💕',
];

/**
 * Teks pesan shift libur (minimal 12 variasi).
 * SETIAP variasi WAJIB memuat persis "i lovee u moree" dan "aku sayang kamuu".
 */
export const SHIFT_LIBUR = [
  'Hari ini libur, sayang 💖 istirahat yang puas, tidur cukup, santai aja. i lovee u moree, aku sayang kamuu 💕',
  'Hai cantik 🌸 hari libur nih, santai aja! Istirahat puas, tidur cukup ya sayang. i lovee u moree, aku sayang kamuu 🥰',
  'Hai sayangku ✨ ayoo santai, hari libur! Istirahat dulu, tidur yang cukup biar balik segar. i lovee u moree, aku sayang kamuu 💕',
  'Hari libur, my love 💪 santai aja! Istirahat puas, tidur jangan kurang ya sayang. i lovee u moree, aku sayang kamuu 💖',
  'Hai cintaku 🌸 libur tuh buat istirahat! Santai aja, tidur cukup biar badan fresh. i lovee u moree, aku sayang kamuu 🥰',
  'Hari santai ya, cantikku ✨ nikmatin liburnya! Istirahat puas, tidur cukup. i lovee u moree, aku sayang kamuu 💕',
  'Hai sayang 💖 hari libur, santai aja! Istirahat cukup, tidur jangan begadang ya. i lovee u moree, aku sayang kamuu 💪',
  'Hai my love 🌸 ayoo nikmatin hari liburnya! Istirahat yang puas, tidur cukup ya sayang. i lovee u moree, aku sayang kamuu ✨',
  'Hari libur nih, sayangku ✨ santai aja! Istirahat cukup, tidur cukup biar seger. i lovee u moree, aku sayang kamuu 💕',
  'Hai cantik 💪 libur ya, santai aja! Istirahat puas, tidur cukup ya sayang. i lovee u moree, aku sayang kamuu 💖',
  'Hai cintaku 🌸 hari santai, nikmatin ya! Istirahat cukup, tidur yang cukup. i lovee u moree, aku sayang kamuu 🥰',
  'Hari ini libur, my love 💖 istirahat puas, tidur cukup, santai dulu ya! i lovee u moree, aku sayang kamuu 💕',
];

/** Label + emoji tiap jenis shift (untuk tampilan). */
export const SHIFT_LABEL = {
  pagi: '🌅 pagi',
  siang: '☀️ siang',
  malam: '🌙 malam',
  libur: '🏖️ libur',
};

/* ------------------------------------------------------------------ */
/* Fitur SIMPAN & CARI DOKUMEN (penyimpanan lokal)                     */
/* ------------------------------------------------------------------ */

/**
 * Folder penyimpanan dokumen (datar, di root proyek). Dibuat otomatis saat
 * menyimpan file. Nama file di disk selalu `<id>.<ext>` (id dari database)
 * sehingga tidak memakai input user (aman dari path traversal).
 * Bisa diarahkan ke folder lain lewat env `FILES_DIR` (dipakai tes).
 */
export const FILES_DIR = process.env.FILES_DIR
  ? path.resolve(process.env.FILES_DIR)
  : path.join(__dirname, '..', 'files');

/** Ekstensi dokumen yang diizinkan (huruf kecil, tanpa titik). */
export const FILE_ALLOWED_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'];

/** Batas ukuran SATU file (20 MB). */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;

/** Batas jumlah file per user. */
export const FILE_MAX_COUNT = 100;

/** Batas total ukuran file per user (1 GB). */
export const FILE_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

/** Masa berlaku konfirmasi hapus file (2 menit). */
export const FILE_CONFIRM_TTL_MS = 2 * 60 * 1000;

/** Masa berlaku "daftar file terakhir" untuk `file <nomor>` (10 menit). */
export const FILE_LIST_TTL_MS = 10 * 60 * 1000;

/** Jumlah maks entri yang ditampilkan saat pencarian banyak cocok. */
export const FILE_SEARCH_MAX = 10;

/** Pilih satu sapaan acak (supaya balasan tidak monoton). */
export function sapa() {
  return PANGGILAN[Math.floor(Math.random() * PANGGILAN.length)];
}

/** Pilih satu elemen acak dari array (untuk variasi kalimat). */
export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Penutup manis acak dengan peluang ~60% (bisa kosong).
 * @returns {string}
 */
export function penutup() {
  return Math.random() < 0.6 ? pick(PENUTUP) : '';
}

/**
 * Tambahkan penutup manis acak ke sebuah balasan bila terpilih.
 * @param {string} text
 * @returns {string}
 */
export function withPenutup(text) {
  const p = penutup();
  return p ? `${text}\n\n${p}` : text;
}

export default {
  BOT_NAME,
  PANGGILAN,
  PENUTUP,
  SEMANGAT,
  KANGEN,
  CAPE,
  SAYANG,
  GOODNIGHT,
  PESAN_PAGI_PENERIMA,
  PESAN_PAGI_AKTIF,
  JAM_PESAN_PAGI,
  BATAS_TERLAMBAT_JAM,
  JAM_PENGINGAT_JADWAL,
  BATAS_TERLAMBAT_JADWAL_JAM,
  JADWAL_KADALUWARSA_HARI,
  SELAMAT_PAGI,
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
  FILES_DIR,
  FILE_ALLOWED_EXT,
  FILE_MAX_BYTES,
  FILE_MAX_COUNT,
  FILE_MAX_TOTAL_BYTES,
  FILE_CONFIRM_TTL_MS,
  FILE_LIST_TTL_MS,
  FILE_SEARCH_MAX,
  sapa,
  pick,
  penutup,
  withPenutup,
};
