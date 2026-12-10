/**
 * Jenis soal TKA SIMULATOR v2 — PERSIS 3 bentuk resmi TKA 2026
 * (Perkaban BSKAP No. 047/H/AN/2025): pilihan ganda sederhana,
 * pilihan ganda kompleks (MCMA), dan PGK Kategori.
 *
 * Menjodohkan DIBUANG (bukan bentuk resmi TKA). Baris lama bertipe
 * "menjodohkan" di database TIDAK membuat aplikasi rusak: validateDraft
 * menolaknya untuk soal baru, rowToDraft mengembalikan null (UI
 * menampilkan pemberitahuan), dan computeScore mengabaikannya.
 * Baris lama "benar_salah" dinormalisasi menjadi pgk_kategori dengan
 * pasangan Benar/Salah.
 * Modul murni (tanpa dependensi) supaya bisa diuji tanpa database.
 */
import {
  CATEGORY_PAIRS,
  isCategoryPair,
  type CategoryPair,
} from "./tka-framework";
import { normalizeMathText } from "./math-text";

export type QuestionType =
  | "pilihan_ganda"
  | "pilihan_ganda_kompleks"
  | "pgk_kategori";

export const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: "pilihan_ganda", label: "Pilihan Ganda" },
  { value: "pilihan_ganda_kompleks", label: "Pilihan Ganda Kompleks (MCMA)" },
  { value: "pgk_kategori", label: "PGK Kategori" },
];

export const MAX_GENERATE_TOTAL = 40;
export const MAX_GENERATE_PER_TYPE = 20;
export const DIFFICULTIES = ["mudah", "sedang", "sulit"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
}
export function typeLabel(t: string): string {
  if (t === "benar_salah") return "PGK Kategori (Benar / Salah)";
  if (t === "menjodohkan") return "Menjodohkan (lama, bukan bentuk TKA)";
  return QUESTION_TYPES.find((x) => x.value === t)?.label ?? t;
}
export function isQuestionType(v: unknown): v is QuestionType {
  return typeof v === "string" && (QUESTION_TYPES as { value: string }[]).some((x) => x.value === v);
}

/**
 * Tata letak gambar soal (2026-12-10, permintaan Este): "di atas soal"
 * atau "di bawah soal". Kolom questions.image_position, bawaan "below"
 * (tampilan lama). Soal lama tanpa kolom -> "below", tidak pernah crash.
 */
export type ImagePosition = "above" | "below";
export const IMAGE_POSITIONS: { value: ImagePosition; label: string }[] = [
  { value: "above", label: "Di atas soal" },
  { value: "below", label: "Di bawah soal" },
];
export function isImagePosition(v: unknown): v is ImagePosition {
  return v === "above" || v === "below";
}
export function imagePositionLabel(v: unknown): string {
  return v === "above" ? "Di atas soal" : "Di bawah soal";
}

/** Batas gambar soal: data URL / URL maks 600.000 karakter (~375 KB biner). */
export const MAX_IMAGE_LENGTH = 600_000;
export function isValidImageUrl(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (!s || s.length > MAX_IMAGE_LENGTH) return false;
  if (s.startsWith("data:image/")) return true;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
export function parseDataImage(s: string): { mime: string; buffer: Buffer } | null {
  const m = s.match(/^data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  try {
    return { mime: m[1], buffer: Buffer.from(m[2], "base64") };
  } catch {
    return null;
  }
}

export interface DraftQuestion {
  type: QuestionType;
  question_text: string;
  options: string[];
  correct_index: number | null;
  correct_indexes?: number[];
  /** PGK Kategori: pasangan kategori yang dipakai soal ini. */
  category_pair?: CategoryPair;
  /** PGK Kategori: correct_values[i] = apakah pernyataan options[i] bernilai label pertama (mis. Benar). */
  correct_values?: boolean[];
  weight: number;
  image_url?: string;
  image_caption?: string;
  /** Tata letak gambar: "above" = di atas teks soal, "below" = di bawahnya. */
  image_position?: ImagePosition;
  /**
   * Indeks gambar bahan (0 = Gambar 1) yang dipakai soal ini, bila AI
   * mengaitkannya dari daftar gambar per halaman. Dipetakan ke
   * image_url oleh attachMaterialImages sebelum draf disimpan.
   */
  image_index?: number | null;
  /**
   * Pembahasan (1-2 kalimat, level SD): menjelaskan mengapa kunci
   * jawaban itu benar. Dihasilkan AI saat generate, bisa diubah admin.
   * Soal lama tidak punya pembahasan -> "" (ditampilkan "—").
   */
  explanation?: string;
}

export type ValidateResult =
  | { ok: true; draft: DraftQuestion }
  | { ok: false; error: string };

function asNonEmptyString(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}
function asStringArray(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const o of v) {
    const s = asNonEmptyString(o);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}
function asBooleanArray(v: unknown): boolean[] | null {
  if (!Array.isArray(v)) return null;
  const out: boolean[] = [];
  for (const o of v) {
    if (typeof o !== "boolean") return null;
    out.push(o);
  }
  return out;
}
function imageFields(d: Record<string, unknown>): { image_url?: string; image_caption?: string; image_index?: number | null; image_position: ImagePosition } | { error: string } {
  const out: { image_url?: string; image_caption?: string; image_index?: number | null; image_position: ImagePosition } = { image_position: "below" };
  // Tata letak gambar: hanya "above"/"below" yang diterima; nilai lain
  // (termasuk dari draf lama) jatuh ke "below" supaya tidak pernah error.
  if (d.image_position !== undefined && d.image_position !== null && d.image_position !== "") {
    if (!isImagePosition(d.image_position)) return { error: "Tata letak gambar harus \"Di atas soal\" atau \"Di bawah soal\"." };
    out.image_position = d.image_position;
  }
  const raw = d.image_url ?? d.image;
  if (raw !== undefined && raw !== null && raw !== "") {
    if (!isValidImageUrl(raw)) return { error: "Gambar soal harus berupa URL http(s) atau data:image, maks. 600.000 karakter." };
    out.image_url = String(raw).trim();
  }
  const cap = asNonEmptyString(d.image_caption);
  if (cap) {
    if (cap.length > 200) return { error: "Keterangan gambar maks. 200 karakter." };
    out.image_caption = cap;
  }
  // Indeks gambar bahan yang dipakai soal ini (0 = Gambar 1). AI yang
  // mengisinya dari daftar gambar per halaman; client memetakan ke URL.
  const idx = d.image_index ?? d.imageIndex;
  if (idx !== undefined && idx !== null) {
    if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0) {
      return { error: "image_index harus bilangan 0, 1, 2, ... atau kosong." };
    }
    out.image_index = idx;
  }
  return out;
}

/**
 * Normalisasi PGK Kategori dari input mentah (AI baru maupun bentuk
 * lama "benar_salah"). Mengembalikan draf, atau pesan error.
 * - options: 2-5 pernyataan yang masing-masing harus dinilai.
 * - correct_values: satu boolean per pernyataan.
 * - category_pair: salah satu dari 4 pasangan resmi (bawaan Benar/Salah).
 */
function normalizeKategori(
  d: Record<string, unknown>,
  text: string,
  weight: number,
  img: { image_url?: string; image_caption?: string },
  explanation = ""
): ValidateResult {
  const pair: CategoryPair = isCategoryPair(d.category_pair)
    ? d.category_pair
    : "benar_salah";
  // Bentuk lama "benar_salah": satu pernyataan (teks soal) + correct_value.
  let statements = asStringArray(d.options);
  let values = asBooleanArray(d.correct_values);
  if (d.type === "benar_salah") {
    if (!statements || statements.length === 0) {
      if (typeof d.correct_value !== "boolean") {
        return { ok: false, error: "Pernyataan benar/salah wajib memiliki nilai benar atau salah." };
      }
      statements = [text];
      values = [d.correct_value];
    } else if (values === null) {
      if (typeof d.correct_value === "boolean") values = statements.map(() => d.correct_value as boolean);
    }
  }
  if (!statements || statements.length < 2 || statements.length > 5) {
    // Pengecualian: bentuk lama "benar_salah" memang hanya 1 pernyataan.
    if (!(d.type === "benar_salah" && statements && statements.length === 1)) {
      return { ok: false, error: "PGK Kategori wajib memiliki 2-5 pernyataan yang masing-masing dinilai." };
    }
  }
  if (!values || values.length !== statements.length) {
    return { ok: false, error: "PGK Kategori wajib memiliki satu nilai (benar/salah) untuk tiap pernyataan." };
  }
  return {
    ok: true,
    draft: {
      type: "pgk_kategori",
      question_text: text,
      options: statements,
      correct_index: null,
      category_pair: pair,
      correct_values: values,
      weight,
      ...img,
      explanation,
    },
  };
}

export function validateDraft(input: unknown): ValidateResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Draf soal harus berupa objek." };
  }
  const d = input as Record<string, unknown>;
  if (d.type === "menjodohkan") {
    return {
      ok: false,
      error: "Menjodohkan bukan bentuk soal resmi TKA 2026 (Perkaban BSKAP No. 047/H/AN/2025) dan tidak dapat dibuat.",
    };
  }
  // Kompatibilitas mundur: bentuk lama "benar_salah" diterima dan
  // dinormalisasi menjadi PGK Kategori (pasangan Benar/Salah).
  const type = d.type === "benar_salah" ? "pgk_kategori" : d.type;
  if (!isQuestionType(type)) return { ok: false, error: "Jenis soal tidak dikenal." };
  // Simbol matematika dinormalisasi: "1/2" -> \frac{1}{2}, "12 x 3" ->
  // "12 × 3", "24 : 4" -> "24 ÷ 4", "5 - 2" -> "5 − 2". Berlaku untuk
  // teks soal DAN semua pilihan/pernyataan — jadi soal yang masuk ke
  // bank soal selalu memakai simbol yang benar, apa pun yang ditulis AI
  // atau guru. Tanggal dan URL tidak diubah.
  const text = asNonEmptyString(normalizeMathText(d.question_text as string ?? ""));
  if (!text) return { ok: false, error: "Teks soal wajib diisi." };
  if (text.length > 2000) return { ok: false, error: "Teks soal terlalu panjang (maks. 2000 karakter)." };
  const img = imageFields(d);
  if ("error" in img) return { ok: false, error: img.error };
  // Pembahasan: opsional, maks. 1000 karakter, simbol matematika
  // dinormalisasi seperti teks soal. Soal lama / draf tanpa pembahasan
  // -> "" (UI menampilkan "—"), tidak pernah error.
  const explanationRaw = asNonEmptyString(d.explanation);
  const explanation = explanationRaw
    ? normalizeMathText(explanationRaw).slice(0, 1000)
    : "";
  const weightRaw = d.weight === undefined ? 1 : Number(d.weight);
  const weight = Number.isFinite(weightRaw) && weightRaw > 0 && weightRaw <= 100 ? weightRaw : 1;

  if (type === "pilihan_ganda") {
    const options = asStringArray(d.options);
    if (!options || options.length !== 4) return { ok: false, error: "Pilihan ganda wajib memiliki tepat 4 pilihan jawaban." };
    const ci = Number(d.correct_index);
    if (!Number.isInteger(ci) || ci < 0 || ci > 3) return { ok: false, error: "Pilihan ganda wajib memiliki tepat 1 kunci jawaban." };
    return { ok: true, draft: { type, question_text: text, options: options.map(normalizeMathText), correct_index: ci, weight, ...img, explanation } };
  }
  if (type === "pilihan_ganda_kompleks") {
    const options = asStringArray(d.options);
    if (!options || options.length < 4) return { ok: false, error: "Pilihan ganda kompleks wajib memiliki minimal 4 pilihan jawaban." };
    const cis = Array.isArray(d.correct_indexes) ? d.correct_indexes.map((x) => Number(x)) : [];
    const uniq = [...new Set(cis)];
    if (uniq.length < 2 || uniq.some((x) => !Number.isInteger(x) || x < 0 || x >= options.length)) {
      return { ok: false, error: "Pilihan ganda kompleks wajib memiliki minimal 2 kunci jawaban yang valid." };
    }
    return { ok: true, draft: { type, question_text: text, options: options.map(normalizeMathText), correct_index: null, correct_indexes: uniq.sort((a, b) => a - b), weight, ...img, explanation } };
  }
  // pgk_kategori (termasuk normalisasi dari benar_salah lama)
  const kat = normalizeKategori(d, text, weight, img, explanation);
  if (!kat.ok) return kat;
  // Pernyataan kategori juga dinormalisasi simbol matematikanya.
  return {
    ok: true,
    draft: { ...kat.draft, options: kat.draft.options.map(normalizeMathText) },
  };
}

export interface QuestionRowData {
  type: QuestionType;
  question_text: string;
  options: string[];
  correct_index: number;
  answer: Record<string, unknown> | null;
  image_url?: string | null;
  image_caption?: string | null;
  image_position?: ImagePosition;
  explanation?: string;
}

export function draftToRow(draft: DraftQuestion): QuestionRowData {
  const explanation = draft.explanation ?? "";
  const image_position: ImagePosition = isImagePosition(draft.image_position) ? draft.image_position : "below";
  switch (draft.type) {
    case "pilihan_ganda":
      return { type: draft.type, question_text: draft.question_text, options: draft.options, correct_index: draft.correct_index ?? 0, answer: null, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null, image_position, explanation };
    case "pilihan_ganda_kompleks":
      return { type: draft.type, question_text: draft.question_text, options: draft.options, correct_index: draft.correct_indexes?.[0] ?? 0, answer: { correct_indexes: draft.correct_indexes ?? [] }, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null, image_position, explanation };
    case "pgk_kategori":
      return {
        type: draft.type,
        question_text: draft.question_text,
        options: draft.options,
        correct_index: 0,
        answer: { category_pair: draft.category_pair ?? "benar_salah", correct_values: draft.correct_values ?? [] },
        image_url: draft.image_url ?? null,
        image_caption: draft.image_caption ?? null,
        image_position,
        explanation,
      };
  }
}

/**
 * Baris DB -> draf untuk ditampilkan/diubah.
 * - "benar_salah" lama -> PGK Kategori (pasangan Benar/Salah).
 * - "menjodohkan" lama -> null: soal lama itu tidak ditampilkan di ujian
 *   dan tidak dinilai; UI menampilkannya sebagai pemberitahuan dengan
 *   tombol Hapus/Ubah jenis, bukan sebagai soal yang bisa dikerjakan.
 */
export function rowToDraft(row: {
  type?: string | null;
  question_text: string;
  options: string[] | null;
  correct_index: number | null;
  answer?: Record<string, unknown> | null;
  weight?: number | string;
  image_url?: string | null;
  image_caption?: string | null;
  image_position?: string | null;
  explanation?: string | null;
}): DraftQuestion | null {
  if (row.type === "menjodohkan") return null;
  const rawType = row.type === "benar_salah" ? "pgk_kategori" : row.type;
  const type: QuestionType = isQuestionType(rawType) ? rawType : "pilihan_ganda";
  const options = Array.isArray(row.options) ? row.options : [];
  const answer = row.answer ?? {};
  const weight = Number(row.weight) || 1;
  const img: { image_url?: string; image_caption?: string; image_position: ImagePosition } = {
    image_position: isImagePosition(row.image_position) ? row.image_position : "below",
  };
  if (row.image_url) img.image_url = row.image_url;
  if (row.image_caption) img.image_caption = row.image_caption;
  // Soal lama tidak punya kolom/nilai pembahasan -> "".
  const explanation = typeof row.explanation === "string" ? row.explanation : "";
  const base = { question_text: row.question_text, options, weight, ...img, explanation };
  switch (type) {
    case "pilihan_ganda":
      return { ...base, type, correct_index: row.correct_index ?? 0 };
    case "pilihan_ganda_kompleks": {
      const cis = Array.isArray(answer.correct_indexes) ? (answer.correct_indexes as unknown[]).map((x) => Number(x)).filter((x) => Number.isInteger(x)) : [row.correct_index ?? 0];
      return { ...base, type, correct_index: null, correct_indexes: cis };
    }
    case "pgk_kategori": {
      // Baris lama benar_salah: options = ["Benar","Salah"], kunci di
      // correct_index / answer.value; pernyataannya adalah teks soal.
      if (row.type === "benar_salah") {
        const value =
          typeof answer.value === "boolean" ? answer.value : (row.correct_index ?? 0) === 0;
        return {
          ...base,
          type,
          options: [row.question_text],
          correct_index: null,
          category_pair: "benar_salah",
          correct_values: [value],
        };
      }
      const pair: CategoryPair = isCategoryPair(answer.category_pair) ? answer.category_pair : "benar_salah";
      const values = Array.isArray(answer.correct_values)
        ? (answer.correct_values as unknown[]).map((x) => x === true)
        : options.map(() => true);
      return { ...base, type, correct_index: null, category_pair: pair, correct_values: values };
    }
  }
}

export function normalizeTextAnswer(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Kredit jawaban siswa (0-1).
 * - PG tunggal: 1 bila tepat.
 * - PG kompleks (MCMA): (benar dipilih - salah dipilih) / jumlah kunci, min 0.
 * - PGK Kategori: pernyataan yang dinilai benar / total pernyataan
 *   (kredit sebagian). Jawaban: array angka per pernyataan — 0 = label
 *   pertama (mis. Benar), 1 = label kedua (mis. Salah) — atau array boolean.
 * - Baris lama "benar_salah": jawaban angka dibandingkan dengan
 *   correct_index; jawaban array (dari tampilan kategori) memakai
 *   elemen pertamanya.
 * - Baris lama "menjodohkan": selalu 0 (soal itu diabaikan di ujian
 *   dan di penilaian — lihat computeScore).
 */
export function scoreAnswer(
  q: { type?: string | null; correct_index: number | null; answer?: Record<string, unknown> | null },
  answer: unknown
): number {
  if (q.type === "menjodohkan") return 0;
  if (q.type === "benar_salah") {
    if (Array.isArray(answer)) {
      const first = answer[0];
      const v = typeof first === "boolean" ? (first ? 0 : 1) : Number(first);
      return v === (q.correct_index ?? -1) ? 1 : 0;
    }
    return typeof answer === "number" && answer === (q.correct_index ?? -1) ? 1 : 0;
  }
  const type: QuestionType = isQuestionType(q.type) ? q.type : "pilihan_ganda";
  const ans = q.answer ?? {};
  switch (type) {
    case "pilihan_ganda":
      return typeof answer === "number" && answer === (q.correct_index ?? -1) ? 1 : 0;
    case "pilihan_ganda_kompleks": {
      if (!Array.isArray(answer)) return 0;
      const want = Array.isArray(ans.correct_indexes) ? (ans.correct_indexes as unknown[]).map((x) => Number(x)) : [q.correct_index ?? 0];
      if (want.length === 0) return 0;
      const got = new Set(answer.map((x) => Number(x)));
      const wantSet = new Set(want);
      let hits = 0;
      let falsePositives = 0;
      for (const v of got) {
        if (wantSet.has(v)) hits += 1;
        else falsePositives += 1;
      }
      return Math.max(0, (hits - falsePositives) / want.length);
    }
    case "pgk_kategori": {
      if (!Array.isArray(answer)) return 0;
      const want = Array.isArray(ans.correct_values)
        ? (ans.correct_values as unknown[]).map((x) => x === true)
        : [];
      if (want.length === 0) return 0;
      let hits = 0;
      for (let i = 0; i < want.length; i++) {
        const raw = answer[i];
        const v = typeof raw === "boolean" ? (raw ? 0 : 1) : Number(raw);
        const expected = want[i] ? 0 : 1;
        if (v === expected) hits += 1;
      }
      return hits / want.length;
    }
  }
}

export function isAnswerCorrect(
  q: { type?: string | null; correct_index: number | null; answer?: Record<string, unknown> | null },
  answer: unknown
): boolean {
  return scoreAnswer(q, answer) === 1;
}

/** Label pasangan kategori untuk ditampilkan (mis. ["Benar", "Salah"]). */
export function categoryLabels(pair?: string | null): [string, string] {
  const p: CategoryPair = isCategoryPair(pair) ? pair : "benar_salah";
  return [...CATEGORY_PAIRS[p]] as [string, string];
}
