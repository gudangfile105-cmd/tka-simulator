-- Skema TKA SIMULATOR v2 — 38 sekolah, Kelas VI
-- PostgreSQL. Dijalankan lewat: npm run db:setup
-- Semua tabel dibuat idempotent (CREATE TABLE IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Sekolah (TKA v2): 1 guru = 1 sekolah, 20-30 siswa Kelas VI per sekolah, ~38 sekolah.
CREATE TABLE IF NOT EXISTS schools (
  id         SERIAL PRIMARY KEY,
  name       TEXT UNIQUE NOT NULL,
  address    TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schools (name, address) VALUES ('SD Negeri Talang', 'Ile Mandiri, Flores Timur, Nusa Tenggara Timur')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'guru', 'siswa')),
  locked        BOOLEAN NOT NULL DEFAULT FALSE,
  school_id     INT REFERENCES schools (id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pengunci percobaan login admin/guru: 5 kata sandi salah berturut-turut
-- mengunci akun 15 menit (otomatis lepas). Dipakai /api/auth/login.
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS students (
  id         SERIAL PRIMARY KEY,
  user_id    INT REFERENCES users (id) ON DELETE SET NULL,
  school_id  INT REFERENCES schools (id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  nis        TEXT UNIQUE NOT NULL,
  rombel     TEXT NOT NULL DEFAULT 'VI',
  room       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Nomor peserta otomatis untuk siswa yang mendaftar sendiri (login nama +
-- kelas). Dipakai sebagai isi kolom nis bila admin tidak mengisinya.
CREATE SEQUENCE IF NOT EXISTS student_no_seq;

-- Satu baris siswa per (nama, kelas) — pencocokan login nama + kelas
-- tidak membedakan huruf besar/kecil. Upsert memakai indeks ini sehingga
-- dua perangkat yang masuk bersamaan tidak pernah membuat dua baris.
DROP INDEX IF EXISTS students_name_rombel_ci_idx;
CREATE UNIQUE INDEX IF NOT EXISTS students_name_rombel_school_ci_idx
  ON students (LOWER(name), rombel, COALESCE(school_id, 0));

-- Kelas (rombel) yang diampu tiap akun guru. Diatur oleh admin.
CREATE TABLE IF NOT EXISTS teacher_classes (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  class_name TEXT NOT NULL,
  UNIQUE (user_id, class_name)
);

-- Bank soal. owner_id NULL = "Paket bersama" (dibuat admin, terlihat semua guru,
-- hanya admin yang bisa mengubah). owner_id terisi = milik guru pembuatnya.
CREATE TABLE IF NOT EXISTS packages (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  subject     TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  owner_id    INT REFERENCES users (id) ON DELETE SET NULL,
  school_id   INT REFERENCES schools (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS questions (
  id            SERIAL PRIMARY KEY,
  package_id    INT NOT NULL REFERENCES packages (id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  options       JSONB NOT NULL,
  correct_index INT NOT NULL,
  weight        NUMERIC NOT NULL DEFAULT 1,
  image_url     TEXT,
  image_caption TEXT,
  sort_order    INT NOT NULL DEFAULT 0
);

-- Jenis soal + jawaban khusus per jenis (TKA 2026, Perkaban BSKAP 047/H/AN/2025).
-- type: pilihan_ganda | pilihan_ganda_kompleks | pgk_kategori.
-- answer (JSONB): kompleks {correct_indexes}, pgk_kategori {category_pair, correct_values}.
-- image_url: URL http(s) atau data:image (maks 600rb karakter).
-- KOMPATIBILITAS: baris lama bertipe "benar_salah" diperlakukan sebagai
-- pgk_kategori (pasangan Benar/Salah) oleh aplikasi; baris lama
-- "menjodohkan" TIDAK dikirim ke ujian dan TIDAK dinilai (diabaikan di
-- computeScore). Bila ingin membersihkannya dari database, jalankan
-- perintah di bawah ini (opsional — aplikasi sudah menanganinya tanpa
-- migrasi; baris benar_salah lama diubah menjadi pgk_kategori satu
-- pernyataan, soal menjodohkan lama dihapus):
--   DELETE FROM questions WHERE type = 'menjodohkan';
--   UPDATE questions SET type = 'pgk_kategori',
--     options = jsonb_build_array(question_text),
--     answer = jsonb_build_object('category_pair', 'benar_salah',
--       'correct_values', jsonb_build_array(
--         COALESCE((answer ->> 'value') = 'true', correct_index = 0)))
--     WHERE type = 'benar_salah';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'pilihan_ganda';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS answer JSONB;
-- Pembahasan (2026-12-10): 1-2 kalimat level SD yang menjelaskan mengapa
-- kunci jawaban benar; ditampilkan di "Bank Soal, Kunci & Pembahasan"
-- akun sekolah. Soal lama tidak punya pembahasan -> "" (tampil "—").
ALTER TABLE questions ADD COLUMN IF NOT EXISTS explanation TEXT NOT NULL DEFAULT '';
-- Tata letak gambar soal (2026-12-10): "above" = gambar di atas teks
-- soal, "below" = gambar di bawah teks soal (bawaan, tampilan lama).
-- Soal lama tanpa kolom -> "below".
ALTER TABLE questions ADD COLUMN IF NOT EXISTS image_position TEXT NOT NULL DEFAULT 'below'
  CHECK (image_position IN ('above', 'below'));

CREATE TABLE IF NOT EXISTS schedules (
  id               SERIAL PRIMARY KEY,
  package_id       INT NOT NULL REFERENCES packages (id) ON DELETE CASCADE,
  school_id        INT REFERENCES schools (id) ON DELETE SET NULL,
  title            TEXT NOT NULL,
  rombel           TEXT NOT NULL DEFAULT 'VI',
  token            TEXT UNIQUE NOT NULL,
  duration_minutes INT NOT NULL DEFAULT 60,
  starts_at        TIMESTAMPTZ,
  ends_at          TIMESTAMPTZ,
  status           TEXT NOT NULL DEFAULT 'active',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attempts (
  id          SERIAL PRIMARY KEY,
  student_id  INT NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  schedule_id INT NOT NULL REFERENCES schedules (id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'in_progress',
  answers     JSONB NOT NULL DEFAULT '{}',
  doubt       JSONB NOT NULL DEFAULT '[]',
  score       NUMERIC,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

-- Satu ujian yang sedang berjalan per siswa per jadwal.
CREATE UNIQUE INDEX IF NOT EXISTS attempts_one_active_idx
  ON attempts (student_id, schedule_id) WHERE status = 'in_progress';

-- Satu nilai selesai per siswa per jadwal (pelapis di database): dua
-- attempt 'finished' untuk jadwal yang sama tidak pernah tercipta,
-- walau ada celah di logika aplikasi. Penegakan utamanya ada di
-- /api/exam/start yang menolak paket yang sudah selesai.
CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_one_finished
  ON attempts (student_id, schedule_id) WHERE status = 'finished';

CREATE TABLE IF NOT EXISTS violation_logs (
  id          SERIAL PRIMARY KEY,
  attempt_id  INT NOT NULL REFERENCES attempts (id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_rombel ON students (rombel);
CREATE INDEX IF NOT EXISTS idx_students_school ON students (school_id);
CREATE INDEX IF NOT EXISTS idx_users_school ON users (school_id);
CREATE INDEX IF NOT EXISTS idx_packages_school ON packages (school_id);
CREATE INDEX IF NOT EXISTS idx_schedules_school ON schedules (school_id);
CREATE INDEX IF NOT EXISTS idx_schools_name ON schools (name);
CREATE INDEX IF NOT EXISTS idx_students_user_id ON students (user_id);
CREATE INDEX IF NOT EXISTS idx_teacher_classes_user ON teacher_classes (user_id);
CREATE INDEX IF NOT EXISTS idx_packages_owner ON packages (owner_id);
CREATE INDEX IF NOT EXISTS idx_questions_package ON questions (package_id);
CREATE INDEX IF NOT EXISTS idx_schedules_token ON schedules (token);
CREATE INDEX IF NOT EXISTS idx_attempts_schedule ON attempts (schedule_id);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts (student_id);
CREATE INDEX IF NOT EXISTS idx_violations_attempt ON violation_logs (attempt_id);

-- Bahan soal yang di-upload guru (tersimpan dulu sebelum "Ekstrak Soal").
CREATE TABLE IF NOT EXISTS material_uploads (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  school_id  INT REFERENCES schools (id) ON DELETE SET NULL,
  file_name  TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('pdf', 'docx')),
  text       TEXT NOT NULL DEFAULT '',
  truncated  BOOLEAN NOT NULL DEFAULT FALSE,
  char_count INT NOT NULL DEFAULT 0,
  images     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_material_uploads_user ON material_uploads (user_id, created_at DESC);
