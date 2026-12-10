// Uji gambar PDF TKA v2 (2026-12-10).
// (1) pdf-parse BENAR-BENAR mengekstrak gambar (bukan cuma teks): PDF berisi
//     1 soal teks + 1 gambar -> 1 gambar terekstrak, dikaitkan ke halaman 1.
// (2) Gambar DIKECILKAN ke ukuran HP: lebar maks. 800 px, JPEG, di bawah
//     batas kolom image_url (600.000 karakter) — foto JPEG 1 MB di PDF
//     sebelumnya menjadi PNG ~5 juta karakter dan selalu terbuang.
// (3) Gambar dikaitkan ke soal yang bersangkutan lewat image_index
//     (halaman/konteks), bukan selalu gambar pertama.
// (4) Batasan jujur: PDF hasil pindai (scan) hanya berisi gambar tanpa
//     teks — gambarnya tetap terekstrak, tapi AI tidak bisa membuat soal
//     teks darinya tanpa teks.
import { readFileSync, existsSync } from "node:fs";
import sharp from "sharp";
import {
  parseMaterialFile,
  compressMaterialImage,
  MAX_MATERIAL_FILE_BYTES,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/material-parse.ts";
import { attachMaterialImages } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/material-images.ts";
import { validateDraft } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/question-types.ts";
import { buildAiPrompt } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (1) PDF 1 soal + 1 gambar ---
const soalGambar = readFileSync("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/tests/bahan-contoh/soal-gambar.pdf");
const parsed = await parseMaterialFile(soalGambar, "soal-gambar.pdf", "application/pdf");
t("PDF soal+gambar: teks soal terekstrak", parsed.text.includes("Soal 1") && parsed.text.includes("Soal 2"));
t("PDF soal+gambar: tepat 1 gambar terekstrak", parsed.images.length === 1);
t("PDF soal+gambar: gambar di halaman 1", parsed.images[0]?.page === 1);
t("PDF soal+gambar: gambar berupa JPEG hasil kompresi", (parsed.images[0]?.dataUrl ?? "").startsWith("data:image/jpeg;base64,"));
t("PDF soal+gambar: ukuran data URL di bawah batas 600rb karakter", (parsed.images[0]?.dataUrl ?? "").length < 600_000);
t("PDF soal+gambar: lebar gambar <= 800 px", (parsed.images[0]?.width ?? 9999) <= 800);
t("PDF soal+gambar: pageTexts berisi halaman 1", (parsed.pageTexts ?? []).some((p) => p.page === 1 && p.text.includes("Soal 1")));

// --- (2) Kompresi gambar besar (foto 1600x1200 ber-noise, ~PNG 5 MB) ---
const noisy = await sharp({ create: { width: 1600, height: 1200, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 60 } } }).png().toBuffer();
const bigPng = `data:image/png;base64,${noisy.toString("base64")}`;
console.log("  (fixture PNG besar:", bigPng.length, "karakter)");
const small = await compressMaterialImage(bigPng);
t("kompresi: foto besar berhasil dikecilkan", small !== null);
t("kompresi: hasil JPEG di bawah batas 600rb karakter", (small?.dataUrl.length ?? 9999999) < 600_000);
t("kompresi: lebar hasil <= 800 px", (small?.width ?? 9999) <= 800);
t("kompresi: data URL bukan PNG raksasa", (small?.dataUrl ?? "").startsWith("data:image/jpeg;base64,"));
t("batas file bahan 4 MB (batas Vercel)", MAX_MATERIAL_FILE_BYTES === 4 * 1024 * 1024);

// --- (3) Kaitan gambar -> soal ---
const imgs = [
  { name: "Halaman 1 — img1", dataUrl: "data:image/jpeg;base64,AAA1", page: 1 },
  { name: "Halaman 2 — img2", dataUrl: "data:image/jpeg;base64,AAA2", page: 2 },
  { name: "Halaman 2 — img3", dataUrl: "data:image/jpeg;base64,AAA3", page: 2 },
];
const drafts = attachMaterialImages([
  { question_text: "Perhatikan gambar berikut, bangun apakah itu?", image_index: 1 },
  { question_text: "Perhatikan gambar di bawah ini.", image_index: null },
  { question_text: "Hitunglah 1/2 + 1/4.", image_index: null },
  { question_text: "Soal dengan indeks tidak valid.", image_index: 99 },
] as never, imgs);
t("image_index 1 -> gambar ke-2 (halaman 2)", drafts[0].image_url === "data:image/jpeg;base64,AAA2" && (drafts[0].image_caption ?? "").includes("halaman 2"));
t("draf sebut 'gambar' tanpa index -> gambar pertama yang belum dipakai", drafts[1].image_url === "data:image/jpeg;base64,AAA1");
t("draf tanpa gambar -> tanpa image_url", !drafts[2].image_url);
t("image_index di luar jangkauan -> tanpa image_url (bukan crash)", !drafts[3].image_url);
const v = validateDraft({ type: "pilihan_ganda", question_text: "Perhatikan gambar berikut.", options: ["A", "B", "C", "D"], correct_index: 0, explanation: "Karena gambar.", image_index: 1 });
t("validateDraft menerima image_index", v.ok && (v as { ok: true; draft: { image_index?: number } }).draft.image_index === 1);

// --- Prompt AI menyebut gambar per halaman ---
const prompt = buildAiPrompt({
  subject: "Matematika", material: "Pecahan.", rombel: "VI",
  counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
  difficulty: "sedang",
  images: [{ index: 0, page: 1, context: "Soal 1. Perhatikan gambar bangun" }],
});
t("prompt AI mencantumkan Gambar 1 (halaman 1) + konteks", prompt.includes("Gambar 1 (halaman 1)") && prompt.includes("Soal 1. Perhatikan gambar bangun"));
t("prompt AI meminta field image_index", prompt.includes("image_index"));

// --- (4) PDF hasil pindai (scan): gambar ada, teks hampir tidak ada ---
if (existsSync("/tmp/testpdfs/pindai.pdf")) {
  const scan = await parseMaterialFile(readFileSync("/tmp/testpdfs/pindai.pdf"), "pindai.pdf", "application/pdf");
  t("scan: gambar-gambar halaman tetap terekstrak", scan.images.length > 0);
  t("scan: gambar hasil scan dikecilkan di bawah batas", scan.images.every((im) => im.dataUrl.length < 600_000));
  console.log("  (catatan: teks scan hanya", JSON.stringify(scan.text), "— AI tidak bisa membuat soal teks tanpa teks; gambar tetap bisa dilampirkan manual)");
} else {
  console.log("SKIP: tes scan (/tmp/testpdfs/pindai.pdf tidak ada)");
}

console.log(`\n${pass} lolos, ${fail} gagal`);
if (fail > 0) process.exit(1);
console.log("TEST GAMBAR PDF OK");
