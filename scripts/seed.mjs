// Seed + setup: membuat skema (db/schema.sql) lalu mengisi data contoh.
// Dijalankan dengan: npm run db:setup   (atau: npm run db:seed)
// Membaca DATABASE_URL dari environment atau file .env.local / .env.
// Aman dijalankan ulang: semua insert memakai ON CONFLICT DO NOTHING / upsert.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import bcrypt from "bcryptjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// --- muat .env.local / .env secara minimal (tanpa dependensi tambahan) ---
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f);
  if (existsSync(p)) {
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    }
  }
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL belum diatur. Salin .env.example ke .env.local lalu isi.");
  process.exit(1);
}

const ssl =
  process.env.PGSSL === "false" ? false : { rejectUnauthorized: false };

const pool = new pg.Pool({ connectionString: url, ssl });

async function hash(pw) {
  return bcrypt.hash(pw, 10);
}

async function main() {
  const schema = readFileSync(path.join(root, "db", "schema.sql"), "utf8");
  await pool.query(schema);
  console.log("Skema dibuat/diperbarui.");
  const schoolRow = await pool.query(
    `INSERT INTO schools (name, address) VALUES ('SD Negeri Talang', 'Ile Mandiri, Flores Timur, Nusa Tenggara Timur')
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`
  );
  const schoolId = schoolRow.rows[0].id;

  // --- Profil sekolah (data contoh) ---
  const settings = [
    ["school_name", "TKA SIMULATOR"],
    ["school_address", "Ile Mandiri, Flores Timur, Nusa Tenggara Timur"],
    ["school_principal", "—"],
    ["school_year", "2025/2026"],
    ["app_title", "TKA SIMULATOR"],
  ];
  for (const [k, v] of settings) {
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO NOTHING`,
      [k, v]
    );
  }

  // --- Akun (kata sandi contoh — WAJIB diganti sebelum dipakai sungguhan) ---
  const accounts = [
    { name: "Administrator", username: "admin", password: "admin123", role: "admin" },
    { name: "Guru", username: "guru", password: "guru123", role: "guru", school: true },
    { name: "Antonius Boli", username: "0081234501", password: "siswa123", role: "siswa" },
    { name: "Bernadetha Ina", username: "0081234502", password: "siswa123", role: "siswa" },
    { name: "Christianus Kelen", username: "0081234503", password: "siswa123", role: "siswa" },
    { name: "Dominika Soge", username: "0081234504", password: "siswa123", role: "siswa" },
  ];
  const userIds = {};
  for (const a of accounts) {
    const r = await pool.query(
      `INSERT INTO users (name, username, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [a.name, a.username, await hash(a.password), a.role]
    );
    userIds[a.username] = r.rows[0].id;
  }
  console.log("Akun contoh dibuat/diperbarui.");
  await pool.query(`UPDATE users SET school_id = $1 WHERE username = 'guru'`, [schoolId]);

  // --- Penugasan kelas guru contoh: guru mengampu VI ---
  await pool.query(
    `INSERT INTO teacher_classes (user_id, class_name) VALUES ($1, 'VI')
     ON CONFLICT (user_id, class_name) DO NOTHING`,
    [userIds["guru"]]
  );

  // --- Siswa contoh ---
  const students = [
    { name: "Antonius Boli", nis: "0081234501", rombel: "VI" },
    { name: "Bernadetha Ina", nis: "0081234502", rombel: "VI" },
    { name: "Christianus Kelen", nis: "0081234503", rombel: "VI" },
    { name: "Dominika Soge", nis: "0081234504", rombel: "VI" },
  ];
  for (const s of students) {
    await pool.query(
      `INSERT INTO students (user_id, school_id, name, nis, rombel)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (nis) DO UPDATE SET name = EXCLUDED.name, rombel = EXCLUDED.rombel, user_id = EXCLUDED.user_id, school_id = EXCLUDED.school_id`,
      [userIds[s.nis], schoolId, s.name, s.nis, s.rombel]
    );
  }
  console.log("Siswa contoh dibuat/diperbarui.");

  // --- Paket soal Matematika (Paket bersama, milik admin) + 5 soal contoh ---
  const pkg = await pool.query(
    `INSERT INTO packages (title, subject, description, owner_id, school_id)
     VALUES ('Matematika — Paket 1', 'Matematika', 'Paket contoh: 5 soal pilihan ganda.', NULL, $1)
     ON CONFLICT DO NOTHING RETURNING id`, [schoolId]
  );
  let pkgId = pkg.rows[0]?.id;
  if (!pkgId) {
    const existing = await pool.query(
      `SELECT id FROM packages WHERE title = 'Matematika — Paket 1' ORDER BY id LIMIT 1`
    );
    pkgId = existing.rows[0].id;
  }
  const questions = [
    {
      text: "Hasil dari 12 + 8 × 3 adalah …",
      options: ["20", "36", "44", "60"],
      correct: 1,
      weight: 1,
    },
    {
      text: "Bentuk sederhana dari 3/4 + 1/2 adalah …",
      options: ["1", "1 1/4", "1 1/2", "2"],
      correct: 1,
      weight: 1,
    },
    {
      text: "Jika x + 5 = 12, maka nilai x adalah …",
      options: ["5", "6", "7", "17"],
      correct: 2,
      weight: 1,
    },
    {
      text: "Luas persegi dengan sisi 9 cm adalah …",
      options: ["18 cm²", "36 cm²", "81 cm²", "90 cm²"],
      correct: 2,
      weight: 2,
    },
    {
      text: "Bilangan prima antara 10 dan 20 adalah …",
      options: ["11, 13, 17, 19", "12, 14, 16, 18", "10, 15, 20", "9, 15, 21"],
      correct: 0,
      weight: 1,
    },
  ];
  const count = await pool.query(
    `SELECT COUNT(*)::int AS n FROM questions WHERE package_id = $1`,
    [pkgId]
  );
  if (count.rows[0].n === 0) {
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      await pool.query(
        `INSERT INTO questions (package_id, question_text, options, correct_index, weight, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [pkgId, q.text, JSON.stringify(q.options), q.correct, q.weight, i + 1]
      );
    }
    console.log("5 soal contoh dimasukkan ke paket Matematika.");
  }

  // --- Jadwal contoh: Matematika untuk VI, token MTK-2026 ---
  await pool.query(
    `INSERT INTO schedules (package_id, school_id, title, rombel, token, duration_minutes, starts_at, ends_at, status)
     VALUES ($1, $2, 'Ujian Matematika — Kelas VI', 'VI', 'MTK-2026', 60, NOW(), NOW() + INTERVAL '7 days', 'active')
     ON CONFLICT (token) DO NOTHING`,
    [pkgId, schoolId]
  );

  console.log("Seed selesai.");
  console.log("Akun contoh (GANTI kata sandinya sebelum dipakai sungguhan):");
  console.log("  admin  / admin123        (Admin)");
  console.log("  guru   / guru123         (Guru, SD Negeri Talang, mengampu VI)");
  console.log("  Siswa masuk dengan nama + kelas di tab Siswa (tanpa NIS/kata sandi).");
  console.log("  Siswa contoh: Antonius Boli (VI), Bernadetha Ina (VI),");
  console.log("                Christianus Kelen (VI), Dominika Soge (VI).");
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
