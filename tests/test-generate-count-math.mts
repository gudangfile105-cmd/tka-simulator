// Uji perbaikan generate v2 (2026-12-10, laporan live Este):
// (a) potongan dijalankan BERURUTAN (maks. 1 panggilan Gemini berjalan
//     bersamaan) dan 429 lalu berhasil -> jumlah penuh tercapai;
// (b) potongan yang kembali kurang dikejar sampai jumlah penuh;
// (c) pecahan \frac{3}{4} diurai sebagai pecahan bertingkat dan "3/4"
//     dinormalisasi menjadi \frac{3}{4}; "12 x 3" -> "12 × 3",
//     "24 : 4" -> "24 ÷ 4", "5 - 2" -> "5 − 2"; tanggal & URL tidak diubah;
// (d) prompt AI MEWAJIBKAN \frac dan melarang garis miring untuk pecahan.
// Mock Gemini, tanpa kunci API / DB. sleepFn no-op supaya backoff
// 15/30/60 detik tidak benar-benar menunggu di tes.
import {
  generateDraftQuestions,
  buildAiPrompt,
  type GenerateInput,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";
import {
  validateDraft,
  type DraftQuestion,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/question-types.ts";
import {
  normalizeMathText,
  parseMathSegments,
  containsSlashFraction,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/math-text.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => {
  c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n));
};
const noSleep = async () => {};

function geminiResponse(text: string) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    text: async () => text,
  };
}
function rateLimitResponse() {
  return {
    ok: false,
    status: 429,
    json: async () => ({ error: { message: "Quota exceeded" } }),
    text: async () => JSON.stringify({ error: { message: "Quota exceeded" } }),
  };
}

function parsePrompt(p: string): { type: string; n: number } {
  const comp = p.match(/komposisi berikut: ([^.]+)\./)?.[1] ?? "";
  const n = Number(p.match(/Buat tepat (\d+) soal/)?.[1] ?? 0);
  const type = comp.includes("PGK kategori")
    ? "pgk_kategori"
    : comp.includes("pilihan ganda kompleks")
    ? "pilihan_ganda_kompleks"
    : "pilihan_ganda";
  return { type, n };
}

function makeQ(type: string, i: number): Record<string, unknown> {
  const base = { type, question_text: `Soal ${type} nomor ${i}?`, weight: 1 };
  if (type === "pilihan_ganda")
    return { ...base, options: ["A", "B", "C", "D"], correct_index: 1 };
  if (type === "pilihan_ganda_kompleks")
    return { ...base, options: ["A", "B", "C", "D"], correct_indexes: [0, 2] };
  return {
    ...base,
    question_text: `Tentukan Benar atau Salah! (${i})`,
    options: [`Pernyataan A ${i}.`, `Pernyataan B ${i}.`, `Pernyataan C ${i}.`],
    category_pair: "benar_salah",
    correct_values: [true, false, true],
  };
}

let seq = 0;
let inFlight = 0;
let maxInFlight = 0;
let calls429 = 0;
let mode: "rateLimitOnce" | "short" = "short";
const seen429 = new Set<string>();

async function mockFetch(_url: string, init: { body: string }) {
  inFlight++;
  maxInFlight = Math.max(maxInFlight, inFlight);
  try {
    await new Promise((r) => setTimeout(r, 5));
    const body = JSON.parse(init.body);
    const { type, n } = parsePrompt(body.contents[0].parts[0].text);
    const key = `${type}:${n}`;
    if (mode === "rateLimitOnce" && type === "pgk_kategori" && calls429 === 0) {
      calls429++;
      return rateLimitResponse();
    }
    let want = n;
    if (mode === "short" && n >= 5) want = n - 2;
    const qs = Array.from({ length: want }, (_, i) => makeQ(type, seq * 100 + i));
    seq++;
    return geminiResponse(JSON.stringify(qs));
  } finally {
    inFlight--;
  }
}

const input30: GenerateInput = {
  subject: "Matematika",
  material: "Pecahan senilai.",
  rombel: "VI",
  counts: { pilihan_ganda: 16, pilihan_ganda_kompleks: 6, pgk_kategori: 8 },
  difficulty: "sedang",
};
const opts = {
  apiKey: "kunci-palsu",
  fetchFn: mockFetch as unknown as typeof fetch,
  model: "gemini-3.8-flash",
  sleepFn: noSleep,
};

// --- (a) 429 lalu berhasil, berurutan, jumlah penuh ---
mode = "rateLimitOnce";
seq = 0; inFlight = 0; maxInFlight = 0; calls429 = 0; seen429.clear();
{
  const r = await generateDraftQuestions(input30, opts);
  t("429 lalu berhasil: 30 draf penuh", r.drafts.length === 30);
  t("429 lalu berhasil: tanpa peringatan", r.warnings.length === 0);
  t("429 dikenai tepat 1 kali lalu pulih", calls429 === 1);
  t("429: quotaExhausted false setelah pulih", r.quotaExhausted === false);
  t("panggilan Gemini berurutan (maks. 1 berjalan)", maxInFlight === 1);
  const byType = new Map<string, number>();
  for (const d of r.drafts) byType.set(d.type, (byType.get(d.type) ?? 0) + 1);
  t(
    "429: komposisi 16/6/8",
    byType.get("pilihan_ganda") === 16 &&
      byType.get("pilihan_ganda_kompleks") === 6 &&
      byType.get("pgk_kategori") === 8
  );
  t("429: missing 0 di semua jenis", r.missing.pilihan_ganda === 0 && r.missing.pilihan_ganda_kompleks === 0 && r.missing.pgk_kategori === 0);
}

// --- (b) potongan kurang dikejar sampai penuh ---
mode = "short";
seq = 0; inFlight = 0; maxInFlight = 0;
{
  const r = await generateDraftQuestions(input30, opts);
  t("kurang lalu dikejar: 30 draf penuh", r.drafts.length === 30);
  t("kurang lalu dikejar: tanpa peringatan", r.warnings.length === 0);
  t("kurang lalu dikejar: tetap berurutan", maxInFlight === 1);
}

// --- (c) pecahan & simbol matematika ---
{
  const segs = parseMathSegments("Hasil dari \\frac{3}{4} + \\frac{1}{2} adalah …");
  const fracs = segs.filter((s) => s.kind === "frac");
  t(
    "\\frac{3}{4} diurai sebagai pecahan bertingkat (3 di atas, 4 di bawah)",
    fracs.length === 2 && fracs[0].num === "3" && fracs[0].den === "4" && fracs[1].num === "1" && fracs[1].den === "2"
  );
  t('"3/4" dinormalisasi menjadi \\frac{3}{4}', normalizeMathText("Nilai 3/4 dari 20 adalah …") === "Nilai \\frac{3}{4} dari 20 adalah …");
  t('"1 1/2" dinormalisasi menjadi pecahan campuran', normalizeMathText("1 1/2 kg") === "1\\frac{1}{2} kg");
  t('"12 x 3" dinormalisasi menjadi "12 × 3"', normalizeMathText("12 x 3 = 36") === "12 × 3 = 36");
  t('"24 : 4" dinormalisasi menjadi "24 ÷ 4"', normalizeMathText("24 : 4 = 6") === "24 ÷ 4 = 6");
  t('"5 - 2" dinormalisasi menjadi "5 − 2"', normalizeMathText("5 - 2 = 3") === "5 − 2 = 3");
  t("tanggal 7/12/2026 TIDAK diubah", normalizeMathText("Ujian pada 7/12/2026.") === "Ujian pada 7/12/2026.");
  t("URL TIDAK diubah", normalizeMathText("Lihat https://contoh.id/a/b/c") === "Lihat https://contoh.id/a/b/c");
  t("containsSlashFraction mendeteksi 3/4", containsSlashFraction("Nilai 3/4 dari 20.") === true);
  t("containsSlashFraction tidak mendeteksi \\frac{3}{4}", containsSlashFraction("Nilai \\frac{3}{4} dari 20.") === false);

  const v = validateDraft({
    type: "pilihan_ganda",
    question_text: "Hasil dari 1/2 + 1/4 adalah …",
    options: ["3/4", "2/6", "1/8", "4/4"],
    correct_index: 0,
    weight: 1,
  });
  t(
    "validateDraft menormalisasi pecahan garis miring (bukan menolak)",
    v.ok && v.ok && v.draft.question_text === "Hasil dari \\frac{1}{2} + \\frac{1}{4} adalah …" && v.draft.options[0] === "\\frac{3}{4}"
  );
  const v2 = validateDraft({
    type: "pilihan_ganda",
    question_text: "Hasil dari 12 x 3 adalah …",
    options: ["36", "30", "24", "12"],
    correct_index: 0,
    weight: 1,
  });
  t(
    'validateDraft menormalisasi "12 x 3" menjadi "12 × 3"',
    v2.ok && v2.ok && v2.draft.question_text === "Hasil dari 12 × 3 adalah …"
  );
}

// --- (d) prompt mewajibkan simbol yang benar ---
{
  const p = buildAiPrompt({
    subject: "Matematika",
    material: "Pecahan senilai.",
    rombel: "VI",
    counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
    difficulty: "sedang",
  });
  t("prompt mewajibkan \\frac{a}{b}", p.includes("\\frac{1}{2}") && p.includes("SIMBOL MATEMATIKA"));
  t('prompt melarang garis miring untuk pecahan ("1/2")', /JANGAN PERNAH menulis pecahan dengan garis miring/.test(p));
  t("prompt mewajibkan × dan melarang huruf x untuk kali", p.includes("12 × 3") && p.includes("BUKAN huruf x"));
  t("prompt mewajibkan ÷ dan melarang / untuk bagi", p.includes("24 ÷ 4"));
  t("prompt mewajibkan − dan melarang - untuk kurang", p.includes("5 − 2"));
}

console.log(`${pass} lolos, ${fail} gagal`);
process.exit(fail ? 1 : 0);
