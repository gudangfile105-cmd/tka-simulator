/**
 * Jenis soal TKA SIMULATOR v2 — tepat 4 jenis, tanpa isian/uraian.
 * Modul murni (tanpa dependensi) supaya bisa diuji tanpa database.
 */
export type QuestionType =
  | "pilihan_ganda"
  | "pilihan_ganda_kompleks"
  | "benar_salah"
  | "menjodohkan";

export const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: "pilihan_ganda", label: "Pilihan Ganda" },
  { value: "pilihan_ganda_kompleks", label: "Pilihan Ganda Kompleks" },
  { value: "benar_salah", label: "Benar / Salah" },
  { value: "menjodohkan", label: "Menjodohkan" },
];

export const MAX_GENERATE_TOTAL = 40;
export const MAX_GENERATE_PER_TYPE = 20;
export const DIFFICULTIES = ["mudah", "sedang", "sulit"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
}
export function typeLabel(t: string): string {
  return QUESTION_TYPES.find((x) => x.value === t)?.label ?? t;
}
export function isQuestionType(v: unknown): v is QuestionType {
  return typeof v === "string" && (QUESTION_TYPES as { value: string }[]).some((x) => x.value === v);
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
  correct_value?: boolean;
  /** Menjodohkan: kolom kanan (ditampilkan diacak di ujian, dipasangkan via indeks asli). */
  right_items?: string[];
  /** Menjodohkan: pairs[i] = indeks kolom kanan yang cocok dengan kolom kiri i. */
  pairs?: number[];
  weight: number;
  image_url?: string;
  image_caption?: string;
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
function imageFields(d: Record<string, unknown>): { image_url?: string; image_caption?: string } | { error: string } {
  const out: { image_url?: string; image_caption?: string } = {};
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
  return out;
}

export function validateDraft(input: unknown): ValidateResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Draf soal harus berupa objek." };
  }
  const d = input as Record<string, unknown>;
  if (!isQuestionType(d.type)) return { ok: false, error: "Jenis soal tidak dikenal." };
  const type = d.type as QuestionType;
  const text = asNonEmptyString(d.question_text);
  if (!text) return { ok: false, error: "Teks soal wajib diisi." };
  if (text.length > 2000) return { ok: false, error: "Teks soal terlalu panjang (maks. 2000 karakter)." };
  const img = imageFields(d);
  if ("error" in img) return { ok: false, error: img.error };
  const weightRaw = d.weight === undefined ? 1 : Number(d.weight);
  const weight = Number.isFinite(weightRaw) && weightRaw > 0 && weightRaw <= 100 ? weightRaw : 1;

  if (type === "pilihan_ganda") {
    const options = asStringArray(d.options);
    if (!options || options.length !== 4) return { ok: false, error: "Pilihan ganda wajib memiliki tepat 4 pilihan jawaban." };
    const ci = Number(d.correct_index);
    if (!Number.isInteger(ci) || ci < 0 || ci > 3) return { ok: false, error: "Pilihan ganda wajib memiliki tepat 1 kunci jawaban." };
    return { ok: true, draft: { type, question_text: text, options, correct_index: ci, weight, ...img } };
  }
  if (type === "pilihan_ganda_kompleks") {
    const options = asStringArray(d.options);
    if (!options || options.length < 4) return { ok: false, error: "Pilihan ganda kompleks wajib memiliki minimal 4 pilihan jawaban." };
    const cis = Array.isArray(d.correct_indexes) ? d.correct_indexes.map((x) => Number(x)) : [];
    const uniq = [...new Set(cis)];
    if (uniq.length < 2 || uniq.some((x) => !Number.isInteger(x) || x < 0 || x >= options.length)) {
      return { ok: false, error: "Pilihan ganda kompleks wajib memiliki minimal 2 kunci jawaban yang valid." };
    }
    return { ok: true, draft: { type, question_text: text, options, correct_index: null, correct_indexes: uniq.sort((a, b) => a - b), weight, ...img } };
  }
  if (type === "benar_salah") {
    if (typeof d.correct_value !== "boolean") return { ok: false, error: "Pernyataan benar/salah wajib memiliki nilai benar atau salah." };
    return { ok: true, draft: { type, question_text: text, options: ["Benar", "Salah"], correct_index: d.correct_value ? 0 : 1, correct_value: d.correct_value, weight, ...img } };
  }
  // menjodohkan
  const left = asStringArray(d.options);
  const right = asStringArray(d.right_items ?? (d as Record<string, unknown>).rightOptions);
  if (!left || left.length < 3 || left.length > 5) return { ok: false, error: "Menjodohkan wajib memiliki 3-5 pernyataan di kolom kiri." };
  if (!right || right.length !== left.length) return { ok: false, error: "Menjodohkan wajib memiliki jumlah pasangan di kolom kanan sama dengan kolom kiri." };
  const pairsRaw = Array.isArray(d.pairs) ? d.pairs.map((x) => Number(x)) : [];
  const sorted = [...pairsRaw].sort((a, b) => a - b);
  if (pairsRaw.length !== left.length || sorted.some((x, i) => x !== i)) {
    return { ok: false, error: "Menjodohkan wajib memiliki pasangan yang lengkap: tiap pernyataan kiri dipasangkan tepat satu jawaban kanan." };
  }
  return { ok: true, draft: { type, question_text: text, options: left, correct_index: null, right_items: right, pairs: pairsRaw, weight, ...img } };
}

export interface QuestionRowData {
  type: QuestionType;
  question_text: string;
  options: string[];
  correct_index: number;
  answer: Record<string, unknown> | null;
  image_url?: string | null;
  image_caption?: string | null;
}

export function draftToRow(draft: DraftQuestion): QuestionRowData {
  switch (draft.type) {
    case "pilihan_ganda":
      return { type: draft.type, question_text: draft.question_text, options: draft.options, correct_index: draft.correct_index ?? 0, answer: null, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null };
    case "pilihan_ganda_kompleks":
      return { type: draft.type, question_text: draft.question_text, options: draft.options, correct_index: draft.correct_indexes?.[0] ?? 0, answer: { correct_indexes: draft.correct_indexes ?? [] }, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null };
    case "benar_salah":
      return { type: draft.type, question_text: draft.question_text, options: ["Benar", "Salah"], correct_index: draft.correct_value ? 0 : 1, answer: { value: draft.correct_value ?? false }, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null };
    case "menjodohkan":
      return { type: draft.type, question_text: draft.question_text, options: draft.right_items ? draft.options : draft.options, correct_index: 0, answer: { right_items: draft.right_items ?? [], pairs: draft.pairs ?? [] }, image_url: draft.image_url ?? null, image_caption: draft.image_caption ?? null };
  }
}

export function rowToDraft(row: {
  type?: string | null;
  question_text: string;
  options: string[] | null;
  correct_index: number | null;
  answer?: Record<string, unknown> | null;
  weight?: number | string;
  image_url?: string | null;
  image_caption?: string | null;
}): DraftQuestion {
  const type: QuestionType = isQuestionType(row.type) ? row.type : "pilihan_ganda";
  const options = Array.isArray(row.options) ? row.options : [];
  const answer = row.answer ?? {};
  const weight = Number(row.weight) || 1;
  const img: { image_url?: string; image_caption?: string } = {};
  if (row.image_url) img.image_url = row.image_url;
  if (row.image_caption) img.image_caption = row.image_caption;
  const base = { question_text: row.question_text, options, weight, ...img };
  switch (type) {
    case "pilihan_ganda":
      return { ...base, type, correct_index: row.correct_index ?? 0 };
    case "pilihan_ganda_kompleks": {
      const cis = Array.isArray(answer.correct_indexes) ? (answer.correct_indexes as unknown[]).map((x) => Number(x)).filter((x) => Number.isInteger(x)) : [row.correct_index ?? 0];
      return { ...base, type, correct_index: null, correct_indexes: cis };
    }
    case "benar_salah":
      return { ...base, type, correct_index: row.correct_index ?? 0, correct_value: typeof answer.value === "boolean" ? answer.value : (row.correct_index ?? 0) === 0 };
    case "menjodohkan": {
      const right = Array.isArray(answer.right_items) ? (answer.right_items as unknown[]).map((a) => String(a)) : [];
      const pairs = Array.isArray(answer.pairs) ? (answer.pairs as unknown[]).map((x) => Number(x)) : right.map((_, i) => i);
      return { ...base, type, correct_index: null, right_items: right, pairs };
    }
  }
}

export function normalizeTextAnswer(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Kredit jawaban siswa (0-1).
 * - PG tunggal / benar-salah: 1 bila tepat.
 * - PG kompleks: (benar dipilih - salah dipilih) / jumlah kunci, min 0.
 * - Menjodohkan: pasangan benar / total pasangan (kredit sebagian).
 * Jawaban menjodohkan: array pairs, pairs[i] = indeks kanan untuk kiri i.
 */
export function scoreAnswer(
  q: { type?: string | null; correct_index: number | null; answer?: Record<string, unknown> | null },
  answer: unknown
): number {
  const type: QuestionType = isQuestionType(q.type) ? q.type : "pilihan_ganda";
  const ans = q.answer ?? {};
  switch (type) {
    case "pilihan_ganda":
    case "benar_salah":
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
    case "menjodohkan": {
      if (!Array.isArray(answer)) return 0;
      const pairs = Array.isArray(ans.pairs) ? (ans.pairs as unknown[]).map((x) => Number(x)) : [];
      if (pairs.length === 0) return 0;
      let hits = 0;
      for (let i = 0; i < pairs.length; i++) {
        if (Number(answer[i]) === pairs[i]) hits += 1;
      }
      return hits / pairs.length;
    }
  }
}

export function isAnswerCorrect(
  q: { type?: string | null; correct_index: number | null; answer?: Record<string, unknown> | null },
  answer: unknown
): boolean {
  return scoreAnswer(q, answer) === 1;
}
