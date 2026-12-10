/**
 * Kerangka resmi TKA 2026 jenjang SD/MI — Perkaban BSKAP
 * No. 047/H/AN/2025 (24 Juli 2025) + Kepmendikdasmen No. 56/2026.
 *
 * Modul murni (tanpa dependensi) supaya bisa dipakai prompt AI,
 * validasi route, dan pengujian tanpa database.
 *
 * CATATAN KEJUJURAN (dari riset 2026-12-10): tidak ada dokumen resmi
 * yang menerbitkan persentase pembagian bentuk soal, unsur materi, atau
 * level kognitif. Angka-angka di TKA_PRESET_COUNTS, MATH_LEVEL_DEFAULT
 * dan MATH_ELEMENT_DEFAULT di bawah ini adalah ACUAN DESAIN yang
 * dihitung dari latihan resmi Pusmendik (30 soal per mapel) — BUKAN
 * proporsi resmi BSKAP — dan harus diberi label demikian di UI.
 */

/** Mata uji TKA SD: hanya dua mapel ini, keduanya wajib untuk Kelas VI. */
export const TKA_SUBJECTS = ["Bahasa Indonesia", "Matematika"] as const;
export type TkaSubject = (typeof TKA_SUBJECTS)[number];
export function isTkaSubject(v: unknown): v is TkaSubject {
  return typeof v === "string" && (TKA_SUBJECTS as readonly string[]).includes(v);
}

/** Bentuk ujian yang ditiru: 30 soal per mapel, 75 menit per mapel. */
export const TKA_ITEM_COUNT = 30;
export const TKA_DURATION_MINUTES = 75;

/** Pasangan kategori PGK Kategori (label pertama / label kedua). */
export const CATEGORY_PAIRS = {
  benar_salah: ["Benar", "Salah"],
  sesuai_tidak: ["Sesuai", "Tidak Sesuai"],
  mendukung_tidak: ["Mendukung", "Tidak Mendukung"],
  setuju_tidak: ["Setuju", "Tidak Setuju"],
} as const;
export type CategoryPair = keyof typeof CATEGORY_PAIRS;
export function isCategoryPair(v: unknown): v is CategoryPair {
  return typeof v === "string" && v in CATEGORY_PAIRS;
}
export function categoryPairLabels(pair: CategoryPair): [string, string] {
  return [...CATEGORY_PAIRS[pair]] as [string, string];
}

/**
 * Acuan desain (BUKAN proporsi resmi BSKAP): hitungan dari latihan
 * resmi Pusmendik, 30 soal per mapel. Label ini wajib tampil di UI.
 */
export const PRACTICE_SET_NOTE =
  "Acuan dari latihan resmi Pusmendik (30 soal), bukan proporsi resmi BSKAP.";
export const TKA_PRESET_COUNTS: Record<
  TkaSubject,
  { pilihan_ganda: number; pilihan_ganda_kompleks: number; pgk_kategori: number }
> = {
  "Bahasa Indonesia": { pilihan_ganda: 16, pilihan_ganda_kompleks: 6, pgk_kategori: 8 },
  Matematika: { pilihan_ganda: 18, pilihan_ganda_kompleks: 3, pgk_kategori: 9 },
};

/** Bahasa Indonesia — membaca saja; 3 kompetensi, tanpa level L1/L2/L3. */
export const BIN_COMPETENCIES = [
  {
    value: "tekstual",
    label: "Pemahaman Tekstual",
    description:
      "Memahami informasi yang dinyatakan secara tersurat; mengelompokkan, menyusun kembali, dan menyajikan kembali informasi tersurat.",
    sub: [
      "Mengidentifikasi penggunaan kosakata umum dan khusus dalam berbagai bidang",
      "Mengidentifikasi objek berdasarkan kosakata dalam teks fiksi/nonfiksi",
      "Menyusun kembali informasi dari teks sebagai ikhtisar/bagan",
      "Mengidentifikasi informasi tersurat dalam teks",
    ],
  },
  {
    value: "inferensial",
    label: "Pemahaman Inferensial",
    description:
      "Menarik kesimpulan dari informasi yang tersirat dalam teks.",
    sub: [
      "Menyimpulkan ide pokok, gagasan pendukung, amanat, tokoh, peristiwa, dan/atau nilai dalam teks",
      "Menyimpulkan perubahan sederhana pada objek, karakter, dan/atau latar dalam teks fiksi atau nonfiksi",
      "Menjelaskan makna ungkapan yang digunakan dalam teks",
    ],
  },
  {
    value: "evaluasi",
    label: "Evaluasi dan Apresiasi",
    description:
      "Menilai gagasan dan merespons teks secara emosional/estetis.",
    sub: [
      "Menilai relevansi peristiwa dalam teks dengan kehidupan sehari-hari berdasarkan pengalaman/pengetahuan pribadi",
      "Menilai kesesuaian antarunsur dan/atau antarinformasi dalam teks",
      "Menyimpulkan respons emosional terhadap unsur-unsur teks fiksi",
    ],
  },
] as const;
export type BinCompetency = (typeof BIN_COMPETENCIES)[number]["value"];
export function isBinCompetency(v: unknown): v is BinCompetency {
  return (
    typeof v === "string" &&
    BIN_COMPETENCIES.some((c) => c.value === v)
  );
}
export function binCompetencyLabel(v: string): string {
  return BIN_COMPETENCIES.find((c) => c.value === v)?.label ?? v;
}

/** Matematika — 3 unsur materi (hanya ini yang diujikan di SD). */
export const MATH_ELEMENTS = [
  {
    value: "bilangan",
    label: "Bilangan",
    topics:
      "pecahan senilai (gambar & simbol); membandingkan dan mengurutkan pecahan; relasi pecahan–desimal–persen; operasi bilangan cacah (+ − × ÷); operasi pecahan (+ −; × ÷ pecahan dengan bilangan asli); kelipatan, faktor, KPK, FPB.",
  },
  {
    value: "geometri",
    label: "Geometri dan Pengukuran",
    topics:
      "bangun datar (segitiga, segiempat, segi banyak) — bentuk, keliling, luas; bangun ruang (kubus, balok, dan gabungannya) — konstruksi dan visualisasi spasial (tampak depan/atas/samping), volume; satuan baku dan konversi panjang (mm–km), volume (ml–kl), berat (mg–kg), waktu (detik–tahun); kecepatan; besar sudut; penaksiran ukuran.",
  },
  {
    value: "data",
    label: "Data",
    topics:
      "penyajian data (gambar, piktogram, diagram batang, tabel frekuensi); mengambil informasi dari data dan menggunakan data.",
  },
] as const;
export type MathElement = (typeof MATH_ELEMENTS)[number]["value"];
export function isMathElement(v: unknown): v is MathElement {
  return (
    typeof v === "string" && MATH_ELEMENTS.some((e) => e.value === v)
  );
}
export function mathElementLabel(v: string): string {
  return MATH_ELEMENTS.find((e) => e.value === v)?.label ?? v;
}

/** Matematika — 3 level kognitif (hanya Matematika; BIN tidak memakai ini). */
export const MATH_LEVELS = [
  {
    value: "L1",
    label: "L1 — Pengetahuan dan Pemahaman",
    description:
      "Menghitung (+ − × ÷ atau kombinasinya menurut prosedur); memahami informasi dari grafik fungsi, tabel, diagram, infografis atau visual lain; mengelompokkan objek berdasarkan fakta/konsep/prinsip; mengidentifikasi objek dengan konsep/fakta/prinsip.",
  },
  {
    value: "L2",
    label: "L2 — Aplikasi",
    description:
      "Memodelkan masalah kontekstual menjadi kalimat matematika; mengaplikasikan rumus pada masalah yang sudah dikenal/rutin; menginterpretasikan makna situasi, peristiwa, pernyataan, representasi, atau masalah matematika.",
  },
  {
    value: "L3",
    label: "L3 — Penalaran",
    description:
      "Menganalisis hubungan antarkonsep/fakta/prinsip/prosedur; memecahkan masalah baru atau tidak rutin dengan mengaitkan beberapa konsep/fakta/prinsip/prosedur/representasi; mengevaluasi strategi dan solusi alternatif; menyimpulkan secara valid dari informasi/data/bukti.",
  },
] as const;
export type MathLevel = (typeof MATH_LEVELS)[number]["value"];
export function isMathLevel(v: unknown): v is MathLevel {
  return (
    typeof v === "string" && MATH_LEVELS.some((l) => l.value === v)
  );
}

/**
 * Topik yang SECARA TEGAS tidak ada di kerangka SD (hanya ada di jenjang
 * SMP pada dokumen yang sama). Prompt AI wajib melarang topik ini.
 */
export const FORBIDDEN_MATH_TOPICS = [
  "aljabar",
  "peluang",
  "lingkaran",
  "tabung",
  "kerucut",
  "prisma",
  "limas",
  "bola",
  "diagram lingkaran",
  "diagram garis",
  "mean",
  "median",
  "modus",
  "jangkauan",
] as const;

/** Acuan desain (BUKAN resmi): pembagian level kognitif Matematika. */
export const MATH_LEVEL_DEFAULT = "L1 30% / L2 40% / L3 30% (acuan desain, bukan proporsi resmi BSKAP).";
/** Acuan desain (BUKAN resmi): pembagian unsur materi Matematika. */
export const MATH_ELEMENT_DEFAULT =
  "Bilangan 40% / Geometri dan Pengukuran 40% / Data 20% (acuan desain, bukan proporsi resmi BSKAP).";
