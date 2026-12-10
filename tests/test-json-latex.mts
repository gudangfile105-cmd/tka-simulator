// Uji regresi — akar masalah pecahan mentah (2026-12-10 11:40 WIB).
// Di JSON, "\f" = form-feed (U+000C) dan "\t" = tab. Gemini menulis
// "\frac{3}{4}" dengan satu backslash; JSON.parse mengubahnya menjadi
// "\x0Crac{3}{4}" (tampil ▲rac{3}{4}). "\times" jadi tab + "imes".
// Mock, tanpa kunci API / DB. Jalankan:
//   npx tsx tests/test-json-latex.mts
import {
  extractJsonFromText,
  buildAiPrompt,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";
import {
  normalizeMathText,
  parseMathSegments,
  repairJsonCorruption,
  renderedHasRawLatex,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/math-text.ts";
import { validateDraft } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/question-types.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => {
  c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n));
};
const hasFF = (s: string) => s.includes("\u000C");
const hasTabArtifact = (s: string) => /\u0009(imes|heta|ext|frac)/.test(s);

/** Jawaban Gemini apa adanya: JSON dengan \frac dan \times satu backslash. */
const geminiJson =
  '[{"type":"pilihan_ganda","question_text":"Hasil dari \\frac{3}{4} \\times 12,4 ÷ 2 adalah ...","options":["\\frac{1}{2}","\\frac{3}{4}","2","3"],"correct_index":1,"weight":1}]';

const parsed = extractJsonFromText(geminiJson) as Record<string, unknown>[];
t("extractJsonFromText mengembalikan 1 draf", Array.isArray(parsed) && parsed.length === 1);
const q = String(parsed[0].question_text);
t("teks soal mengandung \\frac{3}{4} utuh (bukan form-feed)", q.includes("\\frac{3}{4}"));
t("teks soal TIDAK mengandung form-feed U+000C", !hasFF(q));
t('teks soal TIDAK mengandung "rac{" yang rusak (tanpa f)', !/\u000Crac/.test(q) && !/(?<![a-z])rac\{/.test(q));
t("teks soal mengandung \\times utuh", q.includes("\\times"));
t("teks soal TIDAK mengandung artefak tab", !hasTabArtifact(q));
t(
  "opsi mengandung \\frac utuh",
  (parsed[0].options as string[]).some((o) => o.includes("\\frac{3}{4}"))
);

// JSON yang sudah benar (backslash ganda) tetap jalan.
const alreadyEscaped =
  '[{"type":"pilihan_ganda","question_text":"Hasil dari \\\\frac{1}{2} + \\\\frac{1}{4} adalah ...","options":["A","B","C","D"],"correct_index":1,"weight":1}]';
const parsed2 = extractJsonFromText(alreadyEscaped) as Record<string, unknown>[];
t(
  "backslash ganda tetap jadi \\frac tunggal",
  String(parsed2[0].question_text).includes("\\frac{1}{2}")
);

// Escape JSON yang sah tidak rusak: newline asli tetap newline.
const withNewline = '[{"type":"pilihan_ganda","question_text":"Baris satu\\nBaris dua","options":["A","B","C","D"],"correct_index":0,"weight":1}]';
const parsed3 = extractJsonFromText(withNewline) as Record<string, unknown>[];
t("newline JSON asli tetap newline", String(parsed3[0].question_text).includes("\n"));

// ---------- Lapisan kedua: teks yang SUDAH rusak di DB lama ----------
// String persis screenshot Este: form-feed + "rac{3}{4}".
const corrupted = "Hasil dari \u000Crac{3}{4} × 12,4 ÷ 2 adalah ...";
t("repairJsonCorruption memperbaiki ▲rac", repairJsonCorruption(corrupted).includes("\\frac{3}{4}"));
t("repairJsonCorruption menghilangkan form-feed", !hasFF(repairJsonCorruption(corrupted)));
t(
  "teks rusak dinormalisasi jadi pecahan bertingkat",
  parseMathSegments(normalizeMathText(corrupted)).some(
    (s) => s.kind === "frac" && s.num === "3" && s.den === "4"
  )
);
t("teks rusak tidak ada LaTeX mentah setelah render", !renderedHasRawLatex(normalizeMathText(corrupted)));
t(
  "\\times rusak (tab+imes) diperbaiki",
  repairJsonCorruption("12 \u0009imes 3").includes("\\times")
);
t(
  "normalizeMathText mengubah \\times menjadi ×",
  normalizeMathText("12 \\times 3").includes("12 × 3")
);

// ---------- Draf penuh lewat validateDraft ----------
// validateDraft menerima hasil parse Gemini yang sudah diperbaiki.
const v = validateDraft(parsed[0]);
t("validateDraft menerima draf pecahan", v.ok === true);
if (v.ok) {
  t(
    "draf tersimpan mengandung \\frac kanonis",
    v.draft.question_text.includes("\\frac{3}{4}")
  );
  t(
    "draf tersimpan TIDAK mengandung form-feed",
    !hasFF(v.draft.question_text)
  );
  t(
    "opsi draf ternormalisasi (\\times -> × bila ada)",
    !v.draft.options.some((o) => o.includes("\\times") || hasFF(o))
  );
}

// ---------- Prompt: instruksi backslash ganda ----------
const prompt = buildAiPrompt({
  subject: "Matematika",
  material: "Pecahan dan desimal",
  rombel: "VI",
  counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
  difficulty: "sedang",
});
t("prompt memerintahkan DUA backslash untuk pecahan", prompt.includes("DUA backslash"));
t("prompt melarang garis miring pecahan", prompt.includes("JANGAN PERNAH"));

console.log(`\n${pass} lolos, ${fail} gagal`);
if (fail > 0) process.exit(1);
