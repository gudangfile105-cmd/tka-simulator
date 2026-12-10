// Uji alur bahan -> draf (TKA v2, kerangka TKA 2026 — Perkaban BSKAP 047/H/AN/2025):
// (1) PDF/DOCX contoh diparse -> teks + gambar;
// (2) prompt AI memuat teks bahan + catatan jumlah gambar + kerangka TKA;
// (3) generateDraftQuestions (Gemini di-mock) menghasilkan draf PERSIS
//     3 bentuk resmi (PG, PGK MCMA, PGK Kategori — tanpa menjodohkan);
// (4) simulasi auto-lampir UI: draf yang menyebut "gambar" mendapat image_url.
import { readFileSync } from "node:fs";
import { parseMaterialFile } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/material-parse.ts";
import {
  buildAiPrompt,
  generateDraftQuestions,
  type GenerateInput,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (1) parse bahan ---
const pdf = await parseMaterialFile(readFileSync("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/tests/bahan-contoh/bahan-pecahan.pdf"), "bahan-pecahan.pdf", "application/pdf");
t("PDF: teks mengandung materi", pdf.text.includes("senilai") && pdf.text.includes("1/4"));
t("PDF: 1 gambar terdeteksi (data URL)", pdf.images.length === 1 && pdf.images[0].dataUrl.startsWith("data:image/"));
const docx = await parseMaterialFile(readFileSync("/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/tests/bahan-contoh/bahan-pecahan.docx"), "bahan-pecahan.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
t("DOCX: teks mengandung materi", docx.text.includes("senilai") && docx.text.includes("1/4"));
t("DOCX: 1 gambar terdeteksi (data URL)", docx.images.length === 1 && docx.images[0].dataUrl.startsWith("data:image/"));

// --- (2) prompt ---
const input: GenerateInput = {
  subject: "Matematika",
  material: pdf.text,
  rombel: "VI",
  counts: { pilihan_ganda: 2, pilihan_ganda_kompleks: 1, pgk_kategori: 1 },
  difficulty: "sedang",
  imageCount: pdf.images.length,
  tka: { element: "bilangan", cognitiveLevel: "L2" },
};
const prompt = buildAiPrompt(input);
t("Prompt memuat teks bahan", prompt.includes("senilai"));
t("Prompt memuat catatan 1 gambar", prompt.includes("memuat 1 gambar"));
t("Prompt menyebut Perkaban BSKAP 047", prompt.includes("047/H/AN/2025"));
t("Prompt melarang topik terlarang (lingkaran, aljabar)", prompt.includes("lingkaran") && prompt.includes("aljabar"));
t("Prompt Matematika memuat level L2", prompt.includes("L2"));
t("Prompt tidak pernah meminta menjodohkan", /JANGAN PERNAH membuat soal menjodohkan/.test(prompt));

// --- (3) generate dengan Gemini di-mock ---
let seq = 0;
function geminiResponse(text: string) {
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }), text: async () => text };
}
async function mockFetch(_url: string, init: { body: string }) {
  const body = JSON.parse(init.body);
  const p: string = body.contents[0].parts[0].text;
  const comp = p.match(/Buat tepat (\d+) soal dengan komposisi berikut: (.+)\./)?.[2] ?? "";
  const n = (re: RegExp) => Number(comp.match(re)?.[1] ?? 0);
  const qs: Record<string, unknown>[] = [];
  for (let i = 0; i < n(/(\d+) soal pilihan ganda kompleks/); i++)
    qs.push({ type: "pilihan_ganda_kompleks", question_text: `Manakah pernyataan yang benar tentang pecahan? (${seq})`, options: ["1/2 = 2/4", "1/2 = 1/3", "2/4 = 1/2", "1/4 = 1/2"], correct_indexes: [0, 2], weight: 1 });
  for (let i = 0; i < n(/(\d+) soal pilihan ganda(?! kompleks)/); i++)
    qs.push({ type: "pilihan_ganda", question_text: i === 0 ? `Perhatikan gambar berikut. Berapa bagian yang diarsir? (${seq})` : `Pecahan yang senilai dengan 1/2 adalah ... (${seq})`, options: ["1/4", "2/4", "3/4", "4/4"], correct_index: 1, weight: 1 });
  for (let i = 0; i < n(/(\d+) soal PGK kategori/); i++)
    qs.push({ type: "pgk_kategori", question_text: `Tentukan Benar atau Salah untuk setiap pernyataan berikut! (${seq})`, options: [`Pecahan 2/4 senilai dengan 1/2. (${seq})`, `Pecahan 1/3 lebih besar dari 1/2. (${seq})`, `Pecahan 3/4 senilai dengan 6/8. (${seq})`], category_pair: "benar_salah", correct_values: [true, false, true], weight: 1 });
  seq++;
  return geminiResponse(JSON.stringify(qs));
}
const res = await generateDraftQuestions(input, { apiKey: "kunci-palsu", fetchFn: mockFetch as unknown as typeof fetch, model: "gemini-3.8-flash" });
console.log("drafts:", res.drafts.length, "rejected:", res.rejected, "warnings:", res.warnings);
console.log("types:", res.drafts.map((d) => d.type).join(", "));
t("Draf muncul: 4 soal", res.drafts.length === 4);
const types = new Set(res.drafts.map((d) => d.type));
t("Ketiga bentuk resmi ada di draf", ["pilihan_ganda", "pilihan_ganda_kompleks", "pgk_kategori"].every((x) => types.has(x as never)));
t("Tidak ada draf menjodohkan", !types.has("menjodohkan" as never));
const kat = res.drafts.find((d) => d.type === "pgk_kategori");
t("PGK Kategori lolos validasi (3 pernyataan + correct_values)", Boolean(kat) && Array.isArray(kat.correct_values) && kat.correct_values!.length === 3);

// --- (4) simulasi auto-lampir gambar dari bahan (logika yang sama seperti di UI) ---
const withImages = res.drafts.map((dr) =>
  pdf.images.length > 0 && !dr.image_url && /gambar/i.test(dr.question_text ?? "")
    ? { ...dr, image_url: pdf.images[0].dataUrl }
    : dr
);
const gambarDraft = withImages.find((d) => /gambar/i.test(d.question_text ?? ""));
t("Draf yang menyebut gambar mendapat image_url dari bahan", Boolean(gambarDraft?.image_url?.startsWith("data:image/")));

console.log(fail === 0 ? "TEST MATERIAL->DRAF OK" : `TEST GAGAL: ${fail} dari ${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
