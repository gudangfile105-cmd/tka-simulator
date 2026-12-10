/**
 * Generate soal dengan AI (Google Gemini) — semuanya berjalan di server,
 * kunci API tidak pernah dikirim ke browser.
 */
import {
  BIN_COMPETENCIES,
  FORBIDDEN_MATH_TOPICS,
  MATH_ELEMENTS,
  MATH_LEVELS,
} from "./tka-framework";
import { query } from "./db";
import {
  validateDraft,
  typeLabel,
  MAX_GENERATE_TOTAL,
  MAX_GENERATE_PER_TYPE,
  DIFFICULTIES,
  isDifficulty,
  categoryLabels,
  type Difficulty,
  type DraftQuestion,
  type QuestionType,
} from "./question-types";
import { normalizeMathText } from "./math-text";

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
  /**
   * Daftar gambar bahan beserta halaman dan konteks teks di sekitarnya,
   * supaya AI bisa mengaitkan gambar ke soal yang bersangkutan.
   * index 0 = "Gambar 1" — AI mengembalikannya sebagai `image_index`.
   */
  images?: { index: number; page?: number; context?: string }[];
  /** Teks soal yang SUDAH dibuat (untuk "Lanjutkan sisa"): soal baru
   *  tidak boleh sama dengan teks-teks ini. */
  existingTexts?: string[];
  /**
   * Pilihan kerangka TKA 2026 (Perkaban BSKAP 047/H/AN/2025).
   * - Bahasa Indonesia: competency + subCompetency (tanpa level L1/L2/L3).
   * - Matematika: element + cognitiveLevel (L1/L2/L3).
   * Kosong = semua kompetensi/unsur/level dalam mapel itu.
   */
  tka?: {
    competency?: string;
    subCompetency?: string;
    element?: string;
    cognitiveLevel?: string;
  };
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
  /** Jumlah yang diminta / didapat / masih kurang, per jenis soal. */
  requested: GenerateCounts;
  got: GenerateCounts;
  missing: GenerateCounts;
  /** Benar bila ada panggilan yang kena batas kuota Gemini (429). */
  quotaExhausted: boolean;
  /** Benar bila ada soal yang masih kurang (missing > 0). */
  incomplete: boolean;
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

/** Bangun prompt terstruktur (Bahasa Indonesia) untuk Gemini.
 * Kerangka: TKA 2026 jenjang SD/MI, Perkaban BSKAP No. 047/H/AN/2025.
 * Hanya 3 bentuk resmi — PG sederhana, PGK MCMA, PGK Kategori.
 * Menjodohkan TIDAK PERNAH diminta. */
export function buildAiPrompt(input: GenerateInput): string {
  const parts: string[] = [];
  if (input.counts.pilihan_ganda > 0)
    parts.push(`${input.counts.pilihan_ganda} soal pilihan ganda`);
  if (input.counts.pilihan_ganda_kompleks > 0)
    parts.push(`${input.counts.pilihan_ganda_kompleks} soal pilihan ganda kompleks (MCMA)`);
  if (input.counts.pgk_kategori > 0)
    parts.push(`${input.counts.pgk_kategori} soal PGK kategori`);
  const total = Object.values(input.counts).reduce((a, b) => a + b, 0);
  const tka = input.tka ?? {};
  const isBin = input.subject === "Bahasa Indonesia";

  const framework: string[] = [
    "KERANGKA RESMI: Tes Kemampuan Akademik (TKA) 2026 jenjang SD/MI, Kelas VI, sesuai Perkaban BSKAP No. 047/H/AN/2025. Hanya ada 2 mata uji: Bahasa Indonesia (membaca saja) dan Matematika. Bentuk soal resmi HANYA 3: (1) pilihan ganda sederhana, (2) pilihan ganda kompleks model MCMA, (3) pilihan ganda kompleks model kategori. JANGAN PERNAH membuat soal menjodohkan, isian, uraian, atau esai — bentuk itu tidak ada di TKA.",
    "Soal boleh berbentuk soal tunggal atau soal grup: 2-3 soal yang memakai satu stimulus yang sama (satu teks bacaan, satu gambar/diagram batang/piktogram/tabel frekuensi, atau satu infografik).",
  ];

  if (isBin) {
    const comp = BIN_COMPETENCIES.find((c) => c.value === tka.competency);
    framework.push(
      "MATA UJI: Bahasa Indonesia — MEMBACA SAJA. Jangan membuat soal tata bahasa, menulis, atau ejaan. Teks: teks informasi (fakta sederhana, skala lokal/nasional) atau teks fiksi (latar konkret, tokoh datar, satu konflik dengan penyelesaian tertutup, alur maju, sudut pandang orang pertama). Panjang teks 150-200 kata (kecuali puisi); kalimat 3-7 kata dengan pola SPOK; kosakata konkret dan sebagian besar denotatif."
    );
    framework.push(
      "KOMPETENSI MEMBACA (pilih sesuai permintaan): (1) Pemahaman Tekstual — kosakata umum/khusus; identifikasi objek dari kosakata; susun kembali informasi sebagai ikhtisar/bagan; informasi tersurat. (2) Pemahaman Inferensial — ide pokok, gagasan pendukung, amanat, tokoh, peristiwa, dan/atau nilai; perubahan sederhana pada objek/karakter/latar; makna ungkapan. (3) Evaluasi dan Apresiasi — relevansi peristiwa dengan kehidupan sehari-hari; kesesuaian antarunsur/antarinformasi; respons emosional terhadap teks fiksi."
    );
    if (comp) {
      framework.push(
        `BATASI soal HANYA pada kompetensi ${comp.label}: ${comp.description}` +
          (tka.subCompetency ? ` Sub-kompetensi yang dituju: ${tka.subCompetency}.` : "")
      );
    }
    framework.push(
      "Bahasa Indonesia TIDAK memakai level kognitif L1/L2/L3 — level itu hanya untuk Matematika. Jangan menuliskan L1, L2, atau L3 pada soal Bahasa Indonesia."
    );
  } else {
    const el = MATH_ELEMENTS.find((e) => e.value === tka.element);
    const lv = MATH_LEVELS.find((l) => l.value === tka.cognitiveLevel);
    framework.push(
      "MATA UJI: Matematika — mengukur pemahaman fakta, konsep, prinsip, dan prosedur matematika serta pemecahan masalah, dalam konteks matematika dan kehidupan sehari-hari (pribadi, keluarga, lingkungan sekitar). Kemampuan yang diukur: pengetahuan matematika; representasi matematis; penalaran; pemecahan masalah matematis; koneksi matematis."
    );
    framework.push(
      "UNSUR MATERI (hanya ini): (1) Bilangan — " +
        MATH_ELEMENTS[0].topics +
        " (2) Geometri dan Pengukuran — " +
        MATH_ELEMENTS[1].topics +
        " (3) Data — " +
        MATH_ELEMENTS[2].topics
    );
    framework.push(
      "TOPIK YANG DILARANG KERAS — jangan pernah membuat soal tentang: " +
        FORBIDDEN_MATH_TOPICS.join(", ") +
        ". Topik-topik itu hanya ada di jenjang SMP, bukan SD."
    );
    framework.push(
      "LEVEL KOGNITIF (Matematika saja): L1 Pengetahuan dan Pemahaman — menghitung; memahami informasi dari grafik/tabel/diagram/infografik; mengelompokkan; mengidentifikasi. L2 Aplikasi — memodelkan masalah kontekstual menjadi kalimat matematika; mengaplikasikan rumus pada masalah yang sudah dikenal/rutin; menginterpretasikan makna. L3 Penalaran — menganalisis hubungan antarkonsep; memecahkan masalah baru/tidak rutin dengan mengaitkan beberapa konsep; mengevaluasi strategi dan solusi; menyimpulkan secara valid."
    );
    if (el) framework.push(`BATASI soal HANYA pada unsur ${el.label}: ${el.topics}`);
    if (lv) framework.push(`BATASI soal HANYA pada level kognitif ${lv.label}: ${lv.description}`);
  }

  return [
    "Kamu adalah pembuat soal ujian sekolah yang teliti. Buat soal dalam Bahasa Indonesia",
    `untuk mata pelajaran ${input.subject}, kelas ${input.rombel}, dengan materi: ${input.material}.`,
    "",
    ...framework,
    "",
    "Jika materi mengandung aksara Jawa (atau aksara daerah / huruf non-Latin lainnya), tulis aksara itu apa adanya di teks soal, pilihan jawaban, dan kunci jawaban — jangan dialihaksarakan ke huruf Latin. Contoh: aksara ꦲꦤꦕꦫꦏ tetap ditulis ꦲꦤꦕꦫꦏ.",
    "",
    "SIMBOL MATEMATIKA — WAJIB, tanpa kecuali (ini yang paling sering salah):",
    "- Pecahan SELALU ditulis dengan garis per ASLI memakai LaTeX \\frac{a}{b}: \\frac{1}{2}, \\frac{3}{4}, \\frac{5}{8}. JANGAN PERNAH menulis pecahan dengan garis miring seperti \"1/2\" atau \"3/4\" — garis miring BUKAN garis per. PENTING: di dalam JSON, tulis pecahan dengan DUA backslash (\\\\frac{3}{4}) — satu backslash saja di JSON akan rusak menjadi karakter aneh (huruf f hilang).",
    "- Perkalian memakai × (mis. 12 × 3), BUKAN huruf x dan BUKAN tanda *.",
    "- Pembagian memakai ÷ (mis. 24 ÷ 4), BUKAN garis miring / dan BUKAN titik dua :.",
    "- Pengurangan memakai tanda minus − (mis. 5 − 2), BUKAN tanda hubung -.",
    "- Gunakan simbol yang benar bila perlu: = < > ≤ ≥ % √ ² ³ °. Contoh soal yang benar: \"Hasil dari \\frac{1}{2} + \\frac{1}{4} adalah …\" dengan pilihan \"\\frac{3}{4}\", \"\\frac{2}{6}\", \"\\frac{1}{8}\", \"\\frac{4}{4}\".",
    "",
    `Buat tepat ${total} soal dengan komposisi berikut: ${parts.join(", ")}.`,
    "",
    DIFFICULTY_GUIDE[input.difficulty],
    "",
    "Aturan tiap jenis soal (WAJIB dipatuhi):",
    "- pilihan_ganda: tepat 4 pilihan jawaban (options), tepat 1 kunci jawaban (correct_index 0-3).",
    "- pilihan_ganda_kompleks: minimal 4 pilihan jawaban, minimal 2 kunci jawaban (correct_indexes, mis. [0, 2]).",
    "- pgk_kategori: question_text berisi perintah menilai (mis. \"Tentukan Benar atau Salah untuk setiap pernyataan berikut!\"), options berisi 2-5 pernyataan, category_pair salah satu dari \"benar_salah\", \"sesuai_tidak\", \"mendukung_tidak\", \"setuju_tidak\", dan correct_values berisi satu boolean per pernyataan (true = label pertama, mis. Benar; false = label kedua, mis. Salah).",
    "",
    "PEMBAHASAN (WAJIB untuk SETIAP soal, semua jenis): sertakan field \"explanation\" berisi 1-2 kalimat singkat berbahasa Indonesia level SD yang menjelaskan MENGAPA kunci jawaban itu benar (mis. langkah hitungnya, atau alasan dari teks). Pembahasan ini ditampilkan ke akun sekolah bersama kunci jawaban, jadi tulis dengan bahasa yang mudah dipahami anak SD. Jangan mengosongkan explanation.",
    "",
    "Soal harus sesuai materi dan jelas, dan setiap soal harus mengikuti tingkat kesulitan di atas.",
    ...(input.images && input.images.length > 0
      ? [
          `Bahan yang diunggah guru memuat ${input.images.length} gambar (sudah dikecilkan, siap dilampirkan ke soal):`,
          ...input.images.map(
            (im) =>
              `- Gambar ${im.index + 1}${im.page ? ` (halaman ${im.page})` : ""}${im.context ? `: teks di sekitarnya — "${im.context}"` : ""}`
          ),
          "Bila sebuah soal memakai salah satu gambar di atas, sebutkan gambar itu di teks soal (mis. \"Perhatikan gambar berikut\") DAN isi field \"image_index\" dengan nomor gambarnya (0 untuk Gambar 1, 1 untuk Gambar 2, dst.). Bila soal tidak memakai gambar apa pun, isi \"image_index\" dengan null. JANGAN menulis URL gambar apa pun di soal — gambar dilampirkan otomatis dari nomor itu.",
        ]
      : input.imageCount && input.imageCount > 0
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
        question_text: "Hasil dari \\frac{1}{2} + \\frac{1}{4} adalah …",
        options: ["\\frac{3}{4}", "\\frac{2}{6}", "\\frac{1}{8}", "\\frac{4}{4}"],
        correct_index: 0,
        explanation: "Samakan penyebut menjadi 4: \\frac{1}{2} = \\frac{2}{4}, lalu \\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}.",
        image_index: null,
        weight: 1,
      },
      {
        type: "pilihan_ganda",
        question_text: "Contoh pertanyaan?",
        options: ["A", "B", "C", "D"],
        correct_index: 1,
        explanation: "Jawaban B benar karena sesuai dengan isi bacaan.",
        weight: 1,
      },
      {
        type: "pilihan_ganda_kompleks",
        question_text: "Contoh pertanyaan kompleks?",
        options: ["A", "B", "C", "D"],
        correct_indexes: [0, 2],
        explanation: "A dan C benar karena keduanya disebutkan dalam teks, sedangkan B dan D tidak.",
        weight: 1,
      },
      {
        type: "pgk_kategori",
        question_text: "Tentukan Benar atau Salah untuk setiap pernyataan berikut!",
        options: ["Pernyataan pertama.", "Pernyataan kedua.", "Pernyataan ketiga."],
        category_pair: "benar_salah",
        correct_values: [true, false, true],
        explanation: "Pernyataan pertama dan ketiga sesuai isi teks, sedangkan pernyataan kedua bertentangan dengan teks.",
        weight: 1,
      },
    ]),
  ].join("\n");
}


/**
 * Lindungi perintah LaTeX dari JSON.parse.
 *
 * Akar masalah: di JSON, "\f" = form-feed, "\t" = tab, "\n" = newline,
 * "\b" = backspace, "\r" = carriage return. Gemini menulis "\frac{3}{4}"
 * dengan satu backslash; JSON.parse mengubah "\f" menjadi U+000C dan
 * huruf "f" hilang -> "\x0Crac{3}{4}" (tampil ▲rac{3}{4}). "\times"
 * jadi tab + "imes". Karena itu, SEBELUM JSON.parse, setiap backslash
 * tunggal di depan nama perintah LaTeX digandakan menjadi "\\frac",
 * yang JSON.parse kembalikan sebagai "\frac" yang utuh. Backslash yang
 * sudah ganda (JSON yang benar) tidak disentuh (lookbehind), dan escape
 * JSON yang sah (\n, \t, \", \\, \u...) yang bukan perintah LaTeX
 * juga tidak disentuh.
 */
const LATEX_COMMANDS =
  "frac|dfrac|tfrac|times|div|leq|geq|neq|sqrt|pi|alpha|beta|gamma|delta|theta|lambda|mu|sigma|phi|omega|cdot|pm|mp|infty|approx|equiv|propto|sum|prod|int|lim|sin|cos|tan|log|ln|exp|min|max|deg|over|text|mathrm|mathbf|left|right|begin|end|hline|dots|ldots|cdots|vdots|ddots|in|subset|supset|cap|cup|notin|forall|exists|partial|nabla|angle|perp|parallel|cong|sim|simeq|ll|gg|prec|succ|preceq|succeq|oplus|otimes|odot|circ|bullet|ast|star|dagger|ddagger|prime|aleph|hbar|ell|top|bot|bar|hat|vec|dot|ddot|tilde|check|breve|acute|grave";
export function escapeLatexInJson(text: string): string {
  const re = new RegExp(`(?<!\\\\)\\\\(${LATEX_COMMANDS})(?![A-Za-z])`, "g");
  return text.replace(re, "\\\\$1");
}
/** JSON.parse yang aman untuk jawaban Gemini (coba lindungi LaTeX dulu, lalu mentah). */
function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(escapeLatexInJson(text));
  } catch {
    return JSON.parse(text);
  }
}

/** Ambil JSON dari teks jawaban model (tahan terhadap pagar kode ```json). */
export function extractJsonFromText(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  try {
    return safeJsonParse(t);
  } catch {
    // Cari array/objek JSON pertama di dalam teks.
    const start = t.search(/[\[{]/);
    if (start >= 0) {
      const candidate = t.slice(start);
      try {
        return safeJsonParse(candidate);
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
              return safeJsonParse(a);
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

/** Hitung jumlah draf per jenis soal. */
export function countsOf(drafts: DraftQuestion[]): GenerateCounts {
  const c: GenerateCounts = {
    pilihan_ganda: 0,
    pilihan_ganda_kompleks: 0,
    pgk_kategori: 0,
  };
  for (const d of drafts) c[d.type] = (c[d.type] ?? 0) + 1;
  return c;
}

function zeroCounts(): GenerateCounts {
  return { pilihan_ganda: 0, pilihan_ganda_kompleks: 0, pgk_kategori: 0 };
}

function totalCounts(c: GenerateCounts): number {
  return c.pilihan_ganda + c.pilihan_ganda_kompleks + c.pgk_kategori;
}

/** Apakah error ini akibat batas kuota/rate-limit Gemini (HTTP 429)? */
export function isRateLimitError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const rec = e as Record<string, unknown>;
  if (rec.status === 429) return true;
  const msg = typeof rec.message === "string" ? rec.message : "";
  return /kuota/i.test(msg);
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
  const got = countsOf(drafts);
  return {
    drafts,
    rejected: rejectedErrors.length,
    rejectedErrors: rejectedErrors.slice(0, 3),
    warnings: [],
    requested: got,
    got,
    missing: zeroCounts(),
    quotaExhausted: false,
    incomplete: false,
  };
}

/** Terjemahkan kegagalan HTTP Gemini menjadi pesan berbahasa Indonesia.
 *  Status HTTP dilekatkan di error (err.status) supaya pemanggil bisa
 *  membedakan 429 (kuota/rate-limit) dari kegagalan lain. */
export function geminiHttpError(status: number, bodyText: string): Error {
  let detail = "";
  try {
    const j = JSON.parse(bodyText) as Record<string, unknown>;
    const err = j.error as Record<string, unknown> | undefined;
    if (typeof err?.message === "string") detail = err.message;
  } catch {
    // abaikan — pakai pesan umum
  }
  let msg: string;
  if (status === 400)
    msg =
      "Kunci API Gemini tidak valid. Periksa kembali kunci di pengaturan.";
  else if (status === 403)
    msg =
      "Kunci API Gemini ditolak (akses tidak diizinkan). Periksa kunci dan pastikan API Generative Language aktif.";
  else if (status === 404)
    msg =
      "Model AI tidak ditemukan. Hubungi admin — nama model di aplikasi mungkin sudah berubah.";
  else if (status === 429)
    msg =
      "Kuota gratis Gemini sudah habis untuk saat ini. Tunggu beberapa saat lalu coba lagi.";
  else if (status >= 500)
    msg = "Server AI sedang bermasalah. Coba lagi beberapa saat lagi.";
  else
    msg = detail
      ? `Gagal menghubungi AI (${status}): ${detail}`
      : `Gagal menghubungi AI (kode ${status}). Coba lagi.`;
  const e = new Error(msg);
  (e as Error & { status?: number }).status = status;
  return e;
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
  "pgk_kategori",
];

function singleTypeCounts(type: QuestionType, n: number): GenerateCounts {
  const counts: GenerateCounts = {
    pilihan_ganda: 0,
    pilihan_ganda_kompleks: 0,
    pgk_kategori: 0,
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
  pgk_kategori: 5,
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
 * Jeda antar panggilan Gemini (milidetik). Panggilan paralel 6 potong
 * sekaligus membuat kuota gratis Gemini (429) langsung habis — karena
 * itu potongan kini dijalankan BERURUTAN, satu demi satu, dengan jeda
 * 3 detik antar panggilan.
 */
export const CHUNK_PAUSE_MS = 3_000;
/** Batas waktu lunak satu kali generate (agar muat di batas 60 detik
 *  serverless Vercel): bila tercapai, draf yang sudah ada dikembalikan
 *  beserta jumlah yang masih kurang — guru melanjutkan dengan tombol
 *  "Lanjutkan Sisa", bukan mengulang dari awal. */
export const GENERATE_DEADLINE_MS = 50_000;
/** Percobaan per potongan: 1 panggilan awal + 3 kali ulangan. */
const MAX_ATTEMPTS_PER_CHUNK = 4;
/** Jeda ulang bila kena 429 (kuota/rate-limit): 15 dtk, 30 dtk, 60 dtk. */
const RATE_LIMIT_BACKOFF_MS = [15_000, 30_000, 60_000];
/** Jeda ulang bila gagal biasa (timeout/jawaban rusak): 2, 4, 8 dtk. */
const RETRY_BACKOFF_MS = [2_000, 4_000, 8_000];

type SleepFn = (ms: number) => Promise<void>;
const defaultSleep: SleepFn = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Satu potongan generate (satu jenis soal, sejumlah yang diminta),
 * dengan percobaan ulang sampai 3 kali.
 *
 * - Model mengembalikan kurang dari yang diminta -> kekurangan dikejar
 *   lagi dengan meminta TEPAT jumlah yang masih kurang (duplikat teks
 *   soal dibuang, termasuk terhadap soal yang sudah ada dari generate
 *   sebelumnya — untuk "Lanjutkan Sisa").
 * - Panggilan gagal -> diulang; bila kena 429, jedanya panjang
 *   (15/30/60 detik) karena kuota gratis memang perlu waktu pulih.
 * - Bila batas waktu lunak tercapai, berhenti dan kembalikan yang
 *   sudah ada beserta tandanya — pemanggil melaporkan kekurangan
 *   pastinya, bukan mengklaim jumlah penuh.
 */
async function generateChunk(
  input: GenerateInput,
  opts: { apiKey: string; model: string; fetchFn: typeof fetch; sleepFn: SleepFn; deadlineAt: number },
  type: QuestionType,
  requested: number,
  seen: Set<string>
): Promise<{
  drafts: DraftQuestion[];
  rejected: number;
  rejectedErrors: string[];
  quotaExhausted: boolean;
  lastError: Error | null;
}> {
  const drafts: DraftQuestion[] = [];
  let rejected = 0;
  const rejectedErrors: string[] = [];
  let quotaExhausted = false;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_CHUNK; attempt++) {
    const missing = requested - drafts.length;
    if (missing <= 0) break;
    if (Date.now() >= opts.deadlineAt) break;
    try {
      const res = await callGeminiOnce(
        { ...input, counts: singleTypeCounts(type, missing) },
        {
          ...opts,
          timeoutMs: attempt === 1 ? GEMINI_TIMEOUT_MS : 20_000,
        }
      );
      lastError = null;
      rejected += res.rejected;
      rejectedErrors.push(...res.rejectedErrors);
      for (const d of res.drafts) {
        const key = normalizeKey(d.question_text);
        if (!seen.has(key)) {
          seen.add(key);
          drafts.push(d);
        }
      }
      if (drafts.length >= requested) break;
      // Masih kurang -> kejar lagi; beri jeda singkat sebelum ulang.
      if (attempt < MAX_ATTEMPTS_PER_CHUNK && Date.now() < opts.deadlineAt) {
        await opts.sleepFn(CHUNK_PAUSE_MS);
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error("Gagal membuat soal.");
      lastError = err;
      if (isRateLimitError(err)) {
        quotaExhausted = true;
        const wait =
          RATE_LIMIT_BACKOFF_MS[Math.min(attempt - 1, RATE_LIMIT_BACKOFF_MS.length - 1)];
        // Bila menunggu sampai kuota pulih melewati batas waktu, berhenti:
        // draf yang sudah ada tetap dikembalikan beserta kekurangan pastinya.
        if (Date.now() + wait > opts.deadlineAt) break;
        if (attempt < MAX_ATTEMPTS_PER_CHUNK) await opts.sleepFn(wait);
      } else {
        if (attempt >= MAX_ATTEMPTS_PER_CHUNK) break;
        const wait =
          RETRY_BACKOFF_MS[Math.min(attempt - 1, RETRY_BACKOFF_MS.length - 1)];
        if (Date.now() + wait > opts.deadlineAt) break;
        await opts.sleepFn(wait);
      }
    }
  }
  return { drafts, rejected, rejectedErrors, quotaExhausted, lastError };
}

/**
 * Panggil Gemini dan kembalikan draf soal tervalidasi.
 *
 * BERURUTAN (bukan paralel): satu panggilan Gemini pada satu waktu,
 * dengan jeda 3 detik antar panggilan — supaya kuota gratis Gemini
 * tidak langsung habis (429) seperti saat 6 potongan ditembakkan
 * serentak. Tiap potongan dikejar sampai jumlah yang diminta (maks.
 * 4 panggilan per potongan, backoff panjang untuk 429). Bila satu
 * generate 30 soal tidak muat dalam batas waktu serverless, yang
 * sudah berhasil dikembalikan beserta jumlah yang masih kurang per
 * jenis (missing) dan tombol "Lanjutkan Sisa" di UI — tidak pernah
 * mengklaim 30 bila yang dibuat hanya 7.
 * fetchFn/sleepFn dapat diganti (untuk pengujian) — default fetch
 * global dan setTimeout asli.
 */
export async function generateDraftQuestions(
  input: GenerateInput,
  opts: {
    apiKey: string;
    fetchFn?: typeof fetch;
    model?: string;
    queryFn?: QueryFn;
    sleepFn?: SleepFn;
    pauseMs?: number;
    deadlineMs?: number;
  }
): Promise<GenerateResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const sleepFn = opts.sleepFn ?? defaultSleep;
  const pauseMs = opts.pauseMs ?? CHUNK_PAUSE_MS;
  const deadlineMs = opts.deadlineMs ?? GENERATE_DEADLINE_MS;
  const startedAt = Date.now();
  const deadlineAt = startedAt + deadlineMs;
  const model = opts.model ?? (await resolveGeminiModel(opts.queryFn));
  const seen = new Set(
    (input.existingTexts ?? []).map((t) => normalizeKey(t))
  );

  const requested: GenerateCounts = { ...input.counts };
  if (totalCounts(requested) < 1) {
    throw new Error("Pilih minimal 1 soal untuk dibuat.");
  }
  const got: GenerateCounts = zeroCounts();
  const drafts: DraftQuestion[] = [];
  let rejected = 0;
  const rejectedErrors: string[] = [];
  const failures: Error[] = [];
  let quotaExhausted = false;
  const perTypeError = new Map<QuestionType, Error | null>();

  let firstJob = true;
  outer: for (const type of TYPE_ORDER) {
    const n = input.counts[type];
    if (n <= 0) continue;
    for (const chunk of splitCount(n, CHUNK_SIZE[type])) {
      if (Date.now() >= deadlineAt) break outer;
      // Jeda antar panggilan (bukan sebelum panggilan pertama).
      if (!firstJob) await sleepFn(pauseMs);
      firstJob = false;
      if (Date.now() >= deadlineAt) break outer;
      const res = await generateChunk(
        input,
        { apiKey: opts.apiKey, model, fetchFn, sleepFn, deadlineAt },
        type,
        chunk,
        seen
      );
      drafts.push(...res.drafts);
      got[type] += res.drafts.length;
      rejected += res.rejected;
      rejectedErrors.push(...res.rejectedErrors);
      if (res.quotaExhausted) quotaExhausted = true;
      if (res.lastError) {
        failures.push(res.lastError);
        if (!perTypeError.get(type)) perTypeError.set(type, res.lastError);
      }
    }
  }

  const missing: GenerateCounts = {
    pilihan_ganda: Math.max(0, requested.pilihan_ganda - got.pilihan_ganda),
    pilihan_ganda_kompleks: Math.max(0, requested.pilihan_ganda_kompleks - got.pilihan_ganda_kompleks),
    pgk_kategori: Math.max(0, requested.pgk_kategori - got.pgk_kategori),
  };
  const incomplete = totalCounts(missing) > 0;
  // "Kuota habis" hanya dilaporkan bila generate BERAKHIR kurang karena
  // kuota — bila 429 sempat kena lalu pulih dan jumlah penuh tercapai,
  // itu bukan kegagalan kuota.
  quotaExhausted = quotaExhausted && incomplete;

  const warnings: string[] = [];
  for (const type of TYPE_ORDER) {
    if (requested[type] <= 0 || got[type] >= requested[type]) continue;
    const err = perTypeError.get(type);
    if (quotaExhausted) {
      warnings.push(
        `${typeLabel(type)}: hanya ${got[type]} dari ${requested[type]} soal berhasil dibuat — kuota gratis Gemini habis. Tunggu beberapa saat, lalu klik "Lanjutkan Sisa" untuk ${missing[type]} soal yang kurang.`
      );
    } else if (err) {
      warnings.push(
        `${typeLabel(type)}: hanya ${got[type]} dari ${requested[type]} soal berhasil dibuat (${err.message}). Klik "Lanjutkan Sisa" untuk ${missing[type]} soal yang kurang.`
      );
    } else {
      warnings.push(
        `${typeLabel(type)}: hanya ${got[type]} dari ${requested[type]} soal berhasil dibuat. Klik "Lanjutkan Sisa" untuk ${missing[type]} soal yang kurang.`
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
    requested,
    got,
    missing,
    quotaExhausted,
    incomplete,
  };
}

/**
 * Generate Pembahasan untuk SATU soal manual (2026-12-10, permintaan
 * Este): tombol "Generate Pembahasan" di bawah pilihan jawaban pada
 * form Tambah Soal Manual. Tidak butuh bahan upload — cukup soal dan
 * kuncinya. Mengembalikan pembahasan 1-2 kalimat level SD yang
 * menjelaskan MENGAPA kunci jawaban itu benar (bukan mengulang kunci).
 */
export interface ExplanationInput {
  question_text: string;
  type: QuestionType;
  options: string[];
  correct_index?: number | null;
  correct_indexes?: number[];
  category_pair?: string;
  correct_values?: boolean[];
  subject?: string;
}

export function buildExplanationPrompt(input: ExplanationInput): string {
  const letters = ["A", "B", "C", "D", "E", "F"];
  const lines: string[] = [
    "Kamu adalah guru SD yang menulis pembahasan soal TKA 2026 jenjang SD (Kelas VI).",
    `Mata pelajaran: ${input.subject?.trim() || "TKA SD"}.`,
    `Soal (${typeLabel(input.type)}): ${input.question_text}`,
  ];
  if (input.type === "pgk_kategori") {
    const [first, second] = categoryLabels(input.category_pair);
    input.options.forEach((o, i) => {
      const v = (input.correct_values ?? [])[i];
      lines.push(`Pernyataan ${i + 1}: ${o} — Kunci: ${v ? first : second}`);
    });
  } else if (input.type === "pilihan_ganda_kompleks") {
    input.options.forEach((o, i) => {
      const isKey = (input.correct_indexes ?? []).includes(i);
      lines.push(`${letters[i]}. ${o}${isKey ? " (KUNCI)" : ""}`);
    });
  } else {
    input.options.forEach((o, i) => {
      const isKey = i === (input.correct_index ?? -1);
      lines.push(`${letters[i]}. ${o}${isKey ? " (KUNCI)" : ""}`);
    });
  }
  lines.push(
    "Tulis pembahasan HANYA 1-2 kalimat, bahasa Indonesia sederhana level SD, yang menjelaskan LANGKAH atau ALASAN mengapa kunci jawaban itu benar (mis. cara menghitungnya atau aturan yang dipakai). Jangan mengulang soal, jangan menulis kunci saja tanpa alasan.",
    "Pecahan ditulis dengan dua garis miring balik dalam JSON (contoh: \\\\frac{3}{4}), desimal memakai koma Indonesia (contoh: 15,6), perkalian ×, pembagian ÷, pengurangan −.",
    "Jawab HANYA dengan JSON: {\"explanation\": \"...\"}"
  );
  return lines.join("\n");
}

/** Uraikan jawaban Gemini untuk pembahasan: JSON {"explanation": ...}
 *  atau, bila model mengembalikan teks polos, pakai teks itu apa adanya. */
export function parseExplanationResponse(data: unknown, rawText = ""): string {
  let text = "";
  try {
    const parsed = extractJsonFromText(rawText || JSON.stringify(data));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const v = (parsed as Record<string, unknown>).explanation;
      if (typeof v === "string") text = v;
    }
  } catch {
    // Bukan JSON — pakai teks mentah di bawah.
  }
  if (!text) {
    text = rawText || (typeof data === "string" ? data : "");
    // Buang pembungkus JSON bila ada ("explanation": "...").
    const m = text.match(/"explanation"\s*:\s*"([\s\S]*?)"\s*[}\n]/);
    if (m) text = m[1];
    text = text.replace(/^\s*\{?\s*"explanation"\s*:\s*"?/, "").replace(/"?\s*\}?\s*$/, "");
  }
  const out = normalizeMathText(text.trim()).replace(/\\n/g, " ").trim();
  if (!out) throw new Error("AI mengembalikan pembahasan kosong. Coba lagi.");
  return out.slice(0, 1000);
}

export async function generateExplanation(
  input: ExplanationInput,
  opts: { fetchFn?: typeof fetch; queryFn?: QueryFn } = {}
): Promise<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  const { configured, key } = await resolveGeminiApiKey(opts.queryFn);
  if (!configured || !key) {
    throw new Error(
      "Kunci API Gemini belum diatur. Atur di Data Sekolah & Pengguna → Pengaturan AI, atau hubungi admin."
    );
  }
  const model = await resolveGeminiModel(opts.queryFn);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchFn(`${geminiUrlFor(model)}?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildExplanationPrompt(input) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          maxOutputTokens: 1024,
          ...(model.toLowerCase().includes("lite")
            ? {}
            : { thinkingConfig: { thinkingLevel: "low" } }),
        },
      }),
      signal: controller.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") {
      throw new Error("Permintaan ke AI kehabisan waktu. Coba lagi.");
    }
    throw new Error("Tidak dapat menghubungi layanan AI. Periksa koneksi internet lalu coba lagi.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw geminiHttpError(res.status, bodyText);
  }
  const rawText = await res.text().catch(() => "");
  let data: unknown = null;
  try {
    data = JSON.parse(rawText) as unknown;
  } catch {
    data = null;
  }
  // Ambil teks jawaban model dari struktur Gemini, lalu uraikan.
  let modelText = "";
  try {
    const d = data as Record<string, unknown> | null;
    const candidates = d?.candidates as unknown[];
    const parts = (candidates?.[0] as Record<string, unknown> | undefined)?.content as
      | Record<string, unknown>
      | undefined;
    const partList = parts?.parts as unknown[];
    modelText = Array.isArray(partList)
      ? partList.map((p) => (p as Record<string, unknown>)?.text).filter((t): t is string => typeof t === "string").join("\n")
      : "";
  } catch {
    modelText = "";
  }
  return parseExplanationResponse(data, modelText || rawText);
}
