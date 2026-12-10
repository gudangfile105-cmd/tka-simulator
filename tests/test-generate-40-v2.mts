// Uji perbaikan generate 40 soal (mock Gemini, tanpa kunci API / DB).
// Skenario: (1) model mengembalikan kurang dari yang diminta -> retry
// melengkapi sampai 40; (2) jawaban JSON terpotong -> soal lengkap
// dipulihkan + retry melengkapi; (3) panggilan gagal dulu -> retry
// berhasil; (4) kurang terus-menerus -> peringatan berisi angka
// pastinya; (5) retry mengembalikan soal yang sama -> duplikat dibuang.
// Bentuk soal: PERSIS 3 bentuk resmi TKA 2026 (tanpa menjodohkan).
import {
  generateDraftQuestions,
  extractJsonFromText,
  type GenerateInput,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => {
  c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n));
};

type Mode = "short" | "truncate" | "failOnce" | "alwaysShort" | "duplicate";
let mode: Mode = "short";
const calls = new Map<string, number>();
let seq = 0; // penomoran global supaya tiap panggilan menghasilkan soal berbeda

/** Potong JSON di tengah kemunculan ke-`nth` kata "nomor" (di dalam teks soal). */
function cutInsideQuestion(full: string, nth: number): string {
  let at = -1;
  for (let k = 0; k < nth; k++) at = full.indexOf("nomor", at + 1);
  return full.slice(0, at);
}

function makeQ(type: string, i: number): Record<string, unknown> {
  const base = { type, question_text: `Soal ${type} nomor ${i}?`, weight: 1 };
  if (type === "pilihan_ganda")
    return { ...base, options: ["A", "B", "C", "D"], correct_index: 1 };
  if (type === "pilihan_ganda_kompleks")
    return { ...base, options: ["A", "B", "C", "D"], correct_indexes: [0, 2] };
  if (type === "pgk_kategori")
    return {
      ...base,
      question_text: `Tentukan Benar atau Salah untuk setiap pernyataan berikut! (${i})`,
      options: [`Pernyataan A nomor ${i}.`, `Pernyataan B nomor ${i}.`, `Pernyataan C nomor ${i}.`],
      category_pair: "benar_salah",
      correct_values: [true, false, true],
    };
  return { ...base, model_answer: "Jawaban model.", scoring_guide: "Panduan." };
}

function geminiResponse(text: string) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
    text: async () => text,
  };
}

// Mock fetch: baca jumlah & jenis dari prompt, lalu berperilaku sesuai mode.
async function mockFetch(_url: string, init: { body: string }) {
  const body = JSON.parse(init.body);
  const prompt: string = body.contents[0].parts[0].text;
  const n = Number(prompt.match(/Buat tepat (\d+) soal/)?.[1] ?? 0);
  // Deteksi jenis dari baris komposisi (bukan dari daftar aturan yang
  // menyebut semua jenis).
  const comp = prompt.match(/komposisi berikut: ([^.]+)\./)?.[1] ?? "";
  const type = comp.includes("PGK kategori")
    ? "pgk_kategori"
    : comp.includes("pilihan ganda kompleks")
    ? "pilihan_ganda_kompleks"
    : comp.includes("pilihan ganda")
    ? "pilihan_ganda"
    : "uraian";
  const key = `${type}:${n}`;
  const count = (calls.get(key) ?? 0) + 1;
  calls.set(key, count);

  if (mode === "failOnce" && count === 1) {
    const e = new Error("boom");
    e.name = "AbortError";
    throw e;
  }
  if (mode === "truncate" && n >= 5) {
    const full = JSON.stringify(
      Array.from({ length: n }, (_, i) => makeQ(type, seq * 100 + i))
    );
    seq++;
    // Potong di tengah soal ke-4 (di dalam teks pertanyaannya).
    return geminiResponse(cutInsideQuestion(full, 4));
  }
  let want = n;
  if (mode === "short" && count === 1 && n >= 5) want = n - 2;
  // "Kurang terus-menerus": model bandel — tiap panggilan hanya
  // mengembalikan 1 soal, berapa pun yang diminta. Dengan 4 panggilan
  // per potongan (1 + 3 ulangan), potongan 5 soal tetap kurang.
  if (mode === "alwaysShort") want = 1;
  if (mode === "duplicate" && count === 1 && n >= 5) want = n - 2;
  const qs = Array.from({ length: want }, (_, i) =>
    makeQ(type, mode === "duplicate" ? i : seq * 100 + i)
  );
  seq++;
  return geminiResponse(JSON.stringify(qs));
}

const input40: GenerateInput = {
  subject: "Matematika",
  material: "Pecahan",
  rombel: "VI",
  counts: {
    pilihan_ganda: 14,
    pilihan_ganda_kompleks: 13,
    pgk_kategori: 13,
  },
  difficulty: "sedang",
};
const opts = { apiKey: "kunci-palsu", fetchFn: mockFetch as unknown as typeof fetch, model: "gemini-3.8-flash", sleepFn: async () => {} };
const fivePG: GenerateInput = {
  ...input40,
  counts: { pilihan_ganda: 5, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
};

// 0. Perbaikan JSON terpotong langsung: 5 soal, potong di tengah soal ke-4 -> 3 pulih.
{
  const full = JSON.stringify(
    Array.from({ length: 5 }, (_, i) => makeQ("pilihan_ganda", i))
  );
  const parsed = extractJsonFromText(cutInsideQuestion(full, 4)) as unknown[];
  t("JSON terpotong: 3 soal lengkap dipulihkan", Array.isArray(parsed) && parsed.length === 3);
}

// 1. Model mengembalikan kurang -> retry melengkapi sampai 40.
calls.clear(); mode = "short";
let r = await generateDraftQuestions(input40, opts);
t("kurang lalu retry: 40 draf", r.drafts.length === 40);
t("kurang lalu retry: tanpa peringatan", r.warnings.length === 0);
t("kurang lalu retry: hanya 3 bentuk resmi", new Set(r.drafts.map((d) => d.type)).size === 3 && !r.drafts.some((d) => (d.type as string) === "menjodohkan"));

// 2. JSON terpotong di panggilan pertama -> perbaikan + retry = 5 penuh.
calls.clear(); mode = "truncate";
r = await generateDraftQuestions(fivePG, opts);
t("JSON terpotong + retry: 5 draf penuh", r.drafts.length === 5);
t("JSON terpotong + retry: tanpa peringatan", r.warnings.length === 0);

// 3. Panggilan gagal dulu -> retry berhasil, tetap 40.
calls.clear(); mode = "failOnce";
r = await generateDraftQuestions(input40, opts);
t("gagal dulu lalu retry: 40 draf", r.drafts.length === 40);

// 4. Kurang terus-menerus -> angka pastinya muncul di peringatan.
calls.clear(); mode = "alwaysShort";
r = await generateDraftQuestions(input40, opts);
t("kurang terus: draf kurang dari 40", r.drafts.length < 40);
t("kurang terus: peringatan berisi angka", r.warnings.some((w) => /hanya \d+ dari \d+/.test(w)));

// 5. Retry mengembalikan soal yang sama -> duplikat dibuang, bukan ganda.
// Mock "duplicate" memang tidak pernah mengembalikan soal baru (tiap
// panggilan mengulang teks yang sama), jadi potongan tetap kurang 2
// soal meski sudah diulang 3 kali — dan kekurangan itu dilaporkan
// dengan angka pastinya, supaya guru bisa klik "Lanjutkan Sisa".
calls.clear(); mode = "duplicate";
r = await generateDraftQuestions(fivePG, opts);
const texts = r.drafts.map((d) => d.question_text);
t("duplikat retry dibuang", new Set(texts).size === texts.length);
t("duplikat retry: kekurangan dilaporkan", r.warnings.length === 1 && /hanya 3 dari 5/.test(r.warnings[0]));

console.log(`${pass} lolos, ${fail} gagal`);
process.exit(fail ? 1 : 0);
