// Uji regresi error 500 halaman Bank Soal TKA v2 (2026-12-10).
// Akar masalah yang ditemukan (direproduksi, bukan ditebak):
//  (a) PDF bergambar butuh ~9 detik untuk getImage di mesin lokal; route
//      upload TIDAK punya maxDuration -> di Vercel (batas default 15 dtk)
//      fungsi bisa dimatikan platform menjadi HTTP 500.
//  (b) Batas aplikasi 10 MB > batas body Vercel 4,5 MB: file 4,5-10 MB
//      tidak pernah sampai ke route live.
//  (c) Database mati -> requireUser/getSessionUser melempar -> Next.js
//      mengembalikan HTML 500 kosong (bukan JSON).
//  (d) Byte NUL di teks hasil ekstraksi PDF -> INSERT gagal 22021.
//  Yang DIBUKTIKAN TIDAK menyebabkan 500: tabel material_uploads hilang
//  dan kolom explanation hilang (diuji di production build lokal pada
//  ketiga keadaan DB — semua endpoint tetap 200/400 yang jelas).
import { readFileSync } from "node:fs";
import { humanFetchError, readJsonSafe } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/client.ts";
import {
  parseMaterialFile,
  MAX_MATERIAL_FILE_BYTES,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/material-parse.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (a/b) pesan error menyebut LANGKAH yang gagal, bukan generik ---
t("500 + action 'mengunggah bahan' menyebut langkahnya",
  humanFetchError({ status: 500 }, "<!DOCTYPE html>", "mengunggah bahan").startsWith("Gagal mengunggah bahan."));
t("500 tanpa action tetap pesan lama (kompatibel)",
  humanFetchError({ status: 500 }, "").includes("Server sedang bermasalah"));
t("503 database -> pesan database, bukan 500 generik",
  humanFetchError({ status: 503 }, "", "memuat daftar paket").includes("Database tidak dapat dihubungi"));
const r500 = await readJsonSafe(new Response("<!DOCTYPE html><html>Server Error</html>", { status: 500, headers: { "content-type": "text/html" } }), "mengunggah bahan");
t("readJsonSafe 500 HTML + action: bukan JSON, pesan menyebut langkah",
  !r500.isJson && !!r500.errorMessage && r500.errorMessage.includes("Gagal mengunggah bahan") && !r500.errorMessage.includes("Unexpected token"));

// --- (b) batas file 4 MB ---
t("MAX_MATERIAL_FILE_BYTES = 4 MB", MAX_MATERIAL_FILE_BYTES === 4 * 1024 * 1024);
try {
  await parseMaterialFile(Buffer.alloc(5 * 1024 * 1024, 0x41), "besar.pdf", "application/pdf");
  t("file 5 MB ditolak dengan pesan 4 MB", false);
} catch (e) {
  t("file 5 MB ditolak dengan pesan 4 MB", (e as Error).message.includes("4 MB"));
}

// --- (d) byte NUL di teks bahan tidak menggagalkan simpan ---
if (!process.env.DATABASE_URL) {
  console.log("SKIP: tes DB NUL (DATABASE_URL tidak diatur)");
} else {
  const { saveMaterial } = await import("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/materials.ts");
  const { query } = await import("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/db.ts");
  await query(`CREATE TABLE IF NOT EXISTS material_uploads (
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    school_id INT REFERENCES schools (id) ON DELETE SET NULL, file_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('pdf', 'docx')), text TEXT NOT NULL DEFAULT '',
    truncated BOOLEAN NOT NULL DEFAULT FALSE, char_count INT NOT NULL DEFAULT 0,
    images JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const admin = await query<{ id: number }>(`SELECT id FROM users WHERE username='admin'`);
  const me = { id: admin.rows[0].id, name: "Admin", username: "admin", role: "admin" as const, locked: false, schoolId: null };
  const saved = await saveMaterial(me, { fileName: "aneh.pdf", kind: "pdf", text: "Soal pecahan\u0000 1/2 + 1/4", truncated: false, images: [] });
  t("saveMaterial teks ber-NUL berhasil (byte dibuang)", saved.id !== null);
  const got = await query<{ text: string }>(`SELECT text FROM material_uploads WHERE id = $1`, [saved.id]);
  t("teks tersimpan tanpa byte NUL", got.rows[0]?.text === "Soal pecahan 1/2 + 1/4");
}

// --- PDF terenkripsi: pesan Indonesia, bukan "No password given" ---
try {
  const enc = readFileSync("/tmp/testpdfs/terenkripsi.pdf");
  await parseMaterialFile(enc, "terenkripsi.pdf", "application/pdf");
  t("PDF terenkripsi ditolak dengan pesan Indonesia", false);
} catch (e) {
  const m = (e as Error).message;
  t("PDF terenkripsi ditolak dengan pesan Indonesia", m.includes("terkunci kata sandi") && !m.includes("No password given"));
}

console.log(`\n${pass} lolos, ${fail} gagal`);
if (fail > 0) process.exit(1);
console.log("TEST UPLOAD 500 OK");
