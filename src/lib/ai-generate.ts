/**
 * Generate soal dengan AI (Google Gemini) — semuanya berjalan di server,
 * kunci API tidak pernah dikirim ke browser.
 */
import { query } from "./db";
import {
  validateDraft,
  typeLabel,
  MAX_GENERATE_TOTAL,
  MAX_GENERATE_PER_TYPE,
  DIFFICULTIES,
  isDifficulty,
  type Difficulty,
  type DraftQuestion,
  type QuestionType,
} from "./question-types";

/** Diekspor ulang supaya route bisa mengimpor batas dan tingkat kesulitan dari satu tempat. */
export { MAX_GENERATE_TOTAL, MAX_GENERATE_PER_TYPE, isDifficulty, DIFFICULTIES };
export type { Difficulty };

/**
 * Model Gemini bawaan. Model lama (gemini-2.0-flash) sudah dipensiunkan
 * Google sehingga API mengembalikan 404 — karena itu nama model tidak
 * lagi dikunci di kode: admin bisa mengubahnya dari menu Data Sekolah &
 * Pengguna (Pengaturan AI) tanpa deploy ulang, atau lewat env GEMINI_MODEL.
 */
export const GEMINI_MODEL = "gemini-3.8-flash";

export function geminiUrlFor(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

/**
 * Cari nama model Gemini yang dipakai. Urutan: env GEMINI_MODEL dulu,
 * lalu pengaturan admin (settings.gemini_model), lalu bawaan di atas.
 */
export async function resolveGeminiModel(
  queryFn: QueryFn = query
): Promise<string> {
  const envModel = (process.env.GEMINI_MODEL ?? "").trim();
  if (envModel) return envModel;
  try {
    const r = await queryFn<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'gemini_model'`
    );
    const v = (r.rows[0]?.value ?? "").trim();
    if (v) return v;
  } catch {
    // Tabel settings belum ada / DB belum siap — pakai bawaan.
  }
  return GEMINI_MODEL;
}

/** Batas waktu panggilan Gemini (serverless-friendly). */
const GEMINI_TIMEOUT_MS = 55_000;

export type GenerateCounts = Record<QuestionType, number>;

export interface GenerateInput {
  subject: string;
  material: string;
  rombel: string;
  counts: GenerateCounts;
  difficulty: Difficulty;
  /** Jumlah gambar yang terdeteksi di bahan yang diunggah guru (0 bila tidak ada). */
  imageCount?: number;
}

/** Arahan tingkat kesulitan yang disisipkan ke prompt Gemini. */
const DIFFICULTY_GUIDE: Record<Difficulty, string> = {
  mudah:
    "Tingkat kesulitan: MUDAH — soal mengingat dan memahami dasar (fakta, definisi, contoh sederhana); hindari soal yang butuh penalaran berlapis.",
  sedang:
    "Tingkat kesulitan: SEDANG — soal pemahaman dan penerapan (menghubungkan konsep dan mengerjakan contoh dengan satu atau dua langkah).",
  sulit:
    "Tingkat kesulitan: SULIT — soal analisis dan penalaran (soal cerita multi-langkah, membedakan konsep yang mirip, atau menerapkan materi pada situasi baru).",
};

export interface GenerateResult {
  drafts: DraftQuestion[];
  /** Jumlah draf dari AI yang ditolak karena tidak valid. */
  rejected: number;
  /** Pesan penolakan (maks. beberapa pertama) untuk ditampilkan ke guru. */
  rejectedErrors: string[];
  /** Catatan untuk jenis soal yang panggilannya gagal (sebagian berhasil). */
  warnings: string[];
}

export type QueryFn = <T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
) => Promise<{ rows: T[]; rowCount: number | null }>;

/**
 * Cari kunci API Gemini. Urutan: variabel environment GEMINI_API_KEY dulu,
 * lalu kunci yang disimpan admin di tabel settings. Mengembalikan status
 * saja bila tidak ada kunci — nilai kunci tidak pernah bocor ke client.
 */
export async function resolveGeminiApiKey(
  queryFn: QueryFn = query
): Promise<{ configured: boolean; key: string | null; source: "env" | "settings" | null }> {
  const envKey = (process.env.GEMINI_API_KEY ?? "").trim();
  if (envKey) return { configured: true, key: envKey, source: "env" };
  try {
    const r = await queryFn<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'gemini_api_key'`
    );
    const v = (r.rows[0]?.value ?? "").trim();
    if (v) return { configured: true, key: v, source: "settings" };
  } catch {
    // Tabel settings belum ada / DB belum siap — anggap belum diatur.
  }
  return { configured: false, key: null, source: null };
}

/** Bangun prompt terstruktur (Bahasa Indonesia) untuk Gemini. */
export function buildAiPrompt(input: GenerateInput): string {
  const parts: string[] = [];
  if (input.counts.pilihan_ganda > 0)
    parts.push(`${input.counts.pilihan_ganda} soal pilihan ganda`);
  if (input.counts.pilihan_ganda_kompleks > 0)
    parts.push(`${input.counts.pilihan_ganda_kompleks} soal pilihan ganda kompleks`);
  if (input.counts.benar_salah > 0)
    parts.push(`${input.counts.benar_salah} soal pernyataan benar/salah`);
  if ((input.counts as Record<string, number>).menjodohkan > 0)
    parts.push(`${(input.counts as Record<string, number>).menjodohkan} soal menjodohkan`);
  const total = Object.values(input.counts).reduce((a, b) => a + b, 0);

  return [
    "Kamu adalah pembuat soal ujian sekolah yang teliti. Buat soal dalam Bahasa Indonesia",
    `untuk mata pelajaran ${input.subject}, kelas ${input.rombel}, dengan materi: ${input.material}.`,
    "",
    "Jika materi mengandung aksara Jawa (atau aksara daerah / huruf non-Latin lainnya), tulis aksara itu apa adanya di teks soal, pilihan jawaban, dan kunci jawaban — jangan dialihaksarakan ke huruf Latin. Contoh: aksara ꦲꦤꦕꦫꦏ tetap ditulis ꦲꦤꦕꦫꦏ.",
    "",
    `Buat tepat ${total} soal dengan komposisi berikut: ${parts.join(", ")}.`,
    "",
    DIFFICULTY_GUIDE[input.difficulty],
    "",
    "Aturan tiap jenis soal (WAJIB dipatuhi):",
    "- pilihan_ganda: tepat 4 pilihan jawaban (options), tepat 1 kunci jawaban (correct_index 0-3).",
    "- pilihan_ganda_kompleks: minimal 4 pilihan jawaban, minimal 2 kunci jawaban (correct_indexes, mis. [0, 2]).",
    "- benar_salah: satu pernyataan, lalu correct_value true bila pernyataan benar atau false bila salah.",
    "- menjodohkan: kolom kiri berisi 3-5 pernyataan (options), kolom kanan berisi jawaban pasangannya (right_items, jumlah sama), lalu pairs berisi pemetaan indeks kiri ke indeks kanan, mis. pairs [2, 0, 1] berarti pernyataan kiri 1 cocok dengan jawaban kanan 3, kiri 2 dengan kanan 1, kiri 3 dengan kanan 2. right_items harus diacak, jangan berurutan dengan options.",
    "",
    "Soal harus sesuai materi dan jelas, dan setiap soal harus mengikuti tingkat kesulitan di atas.",
    ...(input.imageCount && input.imageCount > 0
      ? [
          `Bahan yang diunggah guru memuat ${input.imageCount} gambar. Bila sebuah soal merujuk pada gambar di bahan, sebutkan gambar itu di teks soal (mis. "Perhatikan gambar berikut") — gambarnya akan dilampirkan guru ke soal itu setelah draf dibuat, jadi jangan menulis URL gambar apa pun di soal.`,
        ]
      : []),
    "Jangan sertakan penjelasan tambahan, pembuka, atau penutup — hanya JSON.",
    "",
    "Kembalikan HANYA sebuah array JSON dengan objek seperti contoh berikut:",
    JSON.stringify([
      {
        type: "pilihan_ganda",
        question_text: "Contoh pertanyaan?",
        options: ["A", "B", "C", "D"],
        correct_index: 1,
        weight: 1,
      },
      {
        type: "pilihan_ganda_kompleks",
        question_text: "Contoh pertanyaan kompleks?",
        options: ["A", "B", "C", "D"],
        correct_indexes: [0, 2],
        weight: 1,
      },
      {
        type: "benar_salah",
        question_text: "Contoh pernyataan.",
        correct_value: true,
        weight: 1,
      },
      {
        type: "menjodohkan",
        question_text: "Pasangkan tiap pernyataan dengan jawaban yang tepat.",
        options: ["Ibu kota Indonesia", "Ibu kota Jawa Barat", "Ibu kota Jawa Timur"],
        right_items: ["Surabaya", "Jakarta", "Bandung"],
        pairs: [1, 2, 0],
        weight: 1,
      },
    ]),
  ].join("\n");
}

/** Ambil JSON dari teks jawaban model (tahan terhadap pagar kode ```json). */
export function extractJsonFromText(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    // Cari array/objek JSON pertama di dalam teks.
    const start = t.search(/[\[{]/);
    if (start >= 0) {
      const candidate = t.slice(start);
      try {
        return JSON.parse(candidate);
      } catch {
        // Jawaban terpotong di tengah (batas token keluaran): ambil soal-soal
        // yang sudah lengkap, lalu tutup arraynya. Tanpa ini, satu jawaban
        // terpotong membuat SELURUH potongan gagal dan soal yang sudah
        // lengkap ikut hilang.
        const end = Math.max(
          candidate.lastIndexOf("]"),
          candidate.lastIndexOf("}")
        );
        if (end > 0) {
          const cut = candidate.slice(0, end + 1);
          const attempts = candidate.trimStart().startsWith("[")
            ? [cut + "]", cut]
            : [cut];
          for (const a of attempts) {
            try {
              return JSON.parse(a);
            } catch {
              // coba bentuk berikutnya
            }
          }
        }
      }
    }
    throw new Error(
      "Jawaban AI tidak dapat dibaca sebagai JSON. Coba generate ulang."
    );
  }
}

/**
 * Uraikan respons mentah Gemini menjadi draf soal tervalidasi.
 * Draf yang tidak valid dibuang dan dilaporkan jumlahnya, bukan membuat
 * seluruh generate gagal.
 */
export function parseGeminiResponse(data: unknown): GenerateResult {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Jawaban AI tidak dapat dibaca. Coba generate ulang.");
  }
  const d = data as Record<string, unknown>;
  const feedback = d.promptFeedback as Record<string, unknown> | undefined;
  if (typeof feedback?.blockReason === "string") {
    throw new Error(
      "Permintaan diblokir oleh filter keamanan AI. Ubah kata-kata materinya lalu coba lagi."
    );
  }
  const candidates = d.candidates as unknown[];
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error("AI tidak mengembalikan soal. Coba generate ulang.");
  }
  const parts = (
    candidates[0] as Record<string, unknown> | undefined
  )?.content as Record<string, unknown> | undefined;
  const partList = parts?.parts as unknown[];
  const text = Array.isArray(partList)
    ? partList
        .map((p) => (p as Record<string, unknown>)?.text)
        .filter((t): t is string => typeof t === "string")
        .join("\n")
    : "";
  if (!text.trim()) {
    throw new Error("AI mengembalikan jawaban kosong. Coba generate ulang.");
  }
  const parsed = extractJsonFromText(text);
  const rawList = Array.isArray(parsed)
    ? parsed
    : (parsed as Record<string, unknown>)?.questions;
  if (!Array.isArray(rawList)) {
    throw new Error(
      "Jawaban AI tidak berisi daftar soal. Coba generate ulang."
    );
  }
  const drafts: DraftQuestion[] = [];
  const rejectedErrors: string[] = [];
  for (const raw of rawList) {
    const v = validateDraft(raw);
    if (v.ok) {
      drafts.push(v.draft);
    } else {
      rejectedErrors.push(v.error);
    }
  }
  if (drafts.length === 0) {
    throw new Error(
      `Semua ${rawList.length} draf dari AI tidak valid (${rejectedErrors[0] ?? "format tidak sesuai"}). Coba generate ulang.`
    );
  }
  return {
    drafts,
    rejected: rejectedErrors.length,
    rejectedErrors: rejectedErrors.slice(0, 3),
    warnings: [],
  };
}

/** Terjemahkan kegagalan HTTP Gemini menjadi pesan berbahasa Indonesia. */
export function geminiHttpError(status: number, bodyText: string): Error {
  let detail = "";
  try {
    const j = JSON.parse(bodyText) as Record<string, unknown>;
    const err = j.error as Record<string, unknown> | undefined;
    if (typeof err?.message === "string") detail = err.message;
  } catch {
    // abaikan — pakai pesan umum
  }
  if (status === 400)
    return new Error(
      "Kunci API Gemini tidak valid. Periksa kembali kunci di pengaturan."
    );
  if (status === 403)
    return new Error(
      "Kunci API Gemini ditolak (akses tidak diizinkan). Periksa kunci dan pastikan API Generative Language aktif."
    );
  if (status === 404)
    return new Error(
      "Model AI tidak ditemukan. Hubungi admin — nama model di aplikasi mungkin sudah berubah."
    );
  if (status === 429)
    return new Error(
      "Kuota gratis Gemini sudah habis untuk saat ini. Tunggu beberapa saat lalu coba lagi."
    );
  if (status >= 500)
    return new Error(
      "Server AI sedang bermasalah. Coba lagi beberapa saat lagi."
    );
  return new Error(
    detail
      ? `Gagal menghubungi AI (${status}): ${detail}`
      : `Gagal menghubungi AI (kode ${status}). Coba lagi.`
  );
}

/** Satu panggilan ke Gemini untuk satu jenis soal. */
async function callGeminiOnce(
  input: GenerateInput,
  opts: {
    apiKey: string;
    model: string;
    fetchFn: typeof fetch;
    /** Batas waktu panggilan ini (percobaan ulang memakai batas lebih pendek). */
    timeoutMs?: number;
  }
): Promise<GenerateResult> {
  const { fetchFn, model } = opts;
  const url = geminiUrlFor(model);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    opts.timeoutMs ?? GEMINI_TIMEOUT_MS
  );
  let res: Response;
  try {
    res = await fetchFn(`${url}?key=${encodeURIComponent(opts.apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildAiPrompt(input) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          // 4096 token ternyata terlalu sempit: model yang menulis soal
          // panjang (pilihan panjang) bisa kehabisan token di
          // tengah array sehingga jawabannya terpotong. 8192 memberi
          // ruang untuk satu potongan 5 soal beserta penalaran "low".
          maxOutputTokens: 8192,
          // Gemini 3.x tidak lagi memakai temperature/top_p/top_k (diabaikan
          // atau ditolak, dan temperature rendah bisa membuat jawaban
          // berputar). Satu-satunya pengatur adalah thinkingLevel.
          // "low" = penalaran seminimal mungkin, tercepat & termurah —
          // cukup untuk soal yang polanya sudah ketat dan divalidasi.
          // Model lite tidak dikirimi thinkingConfig (penalarannya
          // memang sudah minimal).
          ...(model.toLowerCase().includes("lite")
            ? {}
            : { thinkingConfig: { thinkingLevel: "low" } }),
        },
      }),
      signal: controller.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") {
      throw new Error(
        "Permintaan ke AI kehabisan waktu. Coba lagi dengan jumlah soal lebih sedikit."
      );
    }
    throw new Error(
      "Tidak dapat menghubungi layanan AI. Periksa koneksi internet lalu coba lagi."
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw geminiHttpError(res.status, bodyText);
  }
  const data: unknown = await res.json().catch(() => null);
  return parseGeminiResponse(data);
}

const TYPE_ORDER: QuestionType[] = [
  "pilihan_ganda",
  "pilihan_ganda_kompleks",
  "benar_salah",
  "menjodohkan",
];

function singleTypeCounts(type: QuestionType, n: number): GenerateCounts {
  const counts: GenerateCounts = {
    pilihan_ganda: 0,
    pilihan_ganda_kompleks: 0,
    benar_salah: 0,
    menjodohkan: 0,
  };
  counts[type] = n;
  return counts;
}

/**
 * Ukuran maksimal satu panggilan Gemini per jenis soal.
 * Satu panggilan yang meminta 10 soal sekaligus membuat model berpikir
 * dan menulis lama sampai melewati batas token keluaran — dan yang
 * lebih licik: model kadang mengembalikan array JSON yang VALID tapi
 * hanya berisi sebagian soal yang diminta (mis. diminta 10, kembali 5),
 * tanpa error apa pun. Dulu hasil kurang itu diterima begitu saja, jadi
 * minta 40 bisa pulang 20 tanpa penjelasan. Potongan 5 soal jauh lebih
 * aman (selesai dalam belasan detik, jarang terpotong), dan kekurangan
 * kini dikejar lewat percobaan ulang di generateChunk.
 */
const CHUNK_SIZE: Record<QuestionType, number> = {
  pilihan_ganda: 5,
  pilihan_ganda_kompleks: 5,
  benar_salah: 5,
  menjodohkan: 5,
};

function splitCount(n: number, size: number): number[] {
  const out: number[] = [];
  let rest = n;
  while (rest > 0) {
    const take = Math.min(size, rest);
    out.push(take);
    rest -= take;
  }
  return out;
}

/**
 * Satu potongan generate, dengan satu kali percobaan ulang.
 *
 * Dua kekurangan yang dulu membuat "minta 40, pulang 20":
 * 1. Model mengembalikan array valid tapi kurang dari yang diminta
 *    (diminta 5, kembali 3) — tanpa error, jadi diterima begitu saja.
 *    Kini kekurangannya dikejar sekali lagi, meminta sejumlah soal
 *    yang masih kurang, lalu hasilnya digabung (duplikat teks soal
 *    yang sama dibuang).
 * 2. Panggilan gagal (timeout / jawaban rusak) langsung menggugurkan
 *    potongan itu. Kini dicoba sekali lagi dengan batas waktu lebih
 *    pendek (20 detik) supaya masih muat di batas 60 detik route.
 * Bila percobaan ulang pun gagal, yang sudah ada tetap dikembalikan
 * dan kekurangannya dilaporkan lewat peringatan di generateDraftQuestions.
 */
async function generateChunk(
  input: GenerateInput,
  opts: { apiKey: string; model: string; fetchFn: typeof fetch },
  type: QuestionType,
  requested: number
): Promise<GenerateResult> {
  const counts = singleTypeCounts(type, requested);
  let first: GenerateResult;
  try {
    first = await callGeminiOnce({ ...input, counts }, opts);
  } catch {
    first = await callGeminiOnce(
      { ...input, counts },
      { ...opts, timeoutMs: 20_000 }
    );
  }
  const drafts = [...first.drafts];
  let rejected = first.rejected;
  const rejectedErrors = [...first.rejectedErrors];
  if (drafts.length >= requested) {
    return { drafts, rejected, rejectedErrors, warnings: [] };
  }
  try {
    const retry = await callGeminiOnce(
      { ...input, counts: singleTypeCounts(type, requested - drafts.length) },
      { ...opts, timeoutMs: 20_000 }
    );
    rejected += retry.rejected;
    rejectedErrors.push(...retry.rejectedErrors);
    const seen = new Set(
      drafts.map((d) => d.question_text.trim().toLowerCase())
    );
    for (const d of retry.drafts) {
      const key = d.question_text.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        drafts.push(d);
      }
    }
  } catch {
    // Percobaan ulang gagal — kembalikan yang sudah ada.
  }
  return { drafts, rejected, rejectedErrors, warnings: [] };
}

/**
 * Panggil Gemini dan kembalikan draf soal tervalidasi.
 * Tiap jenis soal dipecah jadi potongan kecil (maks. 5 soal) yang
 * dipanggil serentak: satu panggilan besar untuk 40 soal membuat model
 * berpikir lama sampai melewati batas 60 detik serverless, dan satu
 * jenis yang lambat menggagalkan seluruh batch. Potongan kecil selesai
 * dalam belasan detik, dan kekurangannya dikejar lewat percobaan ulang
 * (lihat generateChunk). Bila satu potongan gagal total, potongan lain
 * yang berhasil tetap dikembalikan beserta catatannya.
 * fetchFn dapat diganti (untuk pengujian) — default fetch global.
 */
export async function generateDraftQuestions(
  input: GenerateInput,
  opts: { apiKey: string; fetchFn?: typeof fetch; model?: string; queryFn?: QueryFn }
): Promise<GenerateResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const model = opts.model ?? (await resolveGeminiModel(opts.queryFn));
  const jobs: { type: QuestionType; promise: Promise<GenerateResult> }[] = [];
  for (const type of TYPE_ORDER) {
    const n = input.counts[type];
    if (n <= 0) continue;
    for (const chunk of splitCount(n, CHUNK_SIZE[type])) {
      jobs.push({
        type,
        promise: generateChunk(
          { ...input, counts: singleTypeCounts(type, chunk) },
          { apiKey: opts.apiKey, model, fetchFn },
          type,
          chunk
        ),
      });
    }
  }
  if (jobs.length === 0) {
    throw new Error("Pilih minimal 1 soal untuk dibuat.");
  }
  const settled = await Promise.allSettled(jobs.map((j) => j.promise));
  const drafts: DraftQuestion[] = [];
  let rejected = 0;
  const rejectedErrors: string[] = [];
  const failures: Error[] = [];
  // Per jenis: berapa soal diminta, berapa yang berhasil, error pertama.
  const perType = new Map<
    QuestionType,
    { requested: number; got: number; firstError: Error | null }
  >();
  for (const type of TYPE_ORDER) {
    if (input.counts[type] > 0) {
      perType.set(type, { requested: input.counts[type], got: 0, firstError: null });
    }
  }
  settled.forEach((s, i) => {
    const type = jobs[i].type;
    const stat = perType.get(type)!;
    if (s.status === "fulfilled") {
      drafts.push(...s.value.drafts);
      stat.got += s.value.drafts.length;
      rejected += s.value.rejected;
      rejectedErrors.push(...s.value.rejectedErrors);
    } else {
      const err =
        s.reason instanceof Error ? s.reason : new Error("Gagal membuat soal.");
      failures.push(err);
      if (!stat.firstError) stat.firstError = err;
    }
  });
  const warnings: string[] = [];
  for (const [type, stat] of perType) {
    if (!stat.firstError) {
      // Tidak ada error, tapi hasilnya kurang dari yang diminta — dulu
      // ini diam-diam saja, sekarang dilaporkan dengan angka pastinya.
      if (stat.got < stat.requested) {
        warnings.push(
          `${typeLabel(type)}: hanya ${stat.got} dari ${stat.requested} soal berhasil dibuat. Coba generate ulang untuk sisanya.`
        );
      }
      continue;
    }
    if (stat.got === 0) {
      warnings.push(`${typeLabel(type)}: ${stat.firstError.message}`);
    } else {
      warnings.push(
        `${typeLabel(type)}: sebagian gagal — ${stat.got} dari ${stat.requested} soal berhasil dibuat. Coba lagi untuk sisanya.`
      );
    }
  }
  if (drafts.length === 0 && failures.length > 0) {
    throw failures[0];
  }
  return {
    drafts,
    rejected,
    rejectedErrors: rejectedErrors.slice(0, 3),
    warnings,
  };
}
