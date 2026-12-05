# Bot WhatsApp To-Do & Reminder

Bot WhatsApp berbasis Node.js untuk mencatat **to-do list** dan mengirim **reminder otomatis**.
Cara pakai: salin src/config.example.js menjadi src/config.js, lalu isi JID penerima dan pengaturan lain sesuai kebutuhan.
Bot memahami bahasa Indonesia sehari-hari (tanpa perintah kaku seperti `/tambah`).

Contoh: cukup kirim _"ingatkan beli susu besok jam 8 pagi"_ — bot akan mencatat tugas dan
mengingatkanmu tepat waktu (zona **Asia/Jakarta / WIB**).

---

## 1. Fitur

- **Persona super manis**: nama bot, daftar sapaan, kalimat penutup, dan semua daftar pesan
  manis (`SEMANGAT`, `KANGEN`, `CAPE`, `SAYANG`, `GOODNIGHT`) diatur di satu tempat
  ([config.js](src/config.js)). **Semua** balasan (tugas, jadwal, konfirmasi, error, pengingat,
  tidak paham, menu) memakai gaya santai & hangat — selalu ada satu panggilan acak
  (`sayangggcuuu`, `cantik`, `sayangku`, `cintakucuuu`, `my loveeeee`) plus emoji manis
  secukupnya; **tanpa** bahasa baku (`Anda`, `mohon`, `silakan`, `berhasil dicatat`).
- **Menu super ringkas**: `menu`/`bantuan`/`help` = satu pesan pendek (maks 10 baris). Menu
  lengkap dipisah: `menu tugas`, `menu jadwal`, dan `menu file`.
- **Simpan & cari dokumen lokal**: kirim dokumen (pdf, doc, docx, xls, xlsx, ppt, pptx, txt,
  csv) dengan caption `simpan <nama>` / `file <nama>` (atau tanpa caption = pakai nama file
  asli). Cari/kirim ulang (`file <kata kunci>` 1 cocok langsung dikirim; banyak cocok → daftar
  bernomor lalu `file 2`), lihat semua (`daftar file`), ganti nama (`ganti file 2 jadi <nama>`),
  dan hapus (`hapus file 2`, dengan konfirmasi `ya`/`batal`). File disimpan di folder datar
  `files/` dengan nama `<id>.<ext>` (tidak memakai input user). Batas: 20 MB/file, 100 file/user,
  total 1 GB. Hanya dokumen — gambar/video/audio/stiker ditolak manis.
- Tambah tugas dengan bahasa alami (mis. _"pr matematika jumat jam 3 sore"_).
- **Tambah tanpa kata pemicu**: cukup tulis tanggal/waktunya, mis. _"ipa besok jam 6 sore"_
  atau _"keperawatan 1 dl 12 november jam 9 sore"_.
- **Tambah banyak tugas sekaligus** dalam satu pesan (satu tugas per baris, maksimal 20 baris).
- **Revisi tanggal/jam atau judul** tugas yang sudah ada (mis. _"revisi 2 besok jam 8 pagi"_,
  _"geser 2 ke lusa"_, _"pindah 2 jam 10 malam"_, atau _"revisi 2 judul jadi Matematika Bab 3"_).
- **Pengingat bertahap**: notifikasi **H-1 hari**, **1 jam sebelum**, dan **saat tenggat tiba**,
  masing-masing disertai pesan semangat acak.
- **Tunda pengingat (snooze)**: `tunda 30 menit`, `tunda 1 jam`, `tunda besok`, `tunda 2 hari`,
  atau `ingatkan lagi 15 menit` (opsional sebut nomor: `tunda 2 30 menit`).
- **Tugas berulang**: `tiap hari`, `tiap [nama hari]`/`tiap minggu`, `tiap tanggal N` (bulanan).
  Kejadian berikutnya dibuat otomatis saat tugas selesai atau pengingat utamanya terkirim.
- **Ringkasan pagi** (jam 07.00 WIB): agenda hari ini + jumlah tugas mendatang + pesan semangat.
  Statusnya **selalu ON** — tidak ada lagi perintah on/off. Pesan penyemangat pagi
  (jam 06.30 WIB) juga selalu ON selama `PESAN_PAGI_AKTIF` di `config.js` bernilai `true`
  (jika `false`, pesan pagi memang tidak dikirim — itu pengaturan kode, bukan sakelar chat).
- **Jadwal mingguan (format bebas)**: catat jadwal kuliah/kegiatan per hari lewat pesan bebas —
  header hari fleksibel (boleh bertanggal, mis. `Rabu, 7 Oktober 2026`), jam di mana pun dalam
  baris, atau format satu baris. Baris tak beraturan **tidak pernah ditolak** (tanpa jam pun
  tercatat). Tampilkan seminggu penuh atau per hari (`jadwal`, `jadwal besok`, `jadwal senin`),
  ganti seluruhnya (`jadwal baru`), tambah (`jadwal` + isi), hapus per nomor/hari, dan reset.
- **Jadwal anti-duplikat**: entri kembar (hari/tanggal + jam + judul yang sama, judul
  dinormalkan) otomatis dilewati. Bot membalas berapa entri baru ditambahkan dan berapa yang
  dilewati. Saat start, `dedupeSchedules(userJid)` juga merapikan data lama secara idempoten
  (menyisakan id terkecil per kunci).
- **Jadwal tanggal tertentu & kadaluwarsa**: header hari bertanggal lengkap disimpan sebagai
  `specific_date` (sekali jalan) dan ditampilkan di bagian `📌 Jadwal tanggal tertentu`; entri
  bertanggal yang sudah lewat dibersihkan otomatis (cron 00.05 + saat start, tanpa pesan).
  Atur `JADWAL_KADALUWARSA_HARI` di `config.js` (`0` = default; entri mingguan tidak dihapus).
- **Nomor urut tanpa loncat**: penomoran entri jadwal selalu rapi `1..n` meski ada penghapusan.
- **Fitur shift otomatis**: catat jadwal shift kerja/kuliah per hari, mis.
  `shift senin pagi, selasa siang`. Bot menyimpan jenis shift per hari, menampilkan/menghapus/
  reset/mengganti shift, dan **mengirim pesan pengingat shift otomatis** pada jam kirim
  (pagi 07.00, siang 14.00, malam 21.00, libur 09.00 — atur di `SHIFT_JAM_KIRIM`). Pengiriman
  dicek tiap menit, ada catch-up bila bot baru hidup (< `SHIFT_CATCHUP_JAM` jam) dan tidak
  terkirim ganda (penanda per tanggal). Shift lewat tanggal dibersihkan otomatis.
- **Pola shift mingguan otomatis**: bot mengisi shift **7 hari ke depan** sesuai pola mingguan
  (`SHIFT_POLA_MINGGUAN` di `config.js`, kunci 1=Senin … 7=Minggu) untuk tiap penerima
  (`SHIFT_POLA_PENERIMA`), dijalankan saat start + cron 00.05 WIB. Input manual lewat chat
  **tidak ditimpa**, dan `SHIFT_POLA_AKTIF` bisa mematikannya.
- **Ucapan otomatis sesuai shift**: tiap jenis shift punya **≥ 12 variasi** teks manis
  (`SHIFT_PAGI`/`SHIFT_SIANG`/`SHIFT_MALAM`/`SHIFT_LIBUR`), masing-masing memuat
  "i lovee u moree" & "aku sayang kamuu", dan variasi yang dikirim **tidak sama** dua hari
  berturut-turut untuk user yang sama.
- **Pengingat jadwal H-1** (jam 19.00 WIB): bot mengirim **jadwal besok** (entri mingguan besok +
  entri bertanggal besok, termasuk entri tanpa jam) supaya kamu bisa siap-siap; bila besok ada
  shift, ikut disertakan barisnya. Bisa dimatikan dengan `pengingat jadwal off` (default **ON**).
- **Stop berulang** (`stop berulang 2`, `stop ulang [nama tugas]`): hentikan pengulangan sebuah
  tugas **tanpa menghapusnya** — tugas tetap ada sebagai tugas biasa.
- **Statistik & streak** (`statistik` / `progress`): tugas selesai minggu ini/bulan ini, tugas
  aktif, tugas terlewat, dan streak hari berturut-turut + pujian manis.
- **Pesan manis**: `semangat` / `semangatin aku` → `SEMANGAT`; `capek` / `lelah` / `cape` /
  `ngantuk` / `stres` → `CAPE`; `kangen` / `miss you` / `rindu` → `KANGEN`; `i love you` /
  `love you` / `sayang` / `cinta` → `SAYANG` (pesan pendek); `selamat malam` / `good night` /
  `met bobo` / `tidur dulu` → `GOODNIGHT`. Balasan dipilih acak tetapi **tidak sama** dengan
  balasan manis terakhir untuk user itu.
- Pengingat otomatis via scheduler yang mengecek setiap menit (**WIB**).
- Lihat daftar tugas aktif dikelompokkan per tanggal (tugas berulang ditandai 🔁), tandai
  selesai, dan hapus tugas.
- **Hapus/selesai fleksibel**: nomor tunggal, daftar (`1,3,5`), rentang (`2-4`),
  `hapus semua`, atau pencocokan nama tugas. Aksi berbahaya meminta konfirmasi.
- **Riwayat tugas selesai** (`riwayat tugas`) menampilkan 10 tugas selesai terakhir.
- **Input bersih otomatis**: bullet (`•`, `-`, `*`), penomoran (`1.`, `2)`), emoji checklist,
  dan karakter tak terlihat (zero-width) dibuang sebelum diproses. `&` dan koma di judul tetap.
- Data tiap pengguna terpisah (`user_jid`).
- Auto-reconnect bila koneksi WhatsApp terputus.
- Database lokal SQLite (dibuat otomatis).

## 2. Persyaratan

| Kebutuhan | Versi / Library |
|---|---|
| Node.js | **18+** (ES Modules, `"type": "module"`) |
| Koneksi WhatsApp | `@whiskeysockets/baileys` |
| Status disconnect | `@hapi/boom` |
| QR di terminal | `qrcode-terminal` |
| Database | `better-sqlite3` |
| Scheduler | `node-cron` |
| Parsing tanggal/waktu | `chrono-node` |
| Manipulasi waktu | `dayjs` (+ plugin `utc`, `timezone`) |
| Logger | `pino` (level `silent`) |

## 3. Struktur Folder

```
project/
├── src/
│   ├── index.js        # entry point: koneksi Baileys, auto-reconnect, start scheduler
│   ├── config.js       # KONFIGURASI PERSONA: BOT_NAME, PANGGILAN, SELAMAT_PAGI, SEMANGAT, KANGEN, CAPE, SAYANG, GOODNIGHT, SHIFT_*, FILE_* (FILES_DIR & batas file), sapa(), pick()
│   ├── database.js     # init SQLite + migrasi aman + CRUD tugas, state user, jadwal (schedules), shift (shifts), & dokumen (files)
│   ├── handler.js      # baca pesan masuk (teks + dokumen), deteksi intent (termasuk file, shift, jadwal & stop berulang), balas
│   ├── scheduler.js    # node-cron: pengingat tiap menit + ringkasan 07.00 + pagi 06.30 + jadwal 19.00 + shift otomatis + isi pola shift mingguan & bersih-bersih 00.05
│   └── utils/
│       ├── time.js     # konfigurasi dayjs WIB + helper format tanggal & nomor hari jadwal
│       └── parser.js   # preprocessing bahasa Indonesia + chrono-node + parseRepeat + parseSchedule + parseShift
├── test/
│   ├── parser.test.js    # tes parseDeadline, parseRepeat, parseSchedule, parseShift, pembersihan baris input
│   ├── handler.test.js   # tes fungsi murni handler (revisi, snooze, multi-baris, jadwal, shift, file, template)
│   ├── scheduler.test.js # tes pengingat bertahap + ringkasan pagi + pesan pagi + pengingat jadwal + pesan shift
│   ├── database.test.js  # tes migrasi skema aman (idempoten) + jadwal (dedupe/kadaluwarsa) + shift + files
│   ├── file.test.js      # tes simpan/cari/hapus dokumen (folder sementara; tanpa jaringan)
│   └── time.test.js      # tes helper waktu (isPast, nextRepeatDate, computeStreak, hari besok)
├── files/                # dokumen tersimpan (dibuat otomatis; diabaikan git; nama `<id>.<ext>`)
├── .gitignore
├── package.json
└── README.md
```

## 4. Cara Install

```bash
npm install
```

Catatan `better-sqlite3` (modul native):

- Umumnya `npm install` langsung berhasil karena tersedia **prebuilt binary**.
- Jika gagal build, artinya butuh **build tools**:
  - **Windows**: buka "x64 Native Tools Command Prompt for VS" atau install
    `Visual Studio Build Tools` (workload "Desktop development with C++") + Python 3.
  - **Linux (Debian/Ubuntu)**: `sudo apt-get install -y build-essential python3`.
  - **macOS**: `xcode-select --install`.
  - Lalu jalankan ulang `npm install`.
- **Jangan** mengganti library ini. Bila perlu rebuild:
  `npm rebuild better-sqlite3`.

## 5. Cara Menjalankan & Scan QR

```bash
npm start
```

1. Terminal akan menampilkan **QR code** (dicetak via `qrcode-terminal`).
2. Buka WhatsApp di ponsel → **Perangkat Tertaut** → **Tautkan Perangkat** → scan QR.
3. Setelah muncul `✅ Bot terhubung ke WhatsApp`, bot siap dipakai.
4. Sesi login disimpan di folder `auth_info_baileys/` (tidak perlu scan ulang).
   Jika terjadi logout, bot akan meminta kamu **menghapus folder `auth_info_baileys/`**
   lalu menjalankan ulang untuk scan QR baru.

## 6. Cara Pakai (contoh kalimat sehari-hari)

| Kirim pesan | Hasil |
|---|---|
| `tugas matematika besok jam 8 malam` | Mencatat tugas untuk besok 20:00 |
| `pr fisika 29 september jam 15.00` | Mencatat tugas untuk 29 Sep 15:00 |
| `dl laporan lusa` | Mencatat tugas untuk lusa (23:59 bila jam tak disebut) |
| `ipa besok jam 6 sore` | Tanpa kata pemicu; mencatat "Ipa" untuk besok 18:00 |
| `keperawatan 1 dl 12 november jam 9 sore` | Judul "Keperawatan 1", 12 Nov 21:00 |
| `Tugas A ...` + baris baru + `Tugas B ...` | Mencatat banyak tugas, satu per baris, lalu satu ringkasan |
| `revisi 2 besok jam 8 pagi` / `ubah 2 jadi 20 november jam 9 malam` | Mengubah **deadline** tugas nomor 2 |
| `ganti deadline 2 ke jumat jam 3 sore` | Mengubah deadline tugas nomor 2 |
| `geser 2 ke lusa` | Ubah **tanggal** saja (jam lama dipertahankan) |
| `pindah 2 jam 10 malam` | Ubah **jam** saja (tanggal lama dipertahankan) |
| `revisi matematika besok jam 8 pagi` | Revisi dengan **mencari nama** tugas (substring) |
| `revisi 2 judul jadi Matematika Bab 3` | Mengubah **judul** tugas nomor 2 |
| `lihat tugas` / `daftar tugas` | Menampilkan daftar tugas aktif (bernomor) dikelompokkan per tanggal |
| `2 selesai` / `selesai 2` | Menandai tugas nomor 2 selesai |
| `hapus 2` | Menghapus tugas nomor 2 |
| `hapus 1,3,5` / `hapus 1 dan 3` | Menghapus beberapa nomor sekaligus |
| `hapus 2-4` | Menghapus rentang nomor 2 sampai 4 |
| `hapus semua` | Menghapus semua tugas aktif (perlu konfirmasi) |
| `hapus yang sudah selesai` / `bersihkan riwayat` | Menghapus semua tugas berstatus selesai |
| `hapus ipa` / `ipa selesai` | Mencocokkan tugas berdasarkan nama |
| `hapus semua ipa` | Menghapus semua tugas yang cocok dengan "ipa" |
| `semua tugas selesai` | Menandai **semua** tugas aktif selesai (tanpa konfirmasi) |
| `riwayat tugas` / `tugas selesai` / `list selesai` | Menampilkan 10 tugas selesai terakhir |
| `tunda 30 menit` / `ingatkan lagi 15 menit` | Menunda pengingat tugas terakhir (dari sekarang) |
| `tunda 2 1 jam` / `tunda 2 besok` | Menunda pengingat tugas nomor 2 |
| `tugas minum vitamin tiap hari jam 8 pagi` | Membuat tugas berulang harian |
| `senam setiap senin jam 6 pagi` | Membuat tugas berulang mingguan (tiap Senin) |
| `bayar kos tiap tanggal 5 jam 9 pagi` | Membuat tugas berulang bulanan (tiap tgl 5) |
| `stop berulang 2` / `stop ulang [nama tugas]` | Menghentikan pengulangan tugas (tugas **tetap ada**) |
| `jadwal` / `jadwal minggu ini` | Menampilkan jadwal seminggu penuh (per hari, bernomor) |
| `jadwal hari ini` / `jadwal besok` / `jadwal senin` | Menampilkan jadwal hari itu saja |
| `jadwal baru` + isi | **Mengganti** seluruh jadwal (konfirmasi `ya` bila sudah ada) |
| `jadwal` + isi (baris jadwal) | **Menambah** ke jadwal yang ada |
| `hapus jadwal 3` / `hapus jadwal 1,3` | Menghapus jadwal berdasarkan nomor tampilan |
| `hapus jadwal senin` | Menghapus semua jadwal hari itu (perlu konfirmasi) |
| `reset jadwal` / `hapus semua jadwal` | Menghapus seluruh jadwal (perlu konfirmasi) |
| `pengingat jadwal on` / `pengingat jadwal off` | Menyalakan/mematikan pengingat jadwal H-1 (jam 19.00) |
| `shift senin pagi, selasa siang` | Menyimpan/mengganti shift per hari (pagi/siang/malam/libur) |
| `shift` / `lihat shift` / `shift minggu ini` | Menampilkan semua shift yang belum lewat |
| `shift hari ini` / `shift besok` | Menampilkan shift hari itu saja |
| `ganti shift jumat malam` | Mengganti jenis shift satu hari |
| `hapus shift` / `reset shift` / `bersihkan shift` | Menghapus **semua** shift (perlu konfirmasi `ya`) |
| kirim dokumen + caption `simpan lp keperawatan` | Menyimpan dokumen dengan nama "lp keperawatan" |
| kirim dokumen tanpa caption | Menyimpan dengan nama file asli (tanpa ekstensi), bot memberi tahu namanya |
| `file lp keperawatan` / `cari file lp` | 1 cocok → dokumen dikirim; banyak → daftar bernomor lalu `file 2` |
| `daftar file` / `file` / `list file` | Semua dokumen bernomor urut nama + ukuran |
| `ganti file 2 jadi lp baru` | Mengubah nama tampil dokumen nomor 2 |
| `hapus file 2` / `hapus file lp keperawatan` | Minta konfirmasi `ya`/`batal`, lalu hapus DB & file di disk |
| `statistik` / `progress` | Menampilkan statistik & streak + pujian manis |
| `semangat` / `semangatin aku` | Bot membalas pesan dari daftar `SEMANGAT` |
| `capek` / `lelah` / `cape` / `ngantuk` / `stres` | Bot membalas pesan menenangkan dari daftar `CAPE` |
| `kangen` / `miss you` / `rindu` | Bot membalas pesan romantis dari daftar `KANGEN` |
| `i love you` / `love you` / `sayang` / `cinta` | Bot membalas pesan sayang dari daftar `SAYANG` (pesan pendek) |
| `selamat malam` / `good night` / `met bobo` / `tidur dulu` | Bot membalas ucapan tidur manis dari daftar `GOODNIGHT` |
| `menu` / `bantuan` / `help` | Menu super ringkas (maks 10 baris, termasuk baris `📎 file lp keperawatan`) |
| `menu tugas` / `menu jadwal` / `menu file` | Sub-menu lengkap untuk tugas / jadwal / dokumen |

**Urutan deteksi intent** (berhenti di yang pertama cocok):

1. **Konfirmasi tertunda** — bila ada permintaan konfirmasi hapus tugas, aksi jadwal
   (ganti seluruh / hapus semua / hapus per hari), **atau** reset shift, balasan `ya`/`batal`
   diproses lebih dulu (kedaluwarsa 2 menit).
2. **Input multi-baris** — pesan dengan lebih dari satu baris; tiap baris diproses
   sebagai satu tugas. Bila tak ada baris valid, lanjut sebagai pesan biasa. Pesan
   **jadwal** dan **shift** dikecualikan di sini agar tidak terbaca sebagai tugas.
3. **Bantuan** — sub-menu `menu tugas` / `menu jadwal` / `menu file` lebih dulu, lalu `menu`,
   `bantuan`, `help`, `/help` (menu super ringkas).
4. **File/dokumen** — pesan **diawali** kata utuh `file` (termasuk `daftar file`, `list file`,
   `cari file …`, `hapus file …`, `ganti file …`, `menu file`) — setelah Bantuan, **sebelum**
   jadwal/shift/daftar/hapus/selesai/revisi/tambah. Kata `file` di tengah kalimat **tidak**
   memicu; pesan berawalan `file` yang bukan perintah dibalas panduan singkat.
5. **Shift otomatis** — pesan **diawali** `shift`, `lihat shift`, `ganti shift`, `ubah shift`,
   `tambah shift`, `hapus shift`, `reset shift`, `bersihkan shift` (setelah Bantuan/File, sebelum Jadwal).
6. **Jadwal mingguan** — pesan **diawali** `jadwal`, `lihat jadwal`, `jadwal baru`,
   `ganti jadwal`, `hapus jadwal`, `reset jadwal`, atau `pengingat jadwal`
   (setelah Bantuan/File, sebelum Daftar/Hapus/Selesai/Revisi/Tambah).
7. **Stop berulang** — pesan **diawali** `stop`/`hentikan`/`berhenti` + `berulang`/`ulang`
   (sebelum Hapus/Selesai agar kata "stop" tidak bentrok).
8. **Riwayat tugas selesai** — `tugas selesai`, `list selesai`, mengandung `riwayat`.
9. **Lihat daftar** — `list tugas`, `lihat tugas`, `daftar tugas`, `apa aja tugas`
   (hanya bila ringkas: maksimal 1 baris & 6 kata; selebihnya dianggap chat biasa).
10. **Tunda pengingat** — mengandung `tunda`, `snooze`, atau `ingatkan lagi`
    (setelah Bantuan/Daftar, sebelum Revisi).
11. **Revisi** — pesan **diawali** `revisi`, `ubah`, `ganti`, `geser`, `pindah`,
    `reschedule`, `undur`, `majukan`.
12. **Hapus** — `hapus`, `batalkan`, `bersihkan`.
13. **Selesai** — `selesai`, `sudah`, `udah`, `beres`.
14. **Tambah tugas** — mengandung kata utuh `tugas`, `pr`, `deadline`, `dl`,
    **atau** (fallback terakhir) bila teks mengandung tanggal/waktu yang valid
    (mis. `ipa besok jam 6 sore`).
15. **Statistik** — `statistik`, `progress`, `progres`.
16. **Pesan manis** — urut: GOODNIGHT → SAYANG → CAPE → KANGEN → SEMANGAT. Tiap kelompok
    cocok bila pesan **persis** sama dengan salah satu kata kunci, atau **≤ 3 kata** dan
    memuat kata kunci. `selamat malam`/`good night`/`met bobo`/`tidur dulu` → `GOODNIGHT`;
    `i love you`/`love you`/`sayang`/`cinta` → `SAYANG`; `capek`/`lelah`/`cape`/`ngantuk`/
    `stres` → `CAPE`; `kangen`/`miss you`/`rindu` → `KANGEN`; `semangat`/`semangatin aku` →
    `SEMANGAT`. Balasan dipilih acak tetapi **tidak sama** dengan balasan manis terakhir
    untuk user itu.
17. Tidak cocok → bot meminta kamu mengetik `menu`.

> Contohnya _"tugas matematika selesai"_ dibaca sebagai **Selesai**, bukan Tambah.
> Perintah lama `ringkasan on/off` dan `pagi on/off` **sudah dihapus** — ringkasan pagi dan
> pesan semangat pagi sekarang selalu ON (diatur di `config.js`, bukan lewat chat).

### Daftar tugas & konfirmasi

Daftar aktif ditampilkan sebagai **satu balon chat**, dikelompokkan per tanggal dengan
**nomor berurutan global** (urut `remind_at` ASC). Tugas yang sudah lewat tenggat tetapi
belum selesai ditandai ⚠️ dan "(terlewat)"; tugas selesai ditandai ✅; tugas berulang
ditandai 🔁.

Aksi berbahaya (`hapus semua` atau menghapus lebih dari 3 tugas sekaligus) meminta
konfirmasi lebih dulu: balas **`ya`** untuk lanjut atau **`batal`** untuk membatalkan
(konfirmasi kedaluwarsa dalam 2 menit).

### Revisi deadline / judul

Revisi memakai **nomor urut daftar aktif terbaru** (urut `remind_at` ASC, sama seperti
hapus/selesai) atau **nama tugas** (substring). Kata pemicu: `revisi`, `ubah`, `ganti`,
`geser`, `pindah`, `reschedule`, `undur`, `majukan`.

- **Hanya tanggal** disebut → jam lama dipertahankan (`geser 2 ke lusa`).
- **Hanya jam** disebut → tanggal lama dipertahankan (`pindah 2 jam 10 malam`).
- **Tidak ada tanggal/jam & bukan ubah judul** → bot meminta kamu menyertakan waktu baru.
- **Waktu baru sudah lewat** → ditolak dengan ramah.
- **Nama cocok lebih dari satu** → bot menampilkan daftarnya bernomor, minta pilih nomor.
- Setelah deadline berubah, seluruh penanda pengingat (`is_reminded`, `remind_h1d`,
  `remind_h1h`) **direset** agar pengingat dikirim ulang mengikuti waktu baru.

Contoh balasan:

```
Sudah aku geser ya sayang ✨
*Matematika*
Dari: Jumat, 13 Nov, 20:00
Ke: Sabtu, 14 Nov, 08:00 💕
```

### Pengingat otomatis (bertahap)

Scheduler memeriksa setiap menit (**WIB**) dan mengirim pengingat pada beberapa tahap:

1. **H-1 hari** — saat sisa waktu ≤ 24 jam **dan** masih lebih dari 12 jam.
2. **1 jam sebelum** — saat sisa waktu ≤ 60 menit dan tenggat masih di depan.
3. **Saat tenggat tiba** — pengingat utama.

Tugas yang dibuat mendekati tenggat (kurang dari 24 jam / 1 jam) **tidak** memicu
pengingat tahap yang sudah terlewat. Setiap penanda tahap diset `1` **hanya setelah**
pesan sukses terkirim; bila gagal, akan dicoba lagi pada menit berikutnya. Contoh teks:

```
🔔 *Hei sayang, waktunya nih!*

Tugas: Matematika
Tenggat: Jumat, 13 November 2026, 20:00 WIB

Kalau sudah beres, ketik *'Matematika selesai'* ya cantik 💕

Kamu hebat, terus semangat ya! 🌟
```

> Balasan selesai juga menyertakan pujian manis, pesan semangat, dan — bila kamu
> konsisten beberapa hari — pengingat streak: `🔥 Streak 3 hari berturut-turut, hebat banget sayangku!`

### Tunda pengingat (snooze)

Menunda sebuah pengingat **dihitung dari sekarang** (bukan dari tenggat lama):

- **Tanpa nomor** → berlaku untuk **tugas terakhir** yang pengingatnya baru dikirim bot ke
  kamu. Bila belum ada, bot meminta kamu menyebut nomornya.
- **Dengan nomor** → `tunda 2 30 menit` (angka pertama = nomor tugas).
- Satuan yang didukung: `menit`, `jam`, `hari`, `minggu`/`pekan`, serta `besok`/`lusa`.
- Setelah ditunda, `is_reminded` direset ke `0` dan penanda bertahap diset `1`
  (karena jendela H-1/1 jam lama sudah terlewat), lalu balasan menampilkan jam baru.

### Ringkasan pagi

- Cron tambahan berjalan **setiap jam 07.00 WIB** dan mengirim ringkasan ke tiap user yang
  punya tugas aktif: sapaan pagi manis + **daftar tugas hari ini (urut jam)** + jumlah tugas
  mendatang + 1 pesan semangat acak.
- Bila hari ini tidak ada tugas tetapi ada tugas mendatang → bot menyebut **tugas terdekat**.
- Bila tidak ada tugas sama sekali → **tidak mengirim apa pun**.
- **Anti kirim ganda**: tanggal terakhir kirim disimpan per user di tabel `user_state`.
- Ringkasan pagi **selalu ON** — tidak ada perintah on/off lagi.
- **Catch-up**: bila bot baru hidup antara jam 07.00–11.00 dan ringkasan hari itu belum
  terkirim, bot mengirimnya saat itu juga.

### Pesan semangat pagi otomatis (masa praktik intensif)

- Cron tambahan berjalan **setiap jam 06.30 WIB** dan mengirim **satu** pesan semangat pagi
  acak ke tiap penerima yang aktif: penyemangat manis (good luck, semangat praktik,
  jangan lupa sarapan/minum, hati-hati di jalan, kamu pasti bisa, istirahat cukup).
- Pesan ini **terpisah** dari ringkasan tugas jam 07.00: beda cron, beda penanda tanggal,
  dan tidak digabung dalam satu balon chat.
- **Daftar penerima default** diatur di [config.js](src/config.js) lewat `PESAN_PAGI_PENERIMA`
  (boleh diisi lebih dari satu JID). JID di daftar ini otomatis **ON**.
- Sakelar utama ada di `config.js`: `PESAN_PAGI_AKTIF` (`true` = kirim, `false` = matikan).
  Status ini **tidak** dibaca dari kolom DB — perintah `pagi on` / `pagi off` **sudah dihapus**.
  Kolom lama `morning_greeting` tetap dibiarkan di DB supaya data lama aman, tetapi tidak dipakai lagi.
- **Anti kirim ganda**: tanggal terakhir kirim disimpan per user (`last_greeting_date`).
  Pesan ditandai terkirim **hanya setelah sukses**; bila gagal atau koneksi putus, dicoba lagi
  (tidak akan terkirim dua kali sehari, termasuk setelah bot restart).
- **Variasi tidak berulang**: indeks variasi terakhir disimpan (`last_greeting_idx`) sehingga
  variasi hari ini **dijamin berbeda** dari kemarin.
- **Jeda acak 1–3 detik** antar pengiriman; satu penerima gagal tidak menghentikan yang lain.
- **Catch-up**: saat koneksi WhatsApp `open` (dan pada saat scheduler mulai), bila sudah
  lewat jam 06.30 WIB tetapi belum terkirim hari itu **dan** belum lewat jam
  `BATAS_TERLAMBAT_JAM` (11 WIB), pesan dikirim saat itu juga memakai koneksi terbaru.
  Bila bot sempat terputus lalu tersambung lagi (reconnect) dalam rentang itu, catch-up
  diperiksa ulang tiap menit sehingga pesan tetap terkirim. Lewat jam 11 WIB, catch-up
  dilewati.

### Tugas berulang

Tulis dengan kata kunci `tiap`, `setiap`, atau `every`:

| Pola | Contoh | Aturan |
|---|---|---|
| Harian | `tugas minum vitamin tiap hari jam 8 pagi` | `daily` |
| Mingguan (nama hari) | `senam setiap senin jam 6 pagi` | `weekly` |
| Mingguan (umum) | `laporan tiap minggu jumat jam 3 sore` | `weekly` |
| Bulanan | `bayar kos tiap tanggal 5 jam 9 pagi` | `monthly` |

- Saat tugas berulang **diselesaikan** atau **pengingat utamanya terkirim**, bot otomatis
  membuat **kejadian berikutnya** (judul sama, `remind_at` digeser, semua penanda direset,
  `repeat_rule` sama). Hanya ada **satu kejadian aktif** per tugas berulang (tidak menumpuk).
- Bulanan untuk tanggal 29–31: bila bulan tujuan tidak punya tanggal itu, dipakai **hari
  terakhir bulan** tersebut (mis. 31 Jan → 28/29 Feb).
- `hapus` pada tugas berulang mematikan aturan ulangnya (tidak membuat kejadian berikutnya)
  dan bot memberitahumu.
- Ingin menghentikan pengulangan tetapi **tidak menghapus** tugasnya? Pakai `stop berulang <nomor>`
  (lihat bagian **Stop berulang** di bawah).

### Jadwal mingguan

Catat jadwal mingguan (mis. jadwal praktik/kuliah) lalu tampilkan kapan saja. Parser menerima
**format bebas** dan **tidak pernah menolak baris** di bawah header.

**Cara mengirim jadwal** — tulis header hari (fleksibel), lalu baris entri di bawahnya.
Header berlaku sampai header hari berikutnya.

```
jadwal baru
SENIN
• SP isos API
• hecting
SELASA
• pemasangan kateter
```

**Header hari fleksibel** — sebuah baris dianggap header bila, setelah dibersihkan dari markup
bold/italic/strike (`*`, `_`, `~`), bullet, titik dua, dan karakter tak terlihat, barisnya
diawali nama hari (lengkap/singkatan: `senin`/`sen`, `selasa`/`sel`, `rabu`/`rab`, `kamis`/`kam`,
`jumat`/`jum`, `sabtu`/`sab`, `minggu`/`min`; huruf besar/kecil) dan sisanya hanya pola
tanggal/penjelas. Contoh yang dikenali: `SENIN`, `Senin:`, `hari senin`, `Senin (16/11)`,
`Selasa 17 nov`, `Rabu, 7 Oktober 2026`, `Kamis, 6 Oktober 2026*`.

- Bila header memuat **tanggal lengkap** (hari + tanggal + bulan; tahun opsional = tahun
  berjalan), tanggalnya disimpan sebagai `specific_date` (`YYYY-MM-DD`) untuk entri di bawahnya
  → dianggap **sekali jalan** (tampil di bagian khusus, lihat di bawah).
- Tanpa tanggal → entri **mingguan berulang**.
- Baris yang memuat nama hari **tetapi** punya lebih dari 6 kata setelah dibersihkan **bukan**
  header (diperlakukan sebagai entri biasa).

Format **satu baris** juga didukung: `senin 08.00 keperawatan 1` atau
`senin 08.00-10.00 anatomi ruang 3`.

**Aturan parsing jadwal:**

- Jam dicari **di mana pun** dalam baris (awal, tengah, akhir): `07.00-08.30`, `10.15 - 11.55`,
  `7:30`, `jam 7`, `pukul 8`, `13.00 - selesai`, `13.00-Selesai`. Rentang → jam mulai + selesai;
  pola `HH.mm - selesai` / `sampai selesai` / `s.d. selesai` → jam mulai saja.
- Pola jam yang terpakai **dibuang** dari judul; sisa teks (termasuk tanda kurung seperti
  `(bu rita)`) menjadi **judul**. Tanda baca sisa di ujung (`.`, `-`, `—`) dibersihkan.
- **Tidak ada jam** → entri tanpa jam (`start_time = ''`), tampil `• Judul` dan diurutkan
  **setelah** entri berjam. Judul panjang dipotong **80 karakter + `…`** saat ditampilkan.
- Angka bukan-jam seperti `klompok 8`, `pertemuan 4`, `kel 5&6` **bukan** jam.
- Bullet (`•`, `-`), penomoran (`1.`), emoji, markup bold, dan karakter tak terlihat dibersihkan.
- **Tidak pernah menolak baris**: setiap baris non-kosong di bawah header = satu entri valid.
  Baris hanya kata `jadwal` dilewati diam-diam; judul kosong setelah pembersihan dilewati
  diam-diam. Baris **sebelum header pertama** dilaporkan sebagai **tidak dicatat** (bila pesan
  punya minimal satu header) dan ditampilkan di balasan sebagai `⚠️ Baris ini tidak dicatat`.

**Perintah:**

| Perintah | Perilaku |
|---|---|
| `jadwal` / `jadwal minggu ini` / `lihat jadwal` | Tampilkan **seminggu penuh**, dikelompokkan per hari, urut jam, **nomor global** |
| `jadwal hari ini` / `jadwal besok` / `jadwal senin` | Tampilkan jadwal **hari itu** saja |
| `jadwal baru` + isi | **GANTI** seluruh jadwal dengan isi pesan (konfirmasi `ya`/`batal` bila sudah ada jadwal) |
| `jadwal` + isi (ada baris jadwal) | **TAMBAH** ke jadwal yang ada |
| `hapus jadwal 3` / `hapus jadwal 1,3` | Hapus berdasarkan **nomor** dari tampilan `jadwal` |
| `hapus jadwal senin` | Hapus semua jadwal hari itu (konfirmasi dulu) |
| `reset jadwal` / `hapus semua jadwal` | Hapus **seluruh** jadwal (konfirmasi dulu) |
| `pengingat jadwal on` / `pengingat jadwal off` | Nyalakan/matikan pengingat H-1 (default **ON**) |

**Anti-duplikat & kadaluwarsa:**

- Entri **kembar** (kunci = `user_jid` + hari/tanggal + jam + **judul ternormalisasi**) otomatis
  **dilewati** saat menambah. Balasan menyebut berapa entri **baru** ditambahkan dan berapa yang
  **dilewati** (termasuk duplikat yang sama-sama ada di satu pesan).
- Saat bot start, `dedupeSchedules(userJid)` (lewat `dedupeAllSchedules()`) merapikan data lama
  secara **idempoten** — menyisakan baris ber-`id` terkecil per kunci sehingga aman dijalankan
  berulang.
- **Kadaluwarsa**: entri `specific_date` yang sudah lewat dihapus otomatis pada cron **00.05 WIB**
  dan **saat start** (tanpa pesan). Retensi entri mingguan diatur `JADWAL_KADALUWARSA_HARI`
  di `config.js` — nilai `0` (default) berarti **entri mingguan tidak dihapus**.
- **Nomor urut tanpa loncat**: penomoran di tampilan selalu rapi `1..n` walau ada entri yang
  dihapus di antaranya.

Setelah menyimpan, bot membalas **ringkasan per hari + jumlah entri**, baris yang gagal
(ditandai `⚠️ Baris ini tidak dicatat: ... — alasan`) bila ada, serta **catatan manis** bila ada
entri bertanggal yang sudah lewat (*"beberapa tanggal sudah lewat, aku lewati ya"*). Contoh:

```
📅 *Jadwal Mingguan* (6)

*Senin*
1. 07:30–09:00 Keperawatan Dasar 📍R.201
2. 10:00 Anatomi
3. • SP isos API

📌 *Jadwal tanggal tertentu*
4. Rabu, 7 Oktober 2026 — 13:00 Teori dewasa
```

Entri **bertanggal** hanya ditampilkan di bagian `📌 Jadwal tanggal tertentu` (dengan tanggal
lengkap) dan **hanya yang belum lewat**; yang sudah lewat tidak tampil dan dibersihkan otomatis
oleh scheduler. Pesan lebih dari **3500 karakter** dipecah menjadi beberapa pesan. Bila belum
ada jadwal, bot membalas manis disertai contoh cara mengirim jadwal. Pesan jadwal yang tidak
punya satu pun baris valid **tidak disimpan** — bot membalas panduan format.

### Pengingat jadwal H-1

- Cron **terpisah** berjalan **setiap jam 19.00 WIB** (zona Asia/Jakarta).
- Untuk tiap user yang pengingatnya aktif (bukan `0`) dan punya jadwal pada **hari BESOK**
  (WIB, mis. **Minggu malam → Senin**) **atau** entri `specific_date` = besok, bot mengirim
  **satu** pesan berisi jadwal besok (urut jam, entri tanpa jam di akhir): sapaan manis +
  `📅 *Jadwal besok, [Hari], [tanggal]*` + daftar + kalimat semangat.
- **Tidak** mengirim apa pun bila besok tidak ada jadwal (baik mingguan maupun bertanggal).
- Scheduler juga **membersihkan otomatis** entri bertanggal yang sudah lewat setiap siklus tiap menit.
- **Anti kirim ganda**: tanggal terakhir kirim disimpan per user (`last_schedule_reminder_date`);
  pengingat ditandai terkirim **hanya setelah sukses**, sehingga tidak terkirim dua kali sehari
  walau bot restart. Bila gagal/koneksi putus, dicoba lagi.
- **Catch-up**: saat koneksi `open` (dan pada siklus tiap menit), bila sudah lewat jam 19.00 WIB,
  belum terkirim hari itu, dan belum lewat `BATAS_TERLAMBAT_JADWAL_JAM` (23 WIB), pengingat
  dikirim saat itu juga memakai koneksi terbaru. Lewat jam 23 WIB, catch-up dilewati.
- Jeda acak 1–3 detik antar pengiriman; satu user gagal tidak menghentikan yang lain.
- Ringkasan pagi (jam 07.00) **tidak** memuat jadwal — keduanya terpisah.
- Bila besok kamu punya **shift**, pengingat jadwal ikut menambah baris
  `Besok shift <jenis> ya …` di bagian bawah.

### Fitur shift otomatis

Catat jadwal shift kerja/praktik per hari lewat pesan bebas, lalu bot mengirim pesan
pengingat shift otomatis tepat waktu.

**Format input** — sebut hari + jenis shift (bisa beberapa hari sekaligus):

```
shift senin pagi, selasa siang
```

- Hari: nama hari Indonesia lengkap/singkatan (`senin`/`sen`, `selasa`/`sel`, …).
- Jenis: `pagi`, `siang` (sinonim `sore`), `malam`, `libur` (sinonim `off`).
- Bisa juga memakai **tanggal** alih-alih nama hari; hari tanpa jenis dilaporkan sebagai
  baris yang belum kepegang (dilaporkan manis, tidak menyimpan).
- Beberapa hari dipisah koma atau baris baru.

**Perintah:**

| Perintah | Perilaku |
|---|---|
| `shift senin pagi, selasa siang` | Simpan/ubah shift (per hari, jenis ditimpa bila sudah ada) |
| `shift` / `lihat shift` / `shift minggu ini` | Tampilkan semua shift yang belum lewat |
| `shift hari ini` / `shift besok` | Tampilkan shift hari itu saja |
| `ganti shift jumat malam` | Ganti jenis shift satu hari |
| `hapus shift` / `reset shift` / `bersihkan shift` | Hapus **semua** shift (konfirmasi `ya`/`batal`) |

**Pola shift mingguan otomatis:**

- Bot mengisi tabel `shifts` untuk **7 hari ke depan (mulai HARI INI)** sesuai pola mingguan.
  Tanggal yang sudah punya shift (input manual lewat chat) **tidak pernah ditimpa** — manual
  selalu menang; isi otomatis hanya mengisi tanggal yang masih kosong (idempoten).
- Pengisian dijalankan **saat bot start**, tiap hari pada cron **00.05 WIB** (urutan: hapus shift
  lampau dulu, lalu isi pola), dan **sebelum pengecekan pengiriman shift pertama** setelah start.
- **Cara mengubah pola** — edit `SHIFT_POLA_MINGGUAN` di [config.js](src/config.js)
  (kunci `1` = Senin … `7` = Minggu, nilai `pagi`/`siang`/`malam`/`libur`). Contoh default:

```js
export const SHIFT_POLA_MINGGUAN = {
  1: 'pagi', 2: 'pagi', 3: 'siang', 4: 'malam',
  5: 'libur', 6: 'siang', 7: 'libur',
};
```

- **Cara mengubah jam kirim** — edit `SHIFT_JAM_KIRIM` di `config.js` (lihat blok di atas).
- **Penerima** — `SHIFT_POLA_PENERIMA` (array JID) di `config.js`. JID bisa berubah bila sesi
  login direset.
- **Sakelar**: `SHIFT_POLA_AKTIF` (default `true`) mengaktifkan/mematikan pengisian pola;
  `SHIFT_PESAN_AKTIF` mematikan seluruh pesan shift (+ pengisian pola); `SHIFT_LIBUR_KIRIM`
  (default `true`) bila `false` membuat hari **libur** tidak diisi & tidak dikirim.
- Penerima kosong atau pola tidak valid → pengisian dilewati sambil menulis peringatan di log
  (tidak crash).
- `hapus shift`/`reset shift` tetap menghapus **semua** shift, dan balasannya mengingatkan bahwa
  **pola mingguan akan mengisi lagi otomatis**.

**Pesan pengingat otomatis:**

- Jam kirim per jenis diatur `SHIFT_JAM_KIRIM` (`config.js`): **pagi 07.00**, **siang 14.00**,
  **malam 21.00**, **libur 09.00** (WIB).
- Cron tiap menit mengirim **sekali per user per tanggal** pada/setelah jam kirim; penanda
  `last_sent_date` mencegah kirim ganda walau bot restart.
- **Catch-up**: bila bot baru hidup setelah jam kirim tetapi belum lewat `SHIFT_CATCHUP_JAM`
  (default **3** jam), pesan tetap dikirim saat itu. Lewat batas itu, dilewati.
- Sakelar: `SHIFT_PESAN_AKTIF` (default `true`) mematikan seluruh pesan shift;
  `SHIFT_LIBUR_KIRIM` (default `true`) khusus mengatur apakah shift **libur** ikut dikirim.
- Tiap jenis punya **4 daftar teks** di `config.js` (`SHIFT_PAGI`, `SHIFT_SIANG`, `SHIFT_MALAM`,
  `SHIFT_LIBUR`), masing-masing **≥ 12 variasi** acak yang memuat panggilan manis; **setiap**
  variasi memuat persis "i lovee u moree" dan "aku sayang kamuu"; teks siang/malam/libur
  **tidak** memakai kata "pagi".
- Variasi dipilih acak tetapi **tidak sama** dengan variasi terakhir yang dikirim ke user itu
  untuk jenis yang sama (indeks terakhir disimpan di `user_state`).
- Shift yang tanggalnya sudah lewat dihapus otomatis pada cron **00.05 WIB** dan **saat start**
  (tanpa pesan).

### Stop berulang

Hentikan **pengulangan** sebuah tugas berulang tanpa menghapus tugasnya.

| Perintah | Perilaku |
|---|---|
| `stop berulang 2` / `hentikan berulang 2` / `berhenti ulang 2` | Hentikan pengulangan tugas nomor 2 |
| `stop ulang [nama tugas]` | Hentikan pengulangan dengan mencari nama tugas |

- Nomor mengacu ke **daftar aktif terbaru** (urut `remind_at` ASC, sama seperti hapus/selesai).
- Efeknya: `repeat_rule` tugas itu di-set `NULL`. Tugas **tetap ada** sebagai tugas biasa —
  kejadian saat ini **tidak dihapus**, dan **tidak** akan membuat kejadian berikutnya.
- Bila tugas itu memang **tidak berulang**, bot memberitahumu dengan ramah.
- Bila nama cocok lebih dari satu, bot menampilkan daftarnya dan meminta kamu memilih nomornya.

### Statistik & streak

Perintah `statistik` / `progress` menampilkan:

- Tugas selesai **minggu ini** (Senin–Minggu WIB) dan **bulan ini**.
- Jumlah **tugas aktif** dan **tugas terlewat**.
- **Streak** saat ini = jumlah hari berturut-turut (sampai hari ini atau kemarin) yang punya
  minimal 1 tugas selesai.
- 1 kalimat pujian manis sesuai kondisi (banyak selesai → pujian besar; banyak terlewat →
  semangat lembut tanpa menyalahkan).

### Menu super ringkas

Ketik `menu` / `bantuan` / `help` untuk **satu pesan pendek** (maks 10 baris) berisi contoh
perintah yang paling sering dipakai. Panduan lengkap dipisah agar tidak mengganggu:

- `menu tugas` — tambah (termasuk multi-baris), list, selesai, hapus, revisi, tunda,
  berulang (`tiap hari` / `stop berulang 2`), riwayat, dan statistik.
- `menu jadwal` — lihat/ganti/hapus jadwal, pengingat jadwal, **shift otomatis**, plus
  **contoh isi** (`senin shift pagi`, `selasa 07.00 anatomi`).
- `menu file` — simpan/cari/daftar/ambil/ganti nama/hapus dokumen.

Perintah lama `pagi on/off` dan `ringkasan on/off` **sudah tidak ada** — ringkasan pagi dan
pesan semangat pagi selalu ON (diatur di `config.js`). Balasan yang lebih dari **3500 karakter**
tetap dipecah otomatis (`sendLong`).

### Pesan manis

Balasan diambil acak dari daftar di [config.js](src/config.js) — selalu manis, hangat, dan
**tidak pernah sama** dengan balasan manis terakhir untuk user itu (disimpan di memori
`Map` per `user_jid`, hilang saat bot restart):

- `semangat`, `semangatin aku` → satu pesan dari `SEMANGAT` (min. 30 kalimat).
- `capek`, `lelah`, `cape`, `ngantuk`, `stres` → satu pesan dari `CAPE` (min. 20 kalimat
  menenangkan: istirahat, minum, makan, peluk jauh).
- `kangen`, `miss you`, `rindu` → satu pesan dari `KANGEN` (min. 25 kalimat).
- `i love you`, `love you`, `sayang`, `cinta` (pesan pendek) → satu pesan dari `SAYANG`
  (min. 20 kalimat).
- `selamat malam`, `good night`, `met bobo`, `tidur dulu` → satu pesan dari `GOODNIGHT`
  (min. 15 kalimat).

Perintah manis dicek **setelah** semua intent tugas/jadwal, sehingga
_"tugas kangen ibu besok jam 8"_ tetap dibuat sebagai **tugas**, bukan pesan KANGEN.

### Simpan & cari dokumen (penyimpanan lokal)

Simpan dokumen (pdf, doc, docx, xls, xlsx, ppt, pptx, txt, csv) ke bot, lalu cari & kirim
ulang kapan saja. File disimpan di folder datar `files/` dengan nama `<id>.<ext>` (id dari
database) — nama file dari user **tidak** dipakai di disk, aman dari path traversal.

**Menyimpan** — kirim dokumen dengan salah satu:
- Caption `simpan <nama>` atau `file <nama>` → nama = sisa caption.
- Tanpa caption → pakai **nama file asli tanpa ekstensi**, bot memberi tahu nama yang dipakai.
- Nama sama (tidak peka huruf besar) milik user yang sama → **menimpa** file lama (file lama
  dihapus dari disk).
- Batas: **20 MB per file** (dicek dari metadata sebelum mengunduh), **100 file/user**,
  dan **total 1 GB**. Hanya **dokumen** — gambar/video/audio/stiker ditolak dengan balasan manis.
- Bila unduh/tulis/insert gagal, bot membalas lembut ("belum berhasil, coba kirim ulang ya")
  dan **tidak meninggalkan baris DB tanpa file**.

**Mengambil & mengelola** (intent berawalan kata utuh `file`; kata "file" di tengah kalimat
tidak memicu intent):
- `file <kata kunci>` atau `cari file <kata kunci>` — cocok bila **semua** kata ada pada nama
  (substring, tidak peka huruf besar). 1 cocok → dokumen langsung dikirim; banyak → daftar
  bernomor (maks 10) + ketik `file [nomor]`; 0 → balasan manis + saran `daftar file`.
- `file` / `daftar file` / `list file` — semua file bernomor urut nama + ukuran (dipecah bila panjang).
- `file 2` — ambil nomor 2 dari daftar terakhir yang ditampilkan (kedaluwarsa 10 menit).
- `hapus file 2` / `hapus file <nama>` — minta konfirmasi `ya`/`batal` (kedaluwarsa 2 menit),
  lalu hapus dari DB dan disk.
- `ganti file 2 jadi <nama baru>` — ubah nama tampil dokumen.
- Bila file sudah hilang dari disk, bot membalas lembut dan **membersihkan baris yatim**.
- Pengirim (`sendDocument`) dan pengunduh (`downloadMedia`) bisa diinjeksi ke handler agar
  tes berjalan tanpa jaringan.

## 7. Skema Database (`database.sqlite`)

Tabel `tasks`:

| Kolom | Tipe | Keterangan |
|---|---|---|
| id | INTEGER PRIMARY KEY AUTOINCREMENT | |
| user_jid | TEXT NOT NULL | JID pengirim, agar data tiap user terpisah |
| title | TEXT NOT NULL | nama tugas |
| remind_at | TEXT NOT NULL | format tunggal `YYYY-MM-DD HH:mm` (WIB), agar bisa dibandingkan sebagai string di SQL |
| is_reminded | INTEGER DEFAULT 0 | 0 = belum, 1 = sudah diingatkan (saat tenggat tiba) |
| is_done | INTEGER DEFAULT 0 | 0 = belum, 1 = selesai |
| remind_h1d | INTEGER DEFAULT 0 | penanda pengingat **H-1 hari** sudah terkirim |
| remind_h1h | INTEGER DEFAULT 0 | penanda pengingat **1 jam sebelum** sudah terkirim |
| repeat_rule | TEXT (nullable) | aturan tugas berulang: `daily`, `weekly`, `monthly`, atau `NULL` |
| done_at | TEXT (nullable) | waktu WIB (`YYYY-MM-DD HH:mm`) saat tugas ditandai selesai |
| created_at | TEXT DEFAULT CURRENT_TIMESTAMP | |

Tabel `user_state` (status per pengguna):

| Kolom | Tipe | Keterangan |
|---|---|---|
| user_jid | TEXT PRIMARY KEY | JID pengguna |
| summary_enabled | INTEGER DEFAULT 1 | 1 = ringkasan pagi aktif, 0 = dimatikan |
| last_summary_date | TEXT (nullable) | tanggal (`YYYY-MM-DD` WIB) ringkasan terakhir dikirim (anti kirim ganda) |
| morning_greeting | INTEGER (nullable) | **warisan** — kolom lama dibiarkan agar data aman, **tidak lagi dibaca** (status pesan pagi selalu ON via `PESAN_PAGI_AKTIF`) |
| last_greeting_date | TEXT (nullable) | tanggal (`YYYY-MM-DD` WIB) pesan pagi terakhir dikirim (anti kirim ganda) |
| last_greeting_idx | INTEGER (nullable) | indeks variasi `SELAMAT_PAGI` terakhir, agar variasi hari ini beda dari kemarin |
| schedule_reminder | INTEGER (nullable) | status pengingat jadwal H-1: `NULL`/`1` = ON, `0` = OFF |
| last_schedule_reminder_date | TEXT (nullable) | tanggal (`YYYY-MM-DD` WIB) pengingat jadwal terakhir dikirim (anti kirim ganda) |

Tabel `schedules` (jadwal mingguan per pengguna):

| Kolom | Tipe | Keterangan |
|---|---|---|
| id | INTEGER PRIMARY KEY AUTOINCREMENT | |
| user_jid | TEXT NOT NULL | JID pengguna, agar data tiap user terpisah |
| day_of_week | INTEGER NOT NULL | nomor hari `1`=Senin … `7`=Minggu |
| start_time | TEXT NOT NULL | jam mulai `HH:mm` (**boleh `''`** untuk entri tanpa jam) |
| end_time | TEXT (nullable) | jam selesai `HH:mm` (boleh kosong) |
| title | TEXT NOT NULL | nama kegiatan/mata kuliah |
| location | TEXT (nullable) | lokasi (mis. `R.201`) |
| specific_date | TEXT (nullable) | tanggal `YYYY-MM-DD` untuk entri **sekali jalan**; `NULL` = mingguan berulang |
| created_at | TEXT DEFAULT CURRENT_TIMESTAMP | |

- Indeks `idx_schedules_user (user_jid, day_of_week, start_time)` untuk pengambilan cepat.
- Indeks `idx_schedules_dedupe (user_jid, specific_date, day_of_week, start_time)` membantu
  proses anti-duplikat (bukan unik, agar DB lama tetap aman).

Tabel `shifts` (shift otomatis per pengguna):

| Kolom | Tipe | Keterangan |
|---|---|---|
| id | INTEGER PRIMARY KEY AUTOINCREMENT | |
| user_jid | TEXT NOT NULL | JID pengguna |
| shift_date | TEXT NOT NULL | tanggal `YYYY-MM-DD` (WIB) |
| shift_type | TEXT NOT NULL | jenis shift: `pagi` / `siang` / `malam` / `libur` |
| last_sent_date | TEXT (nullable) | tanggal (`YYYY-MM-DD`) pesan shift terakhir dikirim (anti kirim ganda) |
| created_at | TEXT DEFAULT CURRENT_TIMESTAMP | |

- `UNIQUE(user_jid, shift_date)` → satu shift per hari per user (`upsertShift` menimpa jenisnya).
- Indeks `idx_shifts_user_date (user_jid, shift_date)` dan `idx_shifts_date (shift_date)`.

Tabel `files` (dokumen tersimpan per pengguna):

| Kolom | Tipe | Keterangan |
|---|---|---|
| id | INTEGER PRIMARY KEY AUTOINCREMENT | juga dipakai sebagai nama file di disk (`<id>.<ext>`) |
| user_jid | TEXT NOT NULL | JID pengguna, agar data tiap user terpisah |
| name | TEXT NOT NULL | nama logis dokumen (dari caption `simpan <nama>` atau nama file asli) |
| filename | TEXT NOT NULL | nama file asli dari pengirim (untuk cadangan ekstensi) |
| disk_name | TEXT NOT NULL | nama file di disk `<id>.<ext>` (tanpa input user, aman dari path traversal) |
| mimetype | TEXT | tipe MIME dokumen |
| size | INTEGER | ukuran byte |
| created_at | TEXT DEFAULT CURRENT_TIMESTAMP | |

- Indeks `idx_files_user_name (user_jid, name)` untuk pencarian cepat.
- Penyimpanan dijaga atomik: baris DB + tulis file dijalankan dalam **satu transaksi**
  (`insertFileRecord`) — gagal menulis file akan me-rollback baris DB, sehingga **tidak ada
  baris tanpa file**. Nama sama (tidak peka huruf besar) milik user yang sama akan **menimpa**
  (file lama dihapus).
- Folder penyimpanan `files/` di root proyek dibuat otomatis (`FILES_DIR` di `config.js`,
  bisa di-override via env `FILES_DIR`).

- `PRAGMA journal_mode = WAL` diaktifkan.
- Semua query memakai **prepared statement**.
- Semua query yang menyentuh data user difilter dengan `user_jid`.
- Penggantian seluruh jadwal (`jadwal baru`) dijalankan dalam **satu transaksi**
  (`replaceAllSchedules`) — gagal di tengah akan di-rollback, data lama tetap utuh.
- **Migrasi aman & idempoten** (aman dijalankan berkali-kali, tanpa kehilangan data):
  - Kolom `remind_h1d`, `remind_h1h`, `repeat_rule`, dan `done_at` pada tabel `tasks`
    ditambahkan lewat `ALTER TABLE` **hanya bila belum ada** (dicek via `PRAGMA table_info`).
  - Kolom `morning_greeting`, `last_greeting_date`, dan `last_greeting_idx` pada tabel
    `user_state` juga ditambahkan lewat `ALTER TABLE` **hanya bila belum ada**, sehingga
    database lama tetap aman dan datanya tidak hilang.
  - Kolom `schedule_reminder` dan `last_schedule_reminder_date` pada tabel `user_state`
    ditambahkan dengan cara yang sama.
  - Kolom `specific_date` pada tabel `schedules` ditambahkan dengan cara yang sama (nullable,
    sehingga DB lama tetap aman tanpa kehilangan data).
  - Tabel `user_state`, `schedules`, `shifts`, dan `files` dibuat dengan `CREATE TABLE IF NOT EXISTS`
    (tanpa menyentuh tabel lain). Indeks `idx_schedules_dedupe` dan `idx_files_user_name` juga
    dibuat dengan `CREATE INDEX IF NOT EXISTS` (aman dijalankan berulang).

## 8. Aturan Parsing Waktu (Bahasa Indonesia)

`chrono-node` hanya paham Inggris, jadi teks dipreproses dulu ke Inggris sebelum diparse:

- **Hari**: senin→monday, selasa→tuesday, rabu→wednesday, kamis→thursday, jumat→friday,
  sabtu→saturday, minggu→sunday.
- **Bulan**: januari→january … desember→december, termasuk singkatan (jan, feb, mar, apr,
  jun, jul, agu/ags, sep, okt, nov, des).
- **Tanggal numerik**: `12/11` atau `12-11` (gaya DD/MM) → "12 november"; `12/11/2026`
  → "12 november 2026".
- **Relatif**: besok→tomorrow, lusa→"in 2 days", hari ini→today, nanti→today,
  minggu depan→"next week".
- **Jam**: "jam 8 malam"→"8 pm", "jam 8 pagi"→"8 am", "jam 3 sore"→"3 pm",
  "jam 15.00"→"15:00", "9 pm" tetap.
- **Aturan penanda waktu**: pagi/subuh = AM; malam (jam ≤ 12) = PM; sore = PM;
  siang (jam 12 = 12:00, jam 1–4 = PM).

Fungsi `parseDeadline(text)` mengembalikan `{ date, cleanedTitle }` atau `null`.
`cleanedTitle` = teks asli dikurangi kata pemicu (`tugas`, `pr`, `deadline`, `dl`),
kata bantu waktu (`pada`, `tanggal`, `tgl`, `jam`, `pukul`), dan frasa waktu, lalu
dirapikan (trim, spasi ganda dihapus, huruf pertama kapital). Angka yang merupakan
bagian judul (mis. "Agama 2", "Keperawatan 1") tetap dipertahankan, begitu pula koma
dan `&` (mis. "LP 5&14").

Sebelum diparse (dan sebelum menjadi judul), tiap baris **dibersihkan** lebih dulu:
bullet (`•`, `-`, `*`, `–`, `>`), penomoran (`1.`, `2)`), emoji checklist, serta
karakter tak terlihat (zero-width `U+200B/200C/200D/2060`, `U+FEFF`, spasi non-breaking)
dibuang. Contoh: `• ⁠LP dewasa rinne, weber, swabach dl 13 November jam 19.43` →
judul `LP dewasa rinne, weber, swabach`, tenggat 13 Nov 19:43.

Fungsi `parseRepeat(text)` mendeteksi **tugas berulang** dari frasa `tiap`/`setiap`/`every`
dan mengembalikan `{ rule, dayOfWeek?, dayOfMonth? }` (`rule` = `daily`/`weekly`/`monthly`)
atau `null` bila tidak ada. `parseDeadline` mengabaikan frasa berulang ini saat menyusun
judul, sehingga `minum vitamin tiap hari jam 8 pagi` menghasilkan judul "Minum vitamin"
tenggat 08:00 dengan `repeat_rule = 'daily'`.

### Konfigurasi persona

Nama bot, daftar sapaan, penutup, dan semua daftar pesan manis (`SEMANGAT`, `KANGEN`,
`CAPE`, `SAYANG`, `GOODNIGHT`) diatur di satu tempat, [config.js](src/config.js):

```js
export const BOT_NAME = 'Si Pengingat Sayang';
export const PANGGILAN = ['sayangggcuuu', 'cantik', 'sayangku', 'cintakucuuu', 'my loveeeee'];
export const PENUTUP = ['Love you more 💕', 'Love you more, sayangku 🥰', /* … */];
export const SEMANGAT = ['Kamu hebat, terus semangat ya! 🌟', /* … min. 30 */];
export const KANGEN = ['Aku juga kangen kamu, sayangku 💕', /* … min. 25 */];
export const CAPE = ['Istirahat dulu ya sayang, aku peluk dari jauh 🥰', /* … min. 20 */];
export const SAYANG = ['Aku juga sayang kamu, cantik 💖', /* … min. 20 */];
export const GOODNIGHT = ['Selamat tidur ya sayangku, mimpi indah 🌙', /* … min. 15 */];

// Pesan semangat pagi otomatis (masa praktik): penerima default, jadwal, batas catch-up,
// dan variasi pesan. Tambahkan JID lain ke PESAN_PAGI_PENERIMA bila ingin lebih dari satu.
export const PESAN_PAGI_PENERIMA = ['100000000000001@lid'];
export const PESAN_PAGI_AKTIF = false;      // sakelar utama pesan pagi (tidak lagi via chat)
export const JAM_PESAN_PAGI = '30 6 * * *'; // tiap hari 06.30 WIB
export const BATAS_TERLAMBAT_JAM = 11;      // lewat jam ini catch-up tidak dikirim
export const SELAMAT_PAGI = ['Selamat pagi sayangkuuuu ☀️ … i lovee u moree, aku sayang kamuu 💕', /* … min. 12 */];

// Pengingat jadwal H-1 (jadwal besok dikirim malam sebelumnya).
export const JAM_PENGINGAT_JADWAL = '0 19 * * *'; // tiap hari 19.00 WIB
export const BATAS_TERLAMBAT_JADWAL_JAM = 23;     // lewat jam ini catch-up pengingat jadwal tidak dikirim
export const JADWAL_KADALUWARSA_HARI = 0;         // 0 = entri mingguan tidak dihapus

// Fitur shift otomatis (pesan pengingat shift per jenis + pola mingguan).
export const SHIFT_PESAN_AKTIF = true;      // sakelar utama seluruh pesan shift & pengisian pola
export const SHIFT_JAM_KIRIM = { pagi: '07:00', siang: '14:00', malam: '21:00', libur: '09:00' };
export const SHIFT_LIBUR_KIRIM = true;      // apakah shift "libur" ikut dikirim & diisi pola
export const SHIFT_CATCHUP_JAM = 3;         // toleransi catch-up setelah jam kirim (jam)
export const SHIFT_POLA_AKTIF = true;       // isi pola 7 hari ke depan otomatis (manual menang)
export const SHIFT_POLA_MINGGUAN = { 1: 'pagi', 2: 'pagi', 3: 'siang', 4: 'malam', 5: 'libur', 6: 'siang', 7: 'libur' };
export const SHIFT_POLA_PENERIMA = ['100000000000002@lid']; // JID bisa berubah bila sesi login direset
export const SHIFT_PAGI = ['… min. 12 variasi', /* … */];
export const SHIFT_SIANG = ['… min. 12 variasi', /* … */];
export const SHIFT_MALAM = ['… min. 12 variasi', /* … */];
export const SHIFT_LIBUR = ['… min. 12 variasi', /* … */];
export const SHIFT_LABEL = { pagi: '🌅 pagi', siang: '☀️ siang', malam: '🌙 malam', libur: '🏖️ libur' };

// Simpan & cari dokumen (folder datar `files/`).
export const FILES_DIR = /* path absolut folder files/ (bisa di-override env FILES_DIR) */;
export const FILE_ALLOWED_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'];
export const FILE_MAX_BYTES = 20 * 1024 * 1024;          // 20 MB per file
export const FILE_MAX_COUNT = 100;                        // maks 100 file per user
export const FILE_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;   // total 1 GB per user
export const FILE_CONFIRM_TTL_MS = 2 * 60 * 1000;         // konfirmasi hapus 2 menit
export const FILE_LIST_TTL_MS = 10 * 60 * 1000;           // daftar terakhir 10 menit
export const FILE_SEARCH_MAX = 10;                        // maks entri daftar saat banyak cocok
```

Ubah nilai di sana untuk mengganti nama bot atau gaya sapaan tanpa menyentuh logika.
Teks balasan di [handler.js](src/handler.js) dan [scheduler.js](src/scheduler.js)
memakai `sapa()` (sapaan acak, selalu muncul di setiap balasan), `pick()` (varian kalimat
acak), dan `penutup()`/`withPenutup()` (kalimat penutup manis acak, ~60% untuk balasan
sukses/pengingat/ringkasan — **tidak** untuk balasan error/tidak paham).

### Tes

```bash
npm test
```

Menjalankan `node --test` untuk seluruh berkas di `test/`: `parser.test.js`
(parseDeadline, parseRepeat, parseSchedule/parseDayName, **parseShift + nearestDateForDay**
— 7 hari + tanggal terdekat, pemisah koma/baris baru, sinonim `sore`=siang & `off`=libur,
singkatan hari, dan baris tak dikenali dilaporkan; pembersihan baris input),
`handler.test.js` (fungsi murni & alur handler: revisi, snooze, multi-baris, dan
pemeriksaan bahwa **setiap template balasan memuat salah satu `PANGGILAN`** serta **tidak
memuat** kata baku `Anda`/`mohon`/`silakan`; **menu super ringkas** — `menu` ≤ 10 baris &
memuat contoh perintah, `menu tugas`, `menu jadwal`, dan `menu file` berjalan (menu jadwal
memuat kata `shift`); **jumlah minimal tiap daftar pesan manis** (`SEMANGAT`/`KANGEN`/`CAPE`/`SAYANG`/
`GOODNIGHT`) tanpa duplikat; tiap perintah manis (`semangat`/`capek`/`kangen`/`i love you`/
`selamat malam`) membalas dari daftar yang benar dan **tidak ulang dua kali berturut-turut**;
serta _"tugas kangen ibu besok jam 8"_ tetap dibuat sebagai **tugas** (bukan KANGEN);
alur **jadwal mingguan** — pesan jadwal multi-baris **tidak** menjadi tugas dan tersimpan di
tabel `schedules`, `jadwal baru` menunggu konfirmasi (`ya` mengganti / `batal` tidak
mengubah / kedaluwarsa 2 menit), `jadwal` + isi menambah ke jadwal lama, `jadwal besok`
& `jadwal senin` menampilkan hari tepat, `jadwal` kosong membalas panduan format,
`hapus jadwal 3` / `hapus jadwal senin` / `reset jadwal` (dengan konfirmasi) hanya
menyentuh data user itu, tampilan bagian `📌 Jadwal tanggal tertentu` (hanya yang belum
lewat) + entri tanpa jam `• Judul`, catatan tanggal sudah lewat saat menyimpan, dan
`pengingat jadwal off`/`on`; alur **stop berulang** —
`stop berulang 2` mengosongkan `repeat_rule` **tanpa** menghapus tugas, tugas tidak
berulang dibalas jujur, dan kata "stop" tidak bentrok dengan intent hapus/selesai;
serta alur **shift** — `isShiftIntent` mengenali pemicu (`shift`, `lihat shift`,
`hapus shift`, `ganti shift …`) dan **bukan** kata lain (`tugas shift malam besok jam 8`
tetap jadi **tugas**, bukan shift; `shifting` bukan intent), alur set/tampil/hapus shift
(hapus butuh konfirmasi `ya`), baris tak dikenali tetap menyimpan yang valid &
dilaporkan manis; ditambah **nomor urut jadwal rapi `1..n`** dan penegasan bahwa perintah
lama `pagi off`/`ringkasan off` **tidak lagi mengubah apa pun**; serta alur **intent file** —
`isFileIntent` mengenali perintah berawalan `file` (`file`, `daftar file`, `cari file …`,
`hapus file 2`, `ganti file …`) tetapi **bukan** saat kata "file" di tengah kalimat, dan
_"tugas kirim file ke dosen besok jam 8"_ tetap dibuat sebagai **tugas**),
`scheduler.test.js` (logika pengingat bertahap `dueStages` + ringkasan pagi
`buildSummaryText`/`shouldSendSummary` + pesan semangat pagi: `shouldSendMorningGreeting`,
`isMorningCatchUpTime`, `pickGreetingIndex`, dan `runMorningGreetingCheck` — termasuk anti
kirim ganda, catch-up jam 09.00 diterima / 12.00 ditolak, serta variasi tidak sama dua hari
berturut-turut; **pengingat jadwal H-1**: `shouldSendScheduleReminder`,
`isScheduleCatchUpTime` (21.00 diterima / 23.30 ditolak), `buildScheduleReminderText`
(kosong→null, urut jam, entri tanpa jam di akhir, memuat `PANGGILAN`, **plus baris shift
besok**), `runScheduleReminderCheck` (menyertakan entri mingguan besok **dan** entri bertanggal
besok), serta kasus dimatikan; dan **fitur shift**: daftar teks `SHIFT_PAGI`/`SHIFT_SIANG`/
`SHIFT_MALAM`/`SHIFT_LIBUR` masing-masing ≥ 12 variasi, tanpa duplikat, memuat kedua kalimat
wajib & teks siang/malam/libur tidak memakai kata "pagi", `shiftSendAllowed`, `shiftSendAt`,
`buildShiftText`, `runShiftCheck` — kirim sekali per tanggal, tidak ganda walau restart,
belum jam kirim tidak dikirim, catch-up < 3 jam diterima / > 3 jam ditolak, shift `libur`
menghormati `SHIFT_LIBUR_KIRIM`, dan `SHIFT_PESAN_AKTIF=false` → tidak kirim; **pola shift
mingguan** `applyShiftPattern` — mengisi 7 hari ke depan dari beberapa hari acuan (termasuk
Minggu & Senin), **tidak menimpa** shift manual, idempoten saat dipanggil dua kali, dan aman
saat penerima kosong / `SHIFT_POLA_AKTIF=false` / pola tidak valid (tanpa error); **anti-ulang
variasi** `pickGreetingIndex` selalu beda dari indeks terakhir, variasi tidak sama dua hari
berturut-turut untuk jenis yang sama, serta indeks tersimpan per user (**tidak bocor** antar
user) — kolom `shift_idx_pagi`/`shift_idx_siang`/`shift_idx_malam`/`shift_idx_libur`),
`database.test.js` (migrasi skema idempoten — dijalankan dua kali —
kolom `remind_h1d`/`remind_h1h`/`repeat_rule`/`done_at`, kolom pesan pagi & pengingat jadwal
di `user_state`, tabel `schedules` (termasuk kolom `specific_date`) + operasi CRUD-nya
(`addSchedule(s)`, `getSchedulesByDay`, `getSchedulesBySpecificDate`, `deletePastSchedules`,
`deleteScheduleById`, `deleteSchedulesByDay`, `replaceAllSchedules` termasuk rollback);
**anti-duplikat jadwal**: `normalizeScheduleTitle`/`scheduleKey`, `addSchedulesDetailed`
(dedupe berulang 3×, duplikat dalam satu pesan), dan `dedupeSchedules`/`dedupeAllSchedules`
idempoten (menyisakan id terkecil); **kadaluwarsa** `JADWAL_KADALUWARSA_HARI = 0` (mingguan
tidak dihapus) + `cleanupExpiredSchedules` idempoten + nomor urut `1..n`; **shift**: tabel
`shifts` + migrasi ganda, `upsertShift` menimpa jenis, isolasi antar user,
`markShiftSent`/`deleteShiftByDate`/`deleteAllShifts`/`deletePastShifts`/`getUsersWithShifts`;
status efektif pesan pagi selalu ON (kolom `morning_greeting` tidak lagi dibaca),
`scheduleReminderEnabled` NULL/1→ON & 0→OFF, dan `clearRepeatRule` — `repeat_rule` jadi
NULL namun tugas **tetap ada**; ditambah tabel `files` + migrasi ganda, CRUD dokumen
(`insertFileRecord` transaksional, `getFilesByUser`/`getFileById`/`findFileByName`,
`countFiles`/`totalFileBytes`, `renameFile`/`deleteFileById`), dan isolasi data antar user),
`file.test.js` (fitur dokumen memakai **folder sementara** & pengunduh/pengirim palsu, tanpa
jaringan: simpan dengan caption/tanpa caption/menimpa, tolak gambar/video/audio/stiker &
ekstensi tak diizinkan & > 20 MB (tanpa mengunduh) & > 100 file & total > 1 GB, gagal
unduh/tulis tidak meninggalkan baris DB + rollback transaksi, cari 1/banyak/0 cocok lalu
`file 2`, `daftar file`, hapus `ya`/`batal`/kedaluwarsa & `hapus file <nama>`, `ganti file …`,
baris yatim dibersihkan, isolasi antar user, dan nama disk `<id>.<ext>` tanpa input user),
dan `time.test.js` (helper waktu: `isPast`,
`nextRepeatDate` termasuk tanggal 31 di bulan pendek, `computeStreak`).

Seluruh berkas berjumlah **238 tes** (`node --test`), semuanya **lolos** tanpa kegagalan.

> Tes pesan pagi bersifat **hermetik**: sebelum menjalankan `runMorningGreetingCheck`,
> penerima default dimatikan sementara lalu datanya dipulihkan seperti semula, sehingga
> tes tidak mengubah status/data nyata di `database.sqlite`.

## 9. Asumsi

Hal yang tidak diatur eksplisit di spesifikasi dipilih dengan opsi paling sederhana:

1. **Zona waktu** default `Asia/Jakarta` dipusatkan di [time.js](src/utils/time.js) dan
   dipakai di seluruh aplikasi. Waktu disimpan sebagai string `YYYY-MM-DD HH:mm` WIB.
2. **Jika jam tidak disebut** → default **23:59**.
3. **Jika tahun tidak disebut** → pakai **tahun berjalan dari waktu sistem (WIB)**.
   Tanggal eksplisit tanpa tahun yang **sudah lewat** tetap dianggap lewat dan
   **ditolak** (tidak otomatis loncat ke tahun depan).
4. **Tanggal relatif & nama hari** (mis. "besok", "senin") diarahkan **ke depan**
   (`forwardDate: true`) sehingga "senin" berarti Senin berikutnya, bukan yang sudah lewat.
5. **Pencocokan tugas** (untuk Selesai/Hapus) memakai **substring dua arah** dan
   case-insensitive: kata kunci boleh bagian dari judul atau sebaliknya. Kata pemicu
   intent & tugas (`tugas`, `pr`, `dl`, `deadline`) dibuang dari kata kunci lebih dulu,
   sehingga `tugas ipa selesai` cocok dengan judul "Ipa". Bila ada **lebih dari satu**
   tugas cocok, bot menampilkan daftarnya **beserta nomor** dan meminta kamu memilih
   (`hapus [nomor]`) atau memakai `hapus semua [kata kunci]`.
6. **Selesai** hanya mencari di tugas **aktif**; **Hapus** mencari di tugas **aktif maupun
   selesai**.
7. **"jam 12 malam"** diperlakukan sebagai **12 PM** mengikuti aturan spesifikasi
   ("malam jam 12 ke bawah = PM"), meski secara harfiah berarti tengah malam.
8. **Self-chat**: pesan `fromMe` hanya diproses bila `remoteJid` adalah nomor bot sendiri
   (chat dengan diri sendiri). Pesan `fromMe` ke orang lain diabaikan. Balasan bot dicatat
   agar tidak memicu handler lagi (mencegah loop).
9. **Grup & status broadcast diabaikan** sepenuhnya (`@g.us`, `status@broadcast`).
10. **`created_at`** memakai `DEFAULT CURRENT_TIMESTAMP` (tersimpan UTC); kolom ini tidak
    pernah dipakai untuk perbandingan waktu.
11. **Bila tahun ditulis eksplisit** (mis. `20 november 2027`), tahun tersebut dipakai apa
    adanya.
12. **Scheduler** menandai penanda tahap (`is_reminded`/`remind_h1d`/`remind_h1h`) **hanya
    setelah** pesan sukses terkirim. Jika gagal, tugas dibiarkan `0` dan dicoba lagi pada
    menit berikutnya; satu tugas gagal tidak menghentikan tugas lain.

### Asumsi tambahan (fitur baru)

13. **Input multi-baris**: pesan dipisah per `\n`; baris kosong diabaikan. Tiap baris
    diparse sendiri (judul & waktunya masing-masing). Hasilnya dibalas dalam **satu pesan
    ringkasan**. Bila ada baris gagal (tanpa waktu, waktu sudah lewat, judul kosong),
    baris valid tetap disimpan dan baris gagal dilaporkan di akhir balasan. Bila **tidak ada**
    satu pun baris valid, pesan diperlakukan sebagai pesan biasa (bukan error per baris).
14. **Batas baris**: maksimal **20 baris** diproses; sisanya diabaikan dengan pemberitahuan.
15. **Fallback tanpa kata pemicu**: bila teks (≤ 150 karakter) mengandung tanggal/waktu yang
    valid dan tidak ditangkap intent lain, teks dianggap tugas. Baris **> 150 karakter tanpa**
    kata pemicu **tidak** dianggap tugas (mencegah teks tempelan tak sengaja).
16. **Batas panjang judul**: judul **> 80 karakter tetap disimpan penuh**, tetapi saat
    ditampilkan (daftar/konfirmasi) dipotong menjadi **60 karakter + "…"**.
17. **Nomor tugas** selalu mengacu ke **daftar aktif terbaru** (urut `remind_at` ASC,
    penomoran global, dihitung ulang tiap perintah). Tugas lewat tenggat yang belum selesai
    tetap muncul di daftar aktif dengan ikon ⚠️ dan label "(terlewat)".
18. **Konfirmasi hapus**: `hapus semua` dan penghapusan > 3 tugas sekaligus meminta
    konfirmasi (`ya`/`batal`), disimpan **di memori** per `user_jid` dan **kedaluwarsa 2
    menit**. `selesai semua` **tidak** perlu konfirmasi. Menandai selesai juga menyetel
    `is_reminded = 1`.
19. **`tugas selesai` / `list selesai` / `riwayat tugas`** menampilkan **10 tugas selesai
    terakhir** (paling baru di atas) dengan ikon ✅. `hapus yang sudah selesai` /
    `bersihkan riwayat` menghapus seluruh tugas berstatus selesai.
20. **Revisi** hanya berlaku bila pesan **diawali** kata pemicu revisi (agar "ganti"
    tidak bentrok dengan intent lain). Bila hanya tanggal disebut, jam lama dipertahankan;
    bila hanya jam disebut, tanggal lama dipertahankan; bila keduanya tidak ada dan bukan
    ubah judul, bot meminta waktu baru. Waktu baru yang sudah lewat **ditolak**.
21. **Pembersihan awal baris** (bullet/penomoran/emoji/zero-width) dilakukan sebelum
    parsing & sebelum judul dibentuk; koma dan `&` **tidak** dihapus dari judul.
22. **Baris yang hanya berisi kata pemicu** (mis. `Tugas` atau `Tugas:` sebelum daftar
    bullet) **dilewati diam-diam** — tidak dilaporkan gagal dan tidak dihitung tugas. Bila
    baris **pertama** hanya kata pemicu, seluruh baris berikutnya dianggap tugas meski tanpa
    pemicu sendiri (asal punya waktu).
23. **`list tugas`** yang berisi lebih dari 1 baris atau lebih dari 6 kata dianggap **chat
    biasa**, bukan perintah lihat daftar.
24. **Pengingat bertahap** (H-1 hari & 1 jam sebelum): penanda tahap diset `1` **hanya
    setelah** pesan sukses terkirim. Tugas yang dibuat kurang dari 24 jam / 1 jam sebelum
    tenggat menandai tahap terkait langsung agar tidak memicu pengingat yang sudah basi.
    Pengingat utama saat tenggat tiba tetap seperti semula.
25. **Snooze** dihitung **dari waktu sekarang** (bukan dari tenggat lama), lalu
    `is_reminded` direset `0` dan `remind_h1d`/`remind_h1h` diset `1` (jendela lama sudah
    lewat). Tanpa nomor, sasaran = **tugas terakhir yang pengingatnya baru dikirim** ke
    user tersebut (disimpan di memori `Map` per `user_jid`, hilang saat bot restart);
    bila kosong, bot meminta nomor tugas.
26. **Tugas berulang**: hanya **satu kejadian aktif** per judul+aturan pada satu waktu
    (kejadian berikutnya dicek dulu agar tidak menumpuk). Kejadian berikutnya dibuat saat
    tugas **selesai** atau **pengingat utamanya terkirim** (tahap `main`). `hapus` mematikan
    `repeat_rule` tanpa membuat kejadian berikutnya. Bulanan tgl 29–31 memakai **hari
    terakhir** bulan tujuan bila tanggalnya tidak ada.
27. **Ringkasan pagi**: dikirim ke tiap user yang punya tugas aktif pada jam 07.00 WIB
    (dan catch-up bila bot hidup antara 07.00–11.00). **Tidak** dikirim bila tidak ada tugas
    sama sekali atau bila tanggal kirim terakhir sudah sama dengan hari ini (`last_summary_date`).
    Status **selalu ON** — kolom `summary_enabled` **tidak lagi dibaca**, perintah
    `ringkasan on`/`ringkasan off` **sudah dihapus**.
28. **Streak** = jumlah hari berturut-turut (mundur dari **hari ini atau kemarin**) yang
    punya minimal 1 tugas selesai (`done_at`). Pengingat streak (`🔥 Streak N Hari…`) hanya
    muncul bila streak ≥ 2. Statistik "minggu ini" memakai awal minggu **Senin** (WIB).
29. **`done_at`** diisi waktu WIB saat `is_done` berubah menjadi `1` (baik lewat `selesai`
    per tugas maupun `selesai semua`).
30. **Pesan manis** dicek **setelah** semua intent tugas/jadwal dan sebelum fallback "tidak
    paham", dengan urutan GOODNIGHT → SAYANG → CAPE → KANGEN → SEMANGAT. Tiap kelompok cocok
    bila pesan **persis** sama atau **≤ 3 kata** & memuat kata kunci: `selamat malam`/`good
    night`/`met bobo`/`tidur dulu` → `GOODNIGHT`; `i love you`/`love you`/`sayang`/`cinta`
    (pesan pendek) → `SAYANG`; `capek`/`lelah`/`cape`/`ngantuk`/`stres` → `CAPE`; `kangen`/`miss
    you`/`rindu` → `KANGEN`; `semangat`/`semangatin aku` → `SEMANGAT`.
31. **Pesan semangat pagi otomatis**: cron **terpisah** dari ringkasan (jam 06.30 WIB) dengan
    penanda tanggal sendiri (`last_greeting_date`), sehingga keduanya tidak saling
    memengaruhi. Status **selalu ON** selama `PESAN_PAGI_AKTIF = true` di `config.js`
    (kolom `morning_greeting` **tidak lagi dibaca**; perintah `pagi on`/`pagi off` **sudah
    dihapus**; kolom lama dibiarkan di DB agar data aman). Pesan ditandai terkirim **hanya
    setelah** sukses (gagal / koneksi putus → dicoba lagi), jadi tidak terkirim dua kali
    sehari walau bot restart. Variasi diacak tetapi **dijamin berbeda** dari hari sebelumnya
    (`last_greeting_idx`), dengan jeda acak 1–3 detik antar penerima.
32. **Catch-up pesan pagi**: dijalankan saat koneksi `open` dan saat scheduler mulai, serta
    diperiksa ulang pada siklus tiap menit (sehingga reconnect sebelum jam 11 WIB tetap
    terkirim) — dengan syarat sudah lewat jam kirim (06.30 WIB), belum terkirim hari itu,
    dan belum lewat `BATAS_TERLAMBAT_JAM` (11 WIB). Setelah jam 11 WIB, catch-up dilewati.
    Sebuah pengunci (`isMorningRunning`) mencegah pengiriman ganda bila cron 06.30 dan
    catch-up berjalan bersamaan.
33. **Baris `user_state`** untuk setiap JID di `PESAN_PAGI_PENERIMA` dibuat otomatis (upsert
    `ON CONFLICT DO NOTHING`) sehingga tidak menimpa data yang sudah ada.
34. **Bahasa Indonesia**: seluruh balasan memakai gaya santai & hangat (tanpa bahasa baku
    seperti `Anda`/`mohon`/`silakan`/`berhasil dicatat`/`tidak ditemukan`) dan **selalu** memuat
    minimal satu kata panggilan dari `PANGGILAN`, termasuk balasan jadwal mingguan, stop
    berulang, error, dan penolakan. **Pengecualian**: teks ringkasan tugas 07.00 dan teks
    ucapan pagi (`SELAMAT_PAGI`) **tidak diubah** dari bentuk lamanya.
35. **Jadwal mingguan** disimpan di tabel `schedules` (`user_jid`, `day_of_week` 1=Senin…7=Minggu,
    `start_time` (boleh `''` = tanpa jam), `end_time`, `title`, `location`, dan
    `specific_date TEXT` nullable untuk jadwal sekali jalan), **terpisah** dari tabel `tasks`.
    Setiap jadwal dicocokkan per hari; urutan tampilan **hari lalu jam mulai** (entri tanpa jam
    di paling akhir).
36. **Parsing jadwal bebas (format bebas, tidak pernah menolak)**: baris dianggap **header hari**
    bila setelah dibersihkan dari markup (`*`, `_`, `~`), bullet, titik dua, dan karakter tak
    terlihat, diawali nama hari (lengkap/singkatan: senin/sen, selasa/sel, rabu/rab, kamis/kam,
    jumat/jum, sabtu/sab, minggu/min; besar/kecil) dan sisanya hanya pola tanggal/penjelas
    (mis. `SENIN`, `Senin:`, `hari senin`, `Senin (16/11)`, `Selasa 17 nov`). Baris dengan nama
    hari **tetapi lebih dari 6 kata** setelah dibersihkan **bukan** header. Setiap baris non-kosong
    di bawah header menjadi **satu entri valid** (judul kosong setelah pembersihan dilewati
    diam-diam); baris hanya kata `jadwal` dilewati diam-diam. Entri **tanpa jam** disimpan dengan
    `start_time = ''`. Pola jam dicari **di mana pun** dalam baris (`07.00-08.30`, `10.15 - 11.55`,
    `7:30`, `jam 7`, `pukul 8`); rentang → start+end, `HH.mm - selesai/s.d. selesai` → start saja,
    dan pola jam dihilangkan dari judul (sisa teks termasuk isi kurung tetap judul). Angka seperti
    `klompok 8`, `pertemuan 4`, `kel 5&6` **bukan** jam.
37. **Jadwal tanggal tertentu (`specific_date`)**: header hari bertanggal lengkap (hari + tanggal +
    bulan, tahun opsional = tahun berjalan) disimpan sebagai `specific_date` (`YYYY-MM-DD`) untuk
    semua entri di bawahnya → dianggap **sekali jalan**. Tanpa tanggal = mingguan berulang. Entri
    bertanggal ditampilkan di bagian terpisah `📌 Jadwal tanggal tertentu` (hanya yang belum lewat);
    entri yang sudah lewat tidak tampil dan **dibersihkan otomatis** oleh scheduler lewat
    `cleanupExpiredSchedules` (cron 00.05 + saat start + siklus tiap menit). Kolom `specific_date`
    ditambah lewat migrasi aman (`PRAGMA table_info` + `ALTER TABLE` bila belum ada) sehingga
    **data lama aman**.
38. **Baris sebelum header pertama**: bila pesan punya setidaknya satu header hari, baris kata
    `jadwal` diabaikan diam-diam; baris lain sebelum header **dilaporkan** sebagai tidak dicatat
    (masuk daftar baris gagal). Bila pesan **tidak** punya header sama sekali, perilaku fallback
    jadwal (panduan/tambah) yang berlaku.
39. **`jadwal` tanpa isi** (dan tanpa hari) pada user tanpa jadwal membalas **panduan format**.
    `jadwal` + isi **menambah** ke jadwal lama, sedang `jadwal baru` + isi **mengganti seluruh**
    jadwal. `jadwal besok`/`jadwal [nama hari]` menampilkan tepat hari tersebut. Balasan setelah
    menyimpan memuat ringkasan per hari + jumlah; bila ada entri bertanggal yang **sudah lewat**
    ditambahkan catatan manis ("beberapa tanggal sudah lewat, aku lewati ya"). Tampilan `jadwal`
    mingguan memuat entri berulang per hari **dan** bagian `📌 Jadwal tanggal tertentu` (hanya yang
    belum lewat). Judul panjang dipotong **80 karakter + "…"** saat tampil (tetap disimpan penuh);
    pesan hasil **> 3500 karakter** dipecah otomatis (`sendLong`).
40. **Konfirmasi aksi jadwal**: `jadwal baru` (bila sudah punya jadwal), `hapus jadwal [hari]`,
    dan `reset jadwal` meminta konfirmasi `ya`/`batal`. Konfirmasi **kedaluwarsa setelah 2 menit**
    (`CONFIRM_TTL_MS`); setelah kedaluwarsa balasan `ya`/`batal` dianggap pesan baru. Konfirmasi
    disimpan di memori (hilang saat restart) dan per operasi hanya menyentuh data user itu.
41. **Pengingat jadwal H-1** dikirim tiap hari **jam 19.00 WIB** (`JAM_PENGINGAT_JADWAL`) berisi
    jadwal **besok**: entri **mingguan hari besok** (`getSchedulesByDay`) **dan** entri bertanggal
    `specific_date = besok` (`getSchedulesBySpecificDate`), termasuk entri **tanpa jam** (tampil
    `• Judul`, diurutkan setelah entri berjam). Bila besok juga ada **shift**, ditambahkan baris
    `Besok shift <jenis> ya …`. Status efektif: `schedule_reminder = 1` → ON,
    `0` → OFF, `NULL` → **ON** (default menyala). Bisa diubah dengan `pengingat jadwal on`/`off`.
    Pengingat ditandai terkirim hanya setelah sukses lewat `last_schedule_reminder_date`
    (satu kali per hari). **Catch-up** dijalankan saat koneksi `open`/scheduler mulai/siklus
    tiap menit dengan syarat sudah lewat jam kirim, belum terkirim hari itu, dan belum lewat
    `BATAS_TERLAMBAT_JADWAL_JAM` (23 WIB); besok tanpa jadwal → tidak dikirim. Siklus tiap menit
    juga menjalankan `cleanupExpiredSchedules` untuk membersihkan entri bertanggal yang sudah lewat.
42. **Stop berulang** (`stop berulang 2` / `stop ulang [nomor|nama]`) mengosongkan `repeat_rule`
    (`clearRepeatRule`) sehingga tugas **tetap ada** sebagai tugas biasa (tidak dihapus dan
    tidak membuat kejadian berikutnya). Bila tugas yang dituju **tidak berulang**, bot
    menjawab jujur bahwa tugas itu memang tidak berulang. Kata "stop" **tidak** dipetakan ke
    intent hapus/selesai, sehingga tidak bentrok.
43. **Prioritas intent** berurutan: konfirmasi tertunda (tugas/jadwal/shift/**file**) → multi-baris
    → bantuan/menu → **file** → shift → jadwal → stop berulang → riwayat → daftar → tunda →
    revisi → hapus → selesai → tambah (termasuk fallback waktu) → statistik → pesan manis →
    fallback. Intent file, shift, & jadwal didahulukan sehingga pesan jadwal/shift **tidak** ikut
    tercatat sebagai tugas dan `hapus file 2` tidak bentrok dengan hapus tugas; perintah
    `ringkasan on/off` dan `pagi on/off` **sudah dihapus** (keduanya selalu ON).
44. **Menu super ringkas**: `menu`/`bantuan`/`help` membalas **satu** pesan singkat (maks 10
    baris) berisi contoh perintah. Sub-menu `menu tugas`, `menu jadwal`, dan `menu file` mencakup
    panduan lengkap (menu tugas: tambah/multi-baris/list/selesai/hapus/revisi/tunda/berulang/stop
    berulang/riwayat/statistik; menu jadwal: lihat/ganti/hapus/reset + contoh isi
    `senin shift pagi, selasa 07.00 anatomi`; menu file: simpan/cari/daftar/ambil/ganti
    nama/hapus). Status `pagi on/off` dan `ringkasan on/off`
    **tidak** muncul di menu karena perintahnya sudah tidak ada. Sub-menu diprioritaskan sebelum
    `menu` biasa; pesan hasil lebih dari **3500 karakter** tetap dipecah via `sendLong`.
45. **Balasan manis anti-ulang**: daftar `SEMANGAT` (min. 30), `KANGEN` (min. 25), `CAPE` (min.
    20), `SAYANG` (min. 20), `GOODNIGHT` (min. 15) dipilih acak memakai memori `lastSweetReply`
    (`Map` per `user_jid`+jenis) sehingga balasan **tidak sama** dengan balasan terakhir untuk
    user itu; Map ini hilang saat bot restart (tidak disimpan ke DB, data lama tetap utuh).
    Pengingat deadline dan balasan "selesai" tetap menyertakan satu kalimat dari `SEMANGAT`.
46. **Persona & variasi**: setiap balasan memuat satu panggilan acak dari `PANGGILAN`
    (`sayangggcuuu`, `cantik`, `sayangku`, `cintakucuuu`, `my loveeeee`) plus emoji manis.
    `SELAMAT_PAGI` dan ringkasan 07.00 **tidak diubah**. Teks error/penolakan tetap lembut
    (tidak menyalahkan) dan tetap memuat panggilan.
47. **Anti-duplikat jadwal**: kunci duplikat = `user_jid` + hari/`specific_date` + `start_time`
    + **judul ternormalisasi** (`normalizeScheduleTitle`: huruf kecil, bullet/markup dibuang,
    spasi dirapikan). `addSchedulesDetailed` mengembalikan `{added, skipped, entries}` — entri
    yang kuncinya sudah ada (di DB **atau** di pesan yang sama) **dilewati** dan jumlahnya
    dilaporkan ke user. `addSchedules` tetap ada sebagai pembungkus `.added` (kompatibilitas).
    `dedupeSchedules(userJid)`/`dedupeAllSchedules()` merapikan data lama **idempoten** dengan
    menyisakan baris ber-`id` **terkecil** per kunci, dijalankan otomatis **saat start**.
48. **Kadaluwarsa jadwal**: entri `specific_date` yang sudah lewat dibuang `cleanupExpiredSchedules`
    (cron 00.05 WIB + saat start + siklus tiap menit, **tanpa** mengirim pesan). Retensi entri
    mingguan mengikuti `JADWAL_KADALUWARSA_HARI` (`config.js`); nilai `0` (default) = entri
    mingguan **tidak** dihapus. Operasi ini idempoten (dijalankan ulang tidak mengubah apa pun).
49. **Nomor urut jadwal tanpa loncat**: penomoran pada tampilan dihitung ulang `1..n` tiap kali
    ditampilkan, sehingga tidak ada nomor bolong setelah entri dihapus.
50. **Fitur shift otomatis**: satu shift per hari per user (tabel `shifts`,
    `UNIQUE(user_jid, shift_date)`); `upsertShift` **menimpa** jenis bila tanggal sama. Jenis:
    `pagi`/`siang`/`malam`/`libur` (sinonim `sore`=siang, `off`=libur). Input bebas per hari
    (`shift senin pagi, selasa siang`); hari tanpa jenis dilaporkan sebagai baris belum kepegang
    tanpa menyimpan. Perintah: tampil (`shift`/`lihat shift`/`shift hari ini`/`shift besok`),
    ganti (`ganti|ubah shift <hari> <jenis>`), dan hapus semua (`hapus|reset|bersihkan shift` —
    konfirmasi `ya`/`batal`, kedaluwarsa 2 menit). Pesan otomatis dikirim tiap menit pada/setelah
    `SHIFT_JAM_KIRIM[type]` (pagi 07.00, siang 14.00, malam 21.00, libur 09.00 WIB), **sekali per
    user per tanggal** (`last_sent_date`, ditandai hanya setelah sukses). **Catch-up**: bila bot
    baru hidup setelah jam kirim tetapi belum lewat `SHIFT_CATCHUP_JAM` (default 3 jam) pesan
    tetap dikirim; lewat itu dilewati. Sakelar: `SHIFT_PESAN_AKTIF` (semua shift) dan
    `SHIFT_LIBUR_KIRIM` (khusus jenis `libur`). Teks `SHIFT_PAGI`/`SHIFT_SIANG`/`SHIFT_MALAM`/
    `SHIFT_LIBUR` masing-masing ≥ 10 variasi acak & memuat `PANGGILAN`; teks siang/malam/libur
    **tidak** memakai sapaan pagi. Shift yang tanggalnya sudah lewat dibuang `deletePastShifts`
    (cron 00.05 + saat start, tanpa pesan).
51. **Simpan & cari dokumen**: berkas disimpan di folder datar `files/` (`FILES_DIR` di
    `config.js`, dibuat otomatis, diabaikan git), nama di disk `<id>.<ext>` dari id database —
    **bukan** input user (aman path traversal). Baris DB + tulis file atomik lewat
    `insertFileRecord` (`db.transaction`): gagal menulis → baris di-rollback; unduh/tulis gagal
    dibalas lembut tanpa meninggalkan baris yatim. Nama logis dari caption `simpan|file <nama>`
    atau (tanpa caption) nama file asli tanpa ekstensi; nama sama milik user sama **menimpa**
    (file lama dihapus). Batas: 20 MB/file (dicek `fileLength` **sebelum** unduh), 100 file/user,
    total 1 GB; hanya dokumen (gambar/video/audio/stiker ditolak manis); ekstensi yang diizinkan
    `FILE_ALLOWED_EXT`.
52. **Intent file**: diawali kata utuh `file` (atau `daftar file`/`list file`/`cari file`/
    `hapus file`/`ganti file`), dicek **setelah** bantuan/menu dan **sebelum** jadwal/shift/
    daftar/hapus/selesai/revisi/tambah, sehingga `hapus file 2` tidak bentrok dengan intent
    hapus tugas. Kata "file" **di tengah** kalimat tidak memicu intent
    (`tugas kirim file ke dosen besok jam 8` tetap **tugas**). Hasil: 1 cocok → kirim dokumen;
    banyak → daftar bernomor (maks `FILE_SEARCH_MAX`) + `file [nomor]`; 0 → saran `daftar file`.
    `file <nomor>` memakai daftar terakhir tampil (memori `Map` per user, kedaluwarsa
    `FILE_LIST_TTL_MS` = 10 menit; kosong → urutan `daftar file`). `hapus file …` minta
    konfirmasi `ya`/`batal` (kedaluwarsa `FILE_CONFIRM_TTL_MS` = 2 menit) lalu hapus DB + disk.
    File hilang di disk → balas lembut + bersihkan baris yatim.
53. **Menu file**: `menu file` (+ contoh `📎 file lp keperawatan` di menu ringkas) memandu
    simpan/cari/daftar/ambil/ganti nama/hapus dokumen. `sendDocument` & `downloadMedia` bisa
    diinjeksi ke `attachMessageHandler` (default dibangun dari `sock`) sehingga pengujian
    berjalan tanpa jaringan.

## 10. Troubleshooting

| Masalah | Solusi |
|---|---|
| Gagal build `better-sqlite3` | Install build tools (lihat bagian 4), lalu `npm rebuild better-sqlite3`. |
| QR tidak muncul / susah discan | Log Baileys di-set `silent`, QR dicetak via `qrcode-terminal`. Perbesar terminal. |
| Koneksi terputus terus | Bot auto-reconnect (delay 3 detik). Jika logout (`401`), hapus folder `auth_info_baileys/` lalu jalankan ulang untuk scan QR baru. |
| Waktu meleset | Pastikan pengaturan zona waktu server benar; aplikasi memakai WIB. |
