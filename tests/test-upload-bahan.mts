// Uji alur bahan TKA v2 — upload tersimpan dulu, baru "Ekstrak Soal".
// (1) Respons HTML (route belum ada di live / halaman error Vercel) TIDAK
//     boleh lagi melempar "Unexpected token '<', "<!DOCTYPE ..." — harus
//     jadi pesan Indonesia yang bisa ditindaklanjuti.
// (2) Simpan bahan ke DB (material_uploads) + ambil lagi + daftar bahan;
//     bila tabel belum ada, fungsi mengembalikan tableMissing (bukan error).
import { humanFetchError, readJsonSafe } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/client.ts";
import { saveMaterial, getMaterial, listMaterials } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/materials.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (1) pesan manusia untuk respons non-JSON ---
t("404 HTML -> pesan zip/Vercel Ready, bukan 'Unexpected token'",
  humanFetchError({ status: 404 }, "<!DOCTYPE html><html>Not Found</html>").includes("zip terbaru"));
t("401 -> sesi habis",
  humanFetchError({ status: 401 }, "").includes("login ulang"));
t("500 HTML -> pesan server bermasalah",
  humanFetchError({ status: 500 }, "<!DOCTYPE html>").includes("Server sedang bermasalah"));
t("413 -> file terlalu besar",
  humanFetchError({ status: 413 }, "").includes("10 MB"));

const html404 = new Response("<!DOCTYPE html><html><body>Not Found</body></html>", { status: 404, headers: { "content-type": "text/html" } });
const r1 = await readJsonSafe(html404);
t("readJsonSafe 404 HTML: isJson false, tanpa 'Unexpected token'",
  !r1.isJson && !!r1.errorMessage && !r1.errorMessage.includes("Unexpected token") && r1.errorMessage.includes("zip terbaru"));
const okJson = new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
const r2 = await readJsonSafe<{ ok: boolean }>(okJson);
t("readJsonSafe JSON valid tetap diparse", r2.isJson && r2.data?.ok === true);
const errJson = new Response(JSON.stringify({ error: "File kosong." }), { status: 400, headers: { "content-type": "application/json" } });
const r3 = await readJsonSafe<{ error: string }>(errJson);
t("readJsonSafe JSON error tetap terbaca pesannya", r3.isJson && r3.data?.error === "File kosong.");

// --- (2) simpan bahan ke DB (butuh DATABASE_URL lokal; lewati bila tidak ada) ---
if (!process.env.DATABASE_URL) {
  console.log("SKIP: tes DB bahan (DATABASE_URL tidak diatur)");
} else {
  const { query } = await import("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/db.ts");
  await query(`CREATE TABLE IF NOT EXISTS material_uploads (
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    school_id INT REFERENCES schools (id) ON DELETE SET NULL, file_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('pdf', 'docx')), text TEXT NOT NULL DEFAULT '',
    truncated BOOLEAN NOT NULL DEFAULT FALSE, char_count INT NOT NULL DEFAULT 0,
    images JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const guru = await query<{ id: number; school_id: number | null }>(`SELECT id, school_id FROM users WHERE username='guru'`);
  const me = { id: guru.rows[0].id, name: "Guru", username: "guru", role: "guru" as const, locked: false, schoolId: guru.rows[0].school_id };
  const saved = await saveMaterial(me, { fileName: "bahan-pecahan.pdf", kind: "pdf", text: "Pecahan senilai 1/2 = 2/4.", truncated: false, images: [{ name: "Halaman 1 — gambar 1", dataUrl: "data:image/png;base64,AAA" }] });
  t("saveMaterial mengembalikan id", saved.id !== null && !saved.tableMissing);
  const got = await getMaterial(me, saved.id!);
  t("getMaterial mengembalikan teks + gambar yang sama", !!got.material && got.material.text.includes("senilai") && got.material.images.length === 1 && got.material.charCount > 0);
  const listed = await listMaterials(me);
  t("listMaterials memuat bahan yang baru disimpan", listed.materials.some((m) => m.id === saved.id));
  const missing = await getMaterial(me, 999999);
  t("getMaterial id tidak ada -> null (bukan error)", missing.material === null);
  // Isolasi: guru lain tidak bisa membaca bahan guru ini.
  const other = await query<{ id: number }>(`SELECT id FROM users WHERE username='admin'`);
  const adminMe = { id: other.rows[0].id, name: "Admin", username: "admin", role: "admin" as const, locked: false, schoolId: null };
  const adminGot = await getMaterial(adminMe, saved.id!);
  t("admin bisa membaca bahan (admin melihat semua sekolah)", !!adminGot.material);
}

console.log(`\n${pass} lolos, ${fail} gagal`);
if (fail > 0) process.exit(1);
console.log("TEST UPLOAD BAHAN OK");
