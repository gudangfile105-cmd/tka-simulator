// Uji kerangka resmi TKA 2026 (Perkaban BSKAP No. 047/H/AN/2025) di TKA v2.
// Mock Gemini, tanpa kunci API / DB. Membuktikan:
// (1) menjodohkan ditolak validateDraft;
// (2) PGK Kategori lolos untuk keempat pasangan kategori;
// (3) bentuk lama benar_salah dinormalisasi menjadi pgk_kategori;
// (4) baris lama menjodohkan -> rowToDraft null, score 0, computeScore mengabaikannya;
// (5) prompt BIN tidak mengandung level L1/L2/L3, prompt Matematika
//     mengandung level + daftar topik terlarang;
// (6) preset "Paket TKA 30 soal" menghasilkan 30 draf dari 3 bentuk resmi saja.
import {
  validateDraft,
  rowToDraft,
  draftToRow,
  scoreAnswer,
  type DraftQuestion,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/question-types.ts";
import { computeScore } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/score.ts";
import {
  buildAiPrompt,
  generateDraftQuestions,
  type GenerateInput,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";
import {
  TKA_PRESET_COUNTS,
  CATEGORY_PAIRS,
  type CategoryPair,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/tka-framework.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (1) menjodohkan ditolak ---
const matchDraft = validateDraft({
  type: "menjodohkan",
  question_text: "Pasangkan.",
  options: ["Satu", "Dua", "Tiga"],
  right_items: ["Tiga", "Satu", "Dua"],
  pairs: [1, 2, 0],
  weight: 1,
});
t("validateDraft menolak menjodohkan", !matchDraft.ok && /bukan bentuk soal resmi TKA/.test(matchDraft.ok ? "" : matchDraft.error));

// --- (2) PGK Kategori lolos untuk keempat pasangan ---
for (const pair of Object.keys(CATEGORY_PAIRS) as CategoryPair[]) {
  const v = validateDraft({
    type: "pgk_kategori",
    question_text: "Tentukan untuk setiap pernyataan berikut!",
    options: ["Pernyataan A.", "Pernyataan B.", "Pernyataan C."],
    category_pair: pair,
    correct_values: [true, false, true],
    weight: 1,
  });
  t(`PGK Kategori lolos: pasangan ${pair}`, v.ok && v.ok && v.draft.category_pair === pair && v.draft.correct_values?.length === 3);
}
// PGK Kategori yang tidak lengkap ditolak.
t("PGK Kategori ditolak bila correct_values tidak lengkap", !validateDraft({
  type: "pgk_kategori",
  question_text: "Tentukan!",
  options: ["A.", "B.", "C."],
  category_pair: "benar_salah",
  correct_values: [true, false],
  weight: 1,
}).ok);

// --- (3) bentuk lama benar_salah dinormalisasi ---
const legacyBs = validateDraft({
  type: "benar_salah",
  question_text: "Pecahan 2/4 senilai dengan 1/2.",
  correct_value: true,
  weight: 1,
});
t("benar_salah lama dinormalisasi ke pgk_kategori", legacyBs.ok && legacyBs.ok && legacyBs.draft.type === "pgk_kategori" && legacyBs.draft.category_pair === "benar_salah" && legacyBs.draft.options[0] === "Pecahan \\frac{2}{4} senilai dengan \\frac{1}{2}." && legacyBs.draft.correct_values?.[0] === true);
if (legacyBs.ok) {
  const row = draftToRow(legacyBs.draft);
  t("draf kategori tersimpan sebagai baris pgk_kategori", row.type === "pgk_kategori" && (row.answer as Record<string, unknown>)?.category_pair === "benar_salah");
}

// --- (4) baris lama menjodohkan tidak merusak apa pun ---
const legacyRow = rowToDraft({
  type: "menjodohkan",
  question_text: "Pasangkan.",
  options: ["Satu", "Dua", "Tiga"],
  correct_index: 0,
  answer: { right_items: ["Tiga", "Satu", "Dua"], pairs: [1, 2, 0] },
  weight: 1,
});
t("rowToDraft baris menjodohkan lama -> null", legacyRow === null);
t("scoreAnswer baris menjodohkan lama -> 0", scoreAnswer({ type: "menjodohkan", correct_index: 0, answer: { pairs: [1, 2, 0] } }, [1, 2, 0]) === 0);
const legacyBsRow = rowToDraft({
  type: "benar_salah",
  question_text: "Pecahan 2/4 senilai dengan 1/2.",
  options: ["Benar", "Salah"],
  correct_index: 0,
  answer: { value: true },
  weight: 1,
});
t("rowToDraft baris benar_salah lama -> pgk_kategori 1 pernyataan", legacyBsRow !== null && legacyBsRow.type === "pgk_kategori" && legacyBsRow.options.length === 1 && legacyBsRow.correct_values?.[0] === true);
// computeScore: paket berisi 1 PG benar + 1 menjodohkan lama -> nilai 100, total 1.
const scored = computeScore(
  [
    { id: 1, type: "pilihan_ganda", correct_index: 1, answer: null, weight: 1 },
    { id: 2, type: "menjodohkan", correct_index: 0, answer: { pairs: [1, 2, 0] }, weight: 1 },
  ],
  { "1": 1, "2": [1, 2, 0] }
);
t("computeScore mengabaikan menjodohkan lama (total 1, nilai 100)", scored.total === 1 && scored.score === 100);
// PGK Kategori: kredit sebagian 2 dari 3 pernyataan.
const katCredit = scoreAnswer(
  { type: "pgk_kategori", correct_index: 0, answer: { category_pair: "benar_salah", correct_values: [true, false, true] } },
  [0, 0, 0] // pernyataan 1 Benar (tepat), 2 Benar (salah, seharusnya Salah), 3 Benar (tepat)
);
t("PGK Kategori kredit sebagian 2/3", Math.abs(katCredit - 2 / 3) < 1e-9);

// --- (5) prompt per mapel ---
const binPrompt = buildAiPrompt({
  subject: "Bahasa Indonesia",
  material: "Teks fiksi tentang danau.",
  rombel: "VI",
  counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
  difficulty: "sedang",
  tka: { competency: "tekstual", subCompetency: "Mengidentifikasi informasi tersurat dalam teks" },
});
t("Prompt BIN menyebut kompetensi Tekstual + sub-kompetensi", binPrompt.includes("Pemahaman Tekstual") && binPrompt.includes("Mengidentifikasi informasi tersurat dalam teks"));
t("Prompt BIN TIDAK menetapkan level L1/L2/L3 pada soal", !/L1 Pengetahuan|L2 Aplikasi|L3 Penalaran|BATASI soal HANYA pada level/.test(binPrompt) && binPrompt.includes("TIDAK memakai level kognitif"));
t("Prompt BIN menyebut teks 150-200 kata", binPrompt.includes("150-200 kata"));

const mathPrompt = buildAiPrompt({
  subject: "Matematika",
  material: "Pecahan senilai.",
  rombel: "VI",
  counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
  difficulty: "sedang",
  tka: { element: "bilangan", cognitiveLevel: "L3" },
});
t("Prompt Matematika memuat level L3 Penalaran", mathPrompt.includes("L3 Penalaran"));
t("Prompt Matematika melarang lingkaran/aljabar/peluang/mean", ["lingkaran", "aljabar", "peluang", "mean"].every((w) => mathPrompt.includes(w)));
t("Prompt Matematika membatasi unsur Bilangan", mathPrompt.includes("BATASI soal HANYA pada unsur Bilangan"));

// --- (6) preset Paket TKA 30 soal (mock Gemini) ---
function geminiResponse(text: string) {
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }), text: async () => text };
}
let seq = 0;
async function mockFetch(_url: string, init: { body: string }) {
  const body = JSON.parse(init.body);
  const p: string = body.contents[0].parts[0].text;
  const comp = p.match(/komposisi berikut: ([^.]+)\./)?.[1] ?? "";
  const n = (re: RegExp) => Number(comp.match(re)?.[1] ?? 0);
  const qs: Record<string, unknown>[] = [];
  for (let i = 0; i < n(/(\d+) soal pilihan ganda kompleks/); i++)
    qs.push({ type: "pilihan_ganda_kompleks", question_text: `Kompleks nomor ${seq}-${i}?`, options: ["A", "B", "C", "D"], correct_indexes: [0, 2], weight: 1 });
  for (let i = 0; i < n(/(\d+) soal pilihan ganda(?! kompleks)/); i++)
    qs.push({ type: "pilihan_ganda", question_text: `Tunggal nomor ${seq}-${i}?`, options: ["A", "B", "C", "D"], correct_index: 1, weight: 1 });
  for (let i = 0; i < n(/(\d+) soal PGK kategori/); i++)
    qs.push({ type: "pgk_kategori", question_text: `Tentukan Benar atau Salah! (${seq}-${i})`, options: [`Pernyataan A ${seq}-${i}.`, `Pernyataan B ${seq}-${i}.`, `Pernyataan C ${seq}-${i}.`], category_pair: "benar_salah", correct_values: [true, false, true], weight: 1 });
  seq++;
  return geminiResponse(JSON.stringify(qs));
}
for (const subject of ["Bahasa Indonesia", "Matematika"] as const) {
  const preset = TKA_PRESET_COUNTS[subject];
  const total = preset.pilihan_ganda + preset.pilihan_ganda_kompleks + preset.pgk_kategori;
  t(`Preset ${subject}: total 30 soal`, total === 30);
  const input: GenerateInput = {
    subject,
    material: subject === "Bahasa Indonesia" ? "Teks informasi tentang hewan." : "Pecahan senilai.",
    rombel: "VI",
    counts: { ...preset },
    difficulty: "sedang",
  };
  const res = await generateDraftQuestions(input, { apiKey: "kunci-palsu", fetchFn: mockFetch as unknown as typeof fetch, model: "gemini-3.8-flash", sleepFn: async () => {} });
  const byType = new Map<string, number>();
  for (const d of res.drafts) byType.set(d.type, (byType.get(d.type) ?? 0) + 1);
  t(`Preset ${subject}: 30 draf dihasilkan`, res.drafts.length === 30);
  t(`Preset ${subject}: komposisi sesuai acuan (${preset.pilihan_ganda}/${preset.pilihan_ganda_kompleks}/${preset.pgk_kategori})`,
    byType.get("pilihan_ganda") === preset.pilihan_ganda &&
    byType.get("pilihan_ganda_kompleks") === preset.pilihan_ganda_kompleks &&
    byType.get("pgk_kategori") === preset.pgk_kategori);
  t(`Preset ${subject}: tidak ada bentuk selain 3 resmi`, res.drafts.every((d) => ["pilihan_ganda", "pilihan_ganda_kompleks", "pgk_kategori"].includes(d.type)));
}

console.log(fail === 0 ? "TEST TKA 2026 OK" : `TEST GAGAL: ${fail} dari ${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
