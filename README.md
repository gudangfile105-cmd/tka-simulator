# TKA SIMULATOR v2

Aplikasi ujian sekolah berbasis web — **SD Negeri Talang** — siap
di-deploy ke Vercel. Dibangun dengan **Next.js (App Router) + TypeScript +
PostgreSQL**. Semua data tersimpan di Postgres lewat `DATABASE_URL`; tidak ada
penyimpanan file lokal dan tidak ada kode khusus Muse.

## Fitur

- **Login**: admin dan guru dengan username/kata sandi; **siswa dengan
  nama + kelas** (otomatis tercatat di daftar siswa kelas itu, tanpa
  NIS/kata sandi). Layar masuk **tidak menampilkan** contoh kredensial
  apa pun.
- **Judul aplikasi bisa diubah admin**: di Data Sekolah & Pengguna →
  Profil Sekolah ada kolom **Judul Aplikasi** (bawaan "TKA SIMULATOR").
  Setelah disimpan, judul baru langsung tampil di halaman login dan di
  semua halaman pengguna (sidebar) tanpa deploy ulang. Nama Sekolah yang
  diubah di profil yang sama juga langsung tampil sebagai subjudul di
  Beranda & Ringkasan. Judul di tab browser tetap "TKA SIMULATOR"
  (metadata statis) — yang berubah adalah judul yang terlihat di halaman.
- **Pengunci percobaan login (admin & guru)**: 5 kali kata sandi salah
  berturut-turut mengunci akun itu 15 menit (pesan "coba lagi dalam X
  menit"), lalu terbuka sendiri; login yang berhasil mereset hitungan
  ke 0. Diaktifkan dengan `kunci-login-admin-guru.sql` di database
  aktif — bila SQL belum dijalankan, login tetap jalan seperti biasa
  tanpa pengunci (tidak ada yang rusak). Kunci ini yang membuat kata
  sandi admin 6 angka aman dari tebakan berulang: 5 percobaan per
  15 menit berarti 1 juta kemungkinan butuh puluhan tahun.
- **Admin**: Beranda & Ringkasan; Data Sekolah & Pengguna; Data Siswa & Kartu
  Ujian; Bank Soal & Multimedia; Jadwal, Sesi & Token; Live Monitoring &
  Anti-Kecurangan; Penilaian, Analisis & Leger; Sinkronisasi Offline JSON.
- **Guru**: hanya melihat siswa, monitoring, hasil/leger, dan hitungan
  dashboard dari **kelas yang diampu**. Siswa hanya melihat ujian kelasnya
  sendiri. Admin melihat semua kelas. Di akun guru, menu sidebar tampil
  tanpa nomor urut ("Data Siswa & Kartu Ujian", bukan "2. Data Siswa…").
- **Guru mengelola siswa kelasnya**: di Data Siswa & Kartu Ujian, guru
  bisa menambah siswa, mengubah data siswa, menyimpan, dan
  mengaktifkan/menonaktifkan akun siswa — semuanya terbatas pada kelas
  yang diampunya (server menolak kelas lain; hapus siswa tetap admin
  saja). Tombol Nonaktifkan hanya aktif bila siswa sudah pernah login
  (sudah punya akun); siswa yang belum pernah login tidak bisa dikunci.
  Judul dan nama sekolah di halaman login rata tengah. Di bawah tombol
  "Masuk Ujian" tertulis `sdntalang@2026/2027` (rata tengah).
- **Login siswa anti-duplikat**: pencocokan nama + kelas mengabaikan
  awalan "Kelas " ("V" cocok dengan "Kelas V"), dan daftar kelas yang
  dikenal dibuang ejaan gandanya (ejaan data siswa didahulukan) — siswa
  yang sudah terdaftar selalu masuk ke baris yang sama, tidak membuat
  baris baru. Baris ganda yang sudah terlanjur ada digabung dengan
  `bersihkan-duplikat-siswa.sql` (nilai ujian dan akun dipindah ke baris
  yang dipertahankan, ejaan kelas diseragamkan tanpa awalan).
- **Generate AI 40 soal kini benar-benar pulang 40**: potongan
  diperkecil jadi 5 soal per panggilan, batas token keluaran naik ke
  8192, potongan yang kembali kurang dari yang diminta dikejar sekali
  lagi (duplikat dibuang), jawaban JSON yang terpotong dipulihkan
  soal-soal lengkapnya, dan kalau tetap kurang, tampil peringatan
  dengan angka pastinya ("hanya X dari Y soal"). Sebelumnya model
  kadang mengembalikan array valid tapi kurang dari yang diminta
  tanpa error, dan hasilnya diterima begitu saja — minta 40 pulang 20.
- **Generate berjalan berurutan, bukan paralel** (perbaikan 2026-12-10,
  laporan live: PG 6/16, MCMA 1/6, PGK Kategori gagal 429): 6 potongan
  yang ditembakkan serentak langsung menghabiskan kuota gratis Gemini.
  Kini satu panggilan Gemini pada satu waktu, jeda 3 detik antar
  panggilan; tiap potongan diulang sampai 3 kali dengan backoff panjang
  untuk 429 (15/30/60 detik). Bila satu generate 30 soal tidak muat
  dalam batas waktu serverless, draf yang sudah ada dikembalikan
  beserta jumlah yang masih kurang per jenis, dan guru bisa klik
  **"Lanjutkan Sisa"** — hanya membuat soal yang kurang, tanpa
  mengulang soal yang sudah ada. UI tidak pernah mengklaim 30 bila
  yang dibuat hanya 7. Jujur: bila kuota gratis Gemini memang sudah
  habis, kode tidak bisa memulihkannya — harus tunggu kuota pulih
  atau pakai kunci API lain.
- **Simbol matematika yang benar**: pecahan memakai garis per asli
  `\frac{a}{b}` (pembilang di atas garis, penyebut di bawah), BUKAN
  garis miring "1/2"; perkalian ×, pembagian ÷, pengurangan −. Prompt
  AI mewajibkan simbol ini; bila AI tetap menulis "1/2", sistem
  menormalisasinya menjadi `\frac{1}{2}` saat draf divalidasi/disimpan
  (tanggal dan URL tidak diubah). Pecahan dirender bertingkat di editor
  draf, daftar Bank Soal, pemain ujian, dan analisis butir soal.
  Perbaikan 2026-12-10: di JSON, "\f" adalah form-feed, jadi "\frac"
  dari Gemini sempat berubah menjadi ▲rac — parser JSON kini melindungi
  perintah LaTeX (dan prompt meminta pecahan ditulis "\\frac" ganda),
  dan teks lama yang sudah rusak diperbaiki otomatis saat ditampilkan.
- **Unduh Leger CSV rapi di Excel Indonesia**: file memakai pemisah
  ";" (bukan ",") + BOM UTF-8, supaya dibuka langsung terbelah jadi
  7 kolom di Excel/LibreOffice Indonesia; tanggal selesai tanpa koma
  ("7/12/2026 20.20.57"). Sebelumnya berkoma sehingga semua isi
  menumpuk di kolom A.
- **Satu kali pengerjaan per paket ujian**: siswa yang sudah
  menyelesaikan suatu paket (di jadwal mana pun) tidak bisa mengulang —
  masuk dengan token yang sama menampilkan layar "Ujian Sudah Selesai"
  beserta nilainya, dan daftar "Jadwal Ujian Kelas Saya" menandai paket
  yang sudah selesai. Siswa yang belum selesai tetap bisa melanjutkan
  attempt yang sama (jawaban tersimpan ikut terbawa). Kirim jawaban
  ganda (dua tab/klik) tidak menghitung ulang nilai. Database punya
  pelapis: indeks unik `idx_attempts_one_finished` (satu nilai selesai
  per siswa per jadwal).
- **Penugasan kelas guru**: admin mencentang kelas per akun guru (di form
  Tambah Petugas maupun di bagian Penugasan Kelas Guru). Di form Tambah
  Petugas, saat peran = Guru, muncul bagian **Kelas yang Diampu** (centang
  kelas yang ada + input kelas baru); tombol Simpan nonaktif sampai minimal
  satu kelas dipilih.
- **Satukan / Ganti Nama Kelas** (admin saja): mengganti satu nama rombel ke
  nama lain di data siswa, penugasan guru, dan jadwal sekaligus, dengan
  konfirmasi yang menampilkan jumlah siswa dan penugasan yang terdampak.
- **Bank soal per pemilik & per sekolah (v2)**: 1 guru = 1 sekolah (Kelas VI,
  ~38 sekolah). Paket yang dibuat guru hanya terlihat oleh guru itu dan admin
  — tersembunyi dari daftar Bank Soal, pemilih paket di Jadwal, Analisis Butir
  Soal, dan hitungan dashboard guru lain; server menolak guru lain yang mencoba
  membaca, mengubah, atau menghapusnya, termasuk guru sekolah lain. Paket
  buatan admin adalah **Paket bersama**: terlihat semua guru di sekolah yang
  sama dan bisa dipakai untuk jadwal, tetapi hanya admin yang dapat
  mengubahnya. Label pemilik: “Paket saya” / “Paket bersama • Admin” /
  “Milik \<nama guru\>”. Kepemilikan ikut terbawa pada ekspor/impor JSON.
- **Siswa**: masuk dengan nama + kelas (data otomatis tercatat; bila nama
  dan kelas sudah terdaftar, langsung masuk ke data yang sama), masuk ujian
  dengan token, timer hitung mundur, jawaban tersimpan otomatis, navigasi
  soal + tandai ragu-ragu, deteksi pindah tab (tercatat sebagai pelanggaran
  untuk pengawas), nilai langsung tampil setelah mengirim jawaban.
- **Buat Soal dengan AI dari bahan (Gemini, v2 — TKA 2026)**: di Bank Soal, guru (untuk
  kelas yang diampunya) dan admin meng-upload **bahan soal PDF / Word (.docx,
  maks. 4 MB — batas server Vercel)** — sistem mengekstrak teks bahan dan
  mendeteksi gambar di dalamnya (gambar dikecilkan ke lebar maks. 800 px
  supaya cepat dibuka di HP, lalu dikaitkan ke soal yang bersangkutan
  berdasarkan halaman/konteksnya) (atau materi bisa diketik sendiri). Setelah klik Generate, AI
  membuat soal dari bahan itu dengan jumlah yang bisa diatur untuk PERSIS 3
  bentuk resmi TKA 2026 (Perkaban BSKAP No. 047/H/AN/2025) — pilihan ganda
  sederhana, pilihan ganda kompleks (MCMA), dan PGK Kategori (Benar/Salah,
  Sesuai/Tidak Sesuai, Mendukung/Tidak Mendukung, Setuju/Tidak Setuju) —
  maks. 40 soal per sekali generate, dan tingkat kesulitan yang bisa dipilih
  (mudah/sedang/sulit). Hanya ada 2 mata uji: Bahasa Indonesia (membaca saja)
  dan Matematika. Tombol **"Paket TKA 30 Soal (75 menit)"** mengatur total
  30 soal dengan komposisi acuan dari latihan resmi Pusmendik (BIN: 16 PG +
  6 MCMA + 8 Kategori; Matematika: 18 PG + 3 MCMA + 9 Kategori) — acuan
  tersebut BUKAN proporsi resmi BSKAP, karena tidak ada proporsi resmi yang
  diterbitkan. Untuk Bahasa Indonesia bisa dipilih kompetensi membaca
  (Tekstual / Inferensial / Evaluasi dan Apresiasi); untuk Matematika bisa
  dipilih unsur materi (Bilangan / Geometri dan Pengukuran / Data) dan level
  kognitif (L1 / L2 / L3). Topik yang dilarang di SD — aljabar, peluang,
  lingkaran, tabung/kerucut, diagram lingkaran/garis, mean/median/modus —
  tidak akan dibuat AI. Hasil generate masuk ke **draf soal di sistem**:
  ditinjau dan diedit dulu (termasuk melampirkan gambar dari bahan ke soal
  yang merujuk gambar), lalu disimpan ke paket milik guru itu atau paket
  baru. Bukan file Word/PDF untuk diunduh. Pemutar ujian mendukung ketiga
  bentuk resmi (kompleks = centang semua yang benar; kategori = nilai tiap
  pernyataan, dinilai sebagian per pernyataan benar) dan menampilkan gambar
  soal di tengah dengan keterangannya. Semua soal dinilai otomatis; tidak
  ada lagi isian/uraian/menjodohkan di v2 — menjodohkan bukan bentuk soal
  resmi TKA.
- **Monitoring**: status pengerjaan (auto-refresh 10 detik), log pelanggaran,
  kunci akun / buka semua kunci, selesaikan paksa.
- **Penilaian**: nilai otomatis dari bobot soal, analisis butir soal
  per paket, unduh leger CSV.
- **Sinkronisasi**: ekspor/impor seluruh data sebagai JSON (untuk cadangan
  dan pemakaian offline).

## Buat Soal dengan AI — kunci API Gemini (gratis)

Fitur **Buat Soal dengan AI** memakai Google Gemini. Tanpa kunci API, tombol
generate nonaktif dan aplikasi menampilkan pemberitahuan untuk mengisi kunci
dulu. Cara mendapatkan kunci gratis:

1. Buka https://aistudio.google.com/apikey dan masuk dengan akun Google.
2. Klik **Create API key** (pilih project bila diminta), lalu salin kuncinya.
3. Isi kunci dengan salah satu cara berikut (cara pertama lebih diutamakan
   bila sudah diatur):
   - **Di Vercel**: Project → Settings → Environment Variables → tambahkan
     `GEMINI_API_KEY` = kunci Anda, lalu **Redeploy**.
   - **Di aplikasi**: login sebagai admin → menu **Data Sekolah &
     Pengguna** → bagian **Kunci API Gemini (Buat Soal dengan AI)** → tempel
     kunci → Simpan. Guru hanya melihat status "Sudah diatur" — isi kunci
     tidak pernah ditampilkan kepada mereka.
   - **Lokal**: tambahkan `GEMINI_API_KEY=...` di `.env.local`.
4. Kunci tidak ikut terbawa pada ekspor/impor JSON (demi keamanan) — atur
   ulang di tempat baru bila perlu.

Model bawaan yang dipakai adalah `gemini-3.8-flash` (konstanta
`GEMINI_MODEL` di `src/lib/ai-generate.ts`). Bila Google mempensiunkan
model itu, admin bisa mengganti namanya tanpa deploy ulang: login sebagai
admin → menu **Data Sekolah & Pengguna** → bagian Pengaturan AI → isi
**Model Gemini** (misalnya `gemini-3.5-flash-lite`) → Simpan. Variabel
environment `GEMINI_MODEL` di Vercel lebih diutamakan bila ada.
Panggilan ke Gemini berjalan di server (kunci tidak pernah sampai ke
browser), dibatasi 40 soal per generate, dan gagal dengan pesan yang bisa
dibaca bila kunci salah, kuota habis, atau waktu habis. Tiap jenis soal
dipecah jadi potongan kecil (maks. 5 soal per panggilan) yang diminta dalam
panggilan terpisah dan berjalan serentak (paralel): satu panggilan besar
untuk 40 soal membuat model berpikir lama sampai melewati batas 60 detik
serverless, sedangkan potongan kecil selesai dalam belasan detik; bila
satu potongan gagal, potongan lain yang berhasil tetap dikembalikan
beserta catatannya ("sebagian gagal — X dari Y soal berhasil dibuat").
Untuk Gemini 3.x, `temperature` tidak dipakai lagi (diabaikan/ditolak)
dan diganti `thinkingLevel: "low"` agar model berpikir seminimal mungkin
— tercepat untuk soal berpola ketat.

**Aksara Jawa:** prompt generate memerintahkan model untuk menulis aksara
Jawa (atau aksara daerah / huruf non-Latin lain dalam materi) apa adanya
di teks soal, pilihan jawaban, dan kunci jawaban — jangan dialihaksarakan
ke huruf Latin. Aplikasi juga memuat font **Noto Sans Javanese**
(`src/app/layout.tsx`, blok Unicode U+A980–U+A9DF) supaya aksara tampil
benar di semua perangkat, bukan kotak-kotak. Guru tetap wajib meninjau
draf sebelum disimpan (model kadang tetap mengalihaksarakan). Catatan
praktis: untuk materi aksara Jawa pakailah **pilihan ganda / kompleks /
PGK Kategori** (siswa tinggal mengetuk jawaban).

## Menjalankan lokal

```bash
npm install
cp .env.example .env.local   # isi DATABASE_URL
npm run db:setup             # membuat skema + data contoh
npm run dev                  # http://localhost:3000
```

## Deploy: GitHub → Vercel

### 1. Siapkan database Postgres

Butuh satu database Postgres yang bisa diakses dari internet. Pilihan gratis:

- **Neon** (https://neon.tech) — buat project, salin connection string.
- **Supabase** (https://supabase.com) — buat project, ambil connection string
  di Settings → Database (gunakan port 6543 / Transaction pooler bila ada).
- **Vercel Postgres** — dari dashboard Vercel: Storage → Create Database →
  Postgres, lalu hubungkan ke project.

Salin connection string-nya — inilah `DATABASE_URL`.

### 2. Push ke GitHub

```bash
git init
git add .
git commit -m "Aplikasi Ujian Sekolah"
git branch -M main
git remote add origin https://github.com/<username>/aplikasi-ujian-sekolah.git
git push -u origin main
```

### 3. Import di Vercel

1. Buka https://vercel.com/new, pilih **Import** repo di atas.
2. Framework Preset: **Next.js** (terdeteksi otomatis).
3. Di **Environment Variables**, tambahkan:
   - `DATABASE_URL` = connection string Postgres dari langkah 1.
4. Klik **Deploy**.

### 4. Migrasi + data awal (sekali saja)

Di komputer Anda (bukan di Vercel), dengan `DATABASE_URL` yang sama:

```bash
cp .env.example .env.local   # isi DATABASE_URL yang sama seperti di Vercel
npm install
npm run db:setup
```

Perintah ini membuat semua tabel dan mengisi data contoh. Aman dijalankan
ulang (idempotent).

### 5. Ganti kata sandi contoh — WAJIB sebelum dipakai sungguhan

Data awal memakai kata sandi contoh yang mudah ditebak:

| Akun | Username | Kata sandi awal | Peran |
| --- | --- | --- | --- |
| Admin | `admin` | `admin123` | Admin |
| Guru | `guru` | `guru123` | Guru (mengampu X-A) |

Siswa tidak memakai username/kata sandi: mereka masuk dengan **nama +
kelas** di tab Siswa halaman login, dan datanya otomatis tercatat (siswa
contoh: Antonius Boli dan Bernadetha Ina di X-A, Christianus Kelen dan
Dominika Soge di X-B).

Ganti dari terminal (dengan `DATABASE_URL` yang sama):

```bash
npm run change-password -- admin KataSandiBaruYangKuat
npm run change-password -- guru KataSandiBaruYangKuat
```

Data contoh lainnya (4 siswa, 1 paket Matematika berisi 5 soal, 1 jadwal
token `MTK-2026`) bisa diedit atau dihapus dari dalam aplikasi.

## Variabel environment

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | Ya | Connection string Postgres (Neon / Supabase / Vercel Postgres / lokal). |
| `PGSSL` | Tidak | Set `false` hanya untuk Postgres lokal tanpa SSL. Default: SSL aktif. |
| `GEMINI_API_KEY` | Tidak | Kunci API Google Gemini untuk fitur Buat Soal dengan AI. Bila kosong, dipakai kunci dari pengaturan aplikasi (admin). Tanpa keduanya, generate soal nonaktif. |

## Perintah

| Perintah | Keterangan |
| --- | --- |
| `npm run dev` | Jalankan lokal (development). |
| `npm run build` | Build produksi (yang dijalankan Vercel). |
| `npm run start` | Jalankan hasil build. |
| `npm run db:setup` | Buat skema + isi data contoh (idempotent). |
| `npm run change-password -- <username> <sandi-baru>` | Ganti kata sandi satu akun. |

## Struktur proyek

```
db/schema.sql            Skema Postgres (semua tabel + index)
scripts/seed.mjs         Setup skema + data contoh
scripts/change-password.mjs
src/app/                 Halaman (login, dashboard, sekolah, siswa,
                         bank-soal, jadwal, monitoring, penilaian,
                         sinkronisasi, ujian) + API routes di src/app/api/
src/lib/db.ts            Pool Postgres (DATABASE_URL)
src/lib/ai-generate.ts   Panggilan Google Gemini (server-side) + parsing draf
src/lib/question-types.ts  Jenis soal, validasi draf, dan penilaian per jenis
src/lib/auth.ts          Sesi login (cookie httpOnly) + bcrypt
src/lib/scope.ts         Aturan cakupan kelas & kepemilikan paket soal
src/lib/score.ts         Penilaian otomatis dari bobot soal
src/components/AppShell.tsx  Sidebar + menu per peran
middleware.ts            Pengalihan ke /login bila belum masuk
```

## Catatan

- Tabel monitoring lebar: di layar kecil, tabel bisa digeser menyamping di
  dalam kartunya; halaman lain satu kolom.
- Token jadwal bisa dibuat otomatis atau ditulis sendiri; token bisa dibuat
  ulang kapan saja dari menu Jadwal.
- Aplikasi ini tidak memakai penyimpanan file apa pun — semua state ada di
  Postgres, sehingga aman dijalankan sebagai serverless di Vercel.

## Lintas perangkat & jaringan

Aplikasi ini dirancang supaya guru dan siswa di perangkat dan jaringan yang
berbeda mendapat perilaku yang sama persis:

- **Semua state bersama ada di Postgres** — sesi login, jawaban ujian,
  progres, pelanggaran, dan token. Tidak ada state bersama di memori
  server atau localStorage. Satu siswa yang pindah perangkat melanjutkan
  attempt yang sama; dua siswa tidak pernah saling melihat jawaban atau
  nilai. (Pengecualian: sessionStorage hanya menyimpan *salinan* data
  tampil user yang sedang login — nama/peran/kelas — supaya shell
  aplikasi langsung tampil tanpa menunggu server; salinan ini divalidasi
  ulang ke server di setiap muat halaman, dan keamanan tetap di cookie
  sesi httpOnly.)
- **Sesi login** disimpan di tabel `sessions` (bukan di cookie saja) dengan
  cookie `httpOnly`, `SameSite=Lax`, dan `Secure` di production. Setiap
  perangkat punya cookie sendiri dan login sendiri; mengunci satu akun
  tidak memengaruhi akun lain.
- **Waktu sekolah = WIB (Asia/Jakarta).** Jadwal yang dibuat guru dengan
  jam lokal (mis. 08:00) disimpan sebagai 08:00 WIB apa pun zona waktu
  server (Vercel = UTC) maupun perangkat. Semua tampilan waktu juga memakai
  zona WIB, jadi guru di satu kota dan siswa di kota lain melihat jam yang
  sama. Batas waktu ujian dihitung di server dari `started_at` + durasi,
  bukan dari jam perangkat siswa (jam perangkat boleh meleset).
- **Mulai ujian bersamaan** (dua ketukan/dua tab) hanya membuat satu
  attempt per siswa per jadwal.
- **Soal guru sampai ke siswa kelasnya** lewat jadwal + token: jadwal
  terikat rombel, siswa hanya bisa masuk ujian kelasnya sendiri, dan soal
  yang tampil adalah soal dari paket yang dipakai jadwal itu — apa pun
  perangkat yang dipakai siswa.
- **Jawaban terakhir tidak hilang:** sebelum ujian dikirim, aplikasi
  memastikan simpanan otomatis terakhir sudah sampai ke server dulu baru
  nilai dihitung.

## Kinerja (kenapa menu terasa lambat, dan apa yang diperbaiki)

Fungsi server Vercel berjalan di US (iad1), sedangkan database di
Singapura (dulu Neon, kini Supabase) — setiap query membayar ±200 md
round-trip jaringan. Versi lama menumpuk pembayaran itu: tiap halaman
menunggu 2–5 panggilan API **berurutan**, dan tiap API menunggu 2–7
query **berurutan**. Diperbaiki:

- **Query paralel di server:** query-query yang independen di
  `/api/dashboard` (6 query), `/api/students`, `/api/schedules`,
  `/api/monitoring`, dan `/api/results` kini dikirim serentak dengan
  `Promise.all`, jadi satu halaman membayar ±1 round-trip, bukan 5–7.
  Pool koneksi dinaikkan 5 → 10 (`src/lib/db.ts`) supaya batch paralel
  tidak antre.
- **Panggilan paralel di browser:** halaman Data Sekolah (5 panggilan),
  Data Siswa (3), dan Jadwal (2) kini memuat datanya serentak.
  Dashboard hanya 1 panggilan (`/api/settings` yang terpisah sudah
  dilipat ke `/api/dashboard`, yang juga mengembalikan nama sekolah
  dan peran user).
- **Shell langsung tampil:** AppShell menyimpan salinan data user di
  sessionStorage (per tab) dan menampilkannya langsung saat muat ulang
  penuh, sambil memvalidasi sesi di latar belakang. Ada juga
  `src/app/(app)/loading.tsx` supaya klik menu langsung memberi
  umpan balik, bukan halaman lama yang terlihat beku.

Catatan jujur: Neon paket gratis mematikan compute setelah 5 menit
tidak dipakai — buka menu pertama setelah jeda lama tetap butuh
beberapa detik sampai compute bangun. Itu batasan paket gratis, bukan
bug aplikasi; klik menu berikutnya sudah cepat. (Kini database di
Supabase, yang hanya jeda setelah 7 hari tidak dipakai.)

## Beban 100+ siswa serentak (diuji 2026-12-06)

Uji beban lokal (PostgreSQL 16 + production build, 150 siswa virtual
serentak): login, mulai ujian, simpan jawaban 5× per siswa (750
permintaan), selesai ujian — **150/150 berhasil, 0 gagal, semua nilai
100**, tidak ada attempt ganda. Latensi lokal (satu instance server):
login p50 ~1,1 detik, mulai ujian ~0,5 detik, simpan jawaban ~0,45
detik, selesai ~0,3 detik. Di Vercel latensi antrean lebih kecil
karena instance bertambah mengikuti beban, tetapi tiap query masih
membayar round-trip ke database (lihat region di bawah).

Yang diperbaiki agar tahan beban:

- **Login siswa tidak lagi menahan koneksi saat hash kata sandi.**
  Akun internal siswa dibuat dengan bcrypt cost 10 *di dalam*
  transaksi login — 150 siswa yang masuk pertama kali berarti 150
  hash × ±150 md sambil memegang koneksi pool, sampai 71 dari 150
  login kehabisan waktu antrean (terbukti di uji beban). Kini akun
  internal memakai hash cost 4 (kata sandinya acak 192-bit yang tak
  pernah diketik manusia) yang dihitung **sebelum** transaksi,
  jadi tidak pernah menahan koneksi. Kata sandi admin/guru tetap
  cost 10.
- **Pool koneksi** (`src/lib/db.ts`): max 10 per instance,
  `idleTimeoutMillis` 10 detik, `connectionTimeoutMillis` 10 detik
  (gagal cepat, bukan menggantung sampai 60 detik).
- **Autentikasi satu query:** `getSessionUser` dulu 2 query berurutan
  (sesi + data siswa); kini satu query dengan `LEFT JOIN students`.
- **Indeks baru** `idx_students_user_id ON students (user_id)`
  (`db/schema.sql`) — dipakai di setiap permintaan siswa.

Syarat di sisi layanan (wajib, bukan kode):

1. **`DATABASE_URL` wajib memakai Supavisor mode TRANSAKSI
   (port 6543), bukan mode sesi (port 5432).** Paket gratis Supabase
   membatasi mode sesi hanya 15 klien — siswa ke-16 sudah ditolak
   saat ujian serentak. Mode transaksi mengizinkan 200 klien.
   Cara ganti: Supabase Dashboard → Connect → Transaction pooler →
   salin string-nya → Vercel → Environment Variables → edit
   `DATABASE_URL` → Redeploy. Aplikasi sudah cocok dengan mode
   transaksi: semua query memakai parameter tanpa nama (tanpa
   prepared statement bernama, tanpa `SET`, tanpa `LISTEN`/temp
   table).
2. **Region database sedekat mungkin dengan Vercel (US East,
   N. Virginia).** Selama database di Singapura, tiap permintaan
   membayar ±200 md per query berurutan — pada 150 siswa serentak
   latensi terasa. Pindah region tidak mengubah kode.
3. Batas paket gratis yang tetap berlaku: Vercel Hobby 1 juta
   pemanggilan fungsi/bulan (satu ujian 150 siswa memakai ±15 ribu),
   Supabase gratis 200 koneksi pooler + 500 MB. Di atas ~200 siswa
   serentak, perlu paket berbayar.
