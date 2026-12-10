// Ganti kata sandi sebuah akun.
// Pakai: npm run change-password -- <username> <kata-sandi-baru>
// Contoh: npm run change-password -- admin KataSandiBaruYangKuat
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import bcrypt from "bcryptjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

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

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error("Pakai: npm run change-password -- <username> <kata-sandi-baru>");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL belum diatur.");
  process.exit(1);
}

const ssl =
  process.env.PGSSL === "false" ? false : { rejectUnauthorized: false };
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl });

const hash = await bcrypt.hash(password, 10);
const r = await pool.query(
  `UPDATE users SET password_hash = $1 WHERE username = $2 RETURNING id, username, role`,
  [hash, username]
);
if (r.rows.length === 0) {
  console.error(`Akun "${username}" tidak ditemukan.`);
  process.exit(1);
}
console.log(`Kata sandi akun "${username}" (${r.rows[0].role}) berhasil diganti.`);
await pool.end();
