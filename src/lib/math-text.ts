/**
 * Simbol matematika yang benar — modul murni (tanpa dependensi/React).
 *
 * Maksud Este (2026-12-10): pecahan harus memakai GARIS PER ASLI
 * (pembilang di atas garis, penyebut di bawah), BUKAN garis miring
 * "1/2" atau "3/4". Begitu juga simbol lain: perkalian × (bukan huruf
 * x atau *), pembagian ÷ (bukan / atau :), pengurangan − (bukan -).
 * Desimal jenjang SD memakai KOMA Indonesia: 15,6 — bukan titik 15.6.
 *
 * Tiga lapis pertahanan:
 * 1. Prompt AI WAJIB menulis pecahan sebagai \frac{a}{b} dan simbol
 *    yang benar (lihat buildAiPrompt di ai-generate.ts).
 * 2. Normalisasi di sini mengubah SEMUA varian LaTeX pecahan
 *    (\dfrac, \tfrac, "\frac {3} {5}", "\\frac" ganda, "$\frac{3}{5}$",
 *    "{3}\over{5}", "\frac35") menjadi \frac{a}{b} kanonis — jadi tidak
 *    ada lagi teks mentah "\frac" yang lolos ke pratinjau.
 * 3. MathText merender \frac{a}{b} sebagai pecahan bertingkat.
 *
 * Tanggal (7/12/2026, 7.12.2026), tanggal ISO, URL, dan nomor versi
 * (1.2.3) dilindungi dan TIDAK diubah. Ribuan Indonesia "1.000" juga
 * tidak diubah — hanya desimal 1-2 digit ("15.6" -> "15,6").
 */

export interface MathSegment {
  /** "text" = teks biasa; "frac" = pecahan bertingkat. */
  kind: "text" | "frac";
  text: string;
  num?: string;
  den?: string;
}

/** Pola yang dilindungi dari normalisasi: URL, tanggal, dan nomor versi. */
const PROTECTED =
  /(https?:\/\/[^\s]+|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|\d+\.\d+\.\d+)/g;


/**
 * Perbaiki teks yang SUDAH rusak oleh JSON.parse.
 *
 * Akar masalah (screenshot Este 2026-12-10 11:40): di JSON, "\f" adalah
 * escape form-feed (U+000C) dan "\t" adalah escape tab (U+0009). Saat
 * Gemini menulis "\frac{3}{4}" dengan satu backslash di jawaban JSON-nya,
 * JSON.parse mengubah "\f" menjadi form-feed — huruf "f" hilang dan yang
 * tersisa "\x0Crac{3}{4}" yang tampil sebagai ▲rac{3}{4}. Sama untuk
 * "\times" -> tab + "imes", "\beta" -> backspace + "eta", dst.
 * Fungsi ini memperbaiki urutan rusak itu kembali menjadi LaTeX kanonis.
 * Dipanggil di awal canonicalizeLatex, jadi MathText juga menyembuhkan
 * draf lama yang sudah tersimpan rusak di DB saat ditampilkan.
 */
export function repairJsonCorruption(input: string): string {
  if (!input) return input;
  let out = input;
  const fixes: [RegExp, string][] = [
    [/\u000Crac/g, "\\frac"], // \f + rac -> \frac (form-feed)
    [/\u000Corall/g, "\\forall"],
    [/\u0009imes/g, "\\times"], // \t + imes -> \times (tab)
    [/\u0009heta/g, "\\theta"],
    [/\u0009ext/g, "\\text"],
    [/\u0009frac/g, "\\tfrac"],
    [/\u0009op(?![a-z])/g, "\\top"],
    [/\u0009an(?=[\s{]|$)/g, "\\tan"],
    [/\u0008eta/g, "\\beta"], // \b + eta -> \beta (backspace)
    [/\u0008ar(?=[\s{]|$)/g, "\\bar"],
    [/\u000Aeq(?![a-z])/g, "\\neq"], // \n + eq -> \neq (newline)
    [/\u000Aabla/g, "\\nabla"],
    [/\u000Dight/g, "\\right"], // \r + ight -> \right (carriage return)
    [/\u000Dho/g, "\\rho"],
  ];
  for (const [re, rep] of fixes) out = out.replace(re, rep);
  // Sisa form-feed yang tidak dikenali: buang (bukan teks soal).
  out = out.replace(/\u000C/g, "");
  return out;
}

/**
 * Kanonisasi SEMUA varian penulisan pecahan LaTeX menjadi \frac{a}{b}.
 * Dipakai oleh normalisasi DAN oleh parser, supaya teks mentah yang
 * lolos lewat jalur mana pun tetap dirender sebagai pecahan bertingkat.
 */
export function canonicalizeLatex(input: string): string {
  let out = repairJsonCorruption(input);
  // {3}\over{5} -> \frac{3}{5}
  out = out.replace(
    /\{([^{}]+)\}\s*\\over\s*\{([^{}]+)\}/g,
    "\\frac{$1}{$2}"
  );
  // 3\over 5 (tanpa kurung) -> \frac{3}{5}
  out = out.replace(
    /([A-Za-z0-9]+)\s*\\over\s*([A-Za-z0-9]+)/g,
    "\\frac{$1}{$2}"
  );
  // Backslash ganda sebelum frac/dfrac/tfrac (JSON yang lolos ganda)
  // -> satu backslash. Contoh: "\\frac{3}{5}" (dua backslash) -> "\frac{3}{5}".
  out = out.replace(/\\{2,}([dt]?frac)/g, "\\$1");
  // \dfrac dan \tfrac -> \frac
  out = out.replace(/\\[dt]frac/g, "\\frac");
  // \frac {3} {5} (spasi di sekitar kurung) -> \frac{3}{5}
  out = out.replace(
    /\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
    "\\frac{$1}{$2}"
  );
  // \frac35, \frac{3}5, \frac3{5} -> \frac{3}{5}
  out = out.replace(/\\frac(\d)(\d)/g, "\\frac{$1}{$2}");
  out = out.replace(/\\frac\{(\d+)\}(\d)/g, "\\frac{$1}{$2}");
  out = out.replace(/\\frac(\d)\{(\d+)\}/g, "\\frac{$1}{$2}");
  // $...$ di sekitar pecahan -> buang tanda $ nya.
  out = out.replace(
    /\$\s*(\\frac\{[^{}]+\}\{[^{}]+\})\s*\$/g,
    "$1"
  );
  out = out.replace(/\$(\\frac)/g, "$1");
  out = out.replace(/(\\frac\{[^{}]+\}\{[^{}]+\})\$/g, "$1");
  return out;
}

/** Normalisasi simbol pada satu ruas teks yang TIDAK dilindungi. */
function normalizeSegment(s: string): string {
  let out = canonicalizeLatex(s);
  // Pecahan campuran dulu: "1 1/2" -> "1\frac{1}{2}".
  out = out.replace(
    /(\d+)\s+(\d{1,3})\s*\/\s*(\d{1,3})/g,
    (_, w: string, a: string, b: string) => `${w}\\frac{${a}}{${b}}`
  );
  // Pecahan sederhana: "3/4" -> "\frac{3}{4}". Hanya angka/angka,
  // bukan bagian dari kata atau URL (URL sudah dilindungi di luar).
  out = out.replace(
    /(?<![\w/])(\d{1,3})\s*\/\s*(\d{1,3})(?![\w/])/g,
    (_, a: string, b: string) => `\\frac{${a}}{${b}}`
  );
  // Desimal Indonesia: "15.6" -> "15,6", "0.5" -> "0,5", "2.40" -> "2,40".
  // Hanya 1-2 digit di belakang titik, jadi "1.000" (ribuan), tanggal
  // bertitik, dan nomor versi tidak tersentuh (versi/tanggal sudah
  // dilindungi di luar; 3 digit di belakang titik tidak cocok).
  out = out.replace(/(\d)\.(\d{1,2})(?!\d)/g, "$1,$2");
  // Perkalian: "12 x 3", "12 * 3" -> "12 × 3" (hanya antar angka).
  out = out.replace(/(\d)\s*(?:x|\*|✕)\s*(?=\d)/g, "$1 × ");
  // Pembagian dengan titik dua: "24 : 4" -> "24 ÷ 4".
  out = out.replace(/(\d)\s*:\s*(?=\d)/g, "$1 ÷ ");
  // Pengurangan: "5 - 2" / "5-2" -> "5 − 2" (tanda minus, bukan hubung).
  out = out.replace(/(\d)\s*-\s*(\d)/g, "$1 − $2");
  // Tanda minus di awal bilangan: "-5" -> "−5" (bukan di tanggal ISO,
  // yang sudah dilindungi).
  out = out.replace(/(^|[\s(])-\s*(?=\d)/g, "$1−");
  // Perbandingan dan lain-lain.
  out = out.replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/!=/g, "≠");
  // Akar: "sqrt(9)" -> "√(9)".
  out = out.replace(/sqrt\s*\(/gi, "√(");
  // Perintah LaTeX lain -> simbol Unicode-nya (bukan teks mentah).
  out = out.replace(/\\times/g, "×").replace(/\\div/g, "÷").replace(/\\pm/g, "±").replace(/\\leq/g, "≤").replace(/\\geq/g, "≥").replace(/\\neq/g, "≠").replace(/\\pi/g, "π").replace(/\\cdot/g, "·");
  return out;
}

/**
 * Normalisasi semua simbol matematika dalam satu teks.
 * URL, tanggal, dan nomor versi dibiarkan apa adanya (dipotong dengan
 * token penanda supaya tidak hilang lalu dikembalikan utuh).
 */
export function normalizeMathText(input: string): string {
  if (!input) return input;
  const kept: string[] = [];
  const masked = input.replace(PROTECTED, (m) => {
    kept.push(m);
    return `\u0000${kept.length - 1}\u0000`;
  });
  const normalized = normalizeSegment(masked);
  return normalized.replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)] ?? "");
}

/**
 * Pecah teks menjadi paragraf.
 *
 * Aturan ketik (2026-12-10, Este): satu alinea = satu blok teks, dipisah
 * dengan SATU baris kosong (dua newline atau lebih). Baris baru tunggal
 * di dalam alinea dipertahankan (dirender jadi <br/> oleh MathText).
 * Menangani \r\n (Windows) dan baris kosong yang berisi spasi.
 * Dipakai MathText supaya teks bacaan Bahasa Indonesia tampil rapi
 * rata kiri-kanan dengan alinea, bukan satu blok besar.
 */
export function splitParagraphs(input: string): string[] {
  if (!input) return [];
  const norm = input.replace(/\r\n?/g, "\n");
  return norm
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Apakah teks masih mengandung pecahan garis miring "angka/angka"? */
export function containsSlashFraction(input: string): boolean {
  if (!input) return false;
  const stripped = input
    .replace(/https?:\/\/[^\s]+/g, "")
    .replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, "");
  return /(?<![\w/])\d{1,3}\s*\/\s*\d{1,3}(?![\w/])/.test(stripped);
}

/**
 * Apakah hasil render (segmen teks) masih mengandung LaTeX mentah?
 * Dipakai tes regresi: setelah MathText merender, tidak boleh ada lagi
 * "\frac", "\dfrac", "\tfrac", "\over", atau "$" yang tersisa di teks.
 */
export function renderedHasRawLatex(input: string): boolean {
  const segs = parseMathSegments(input);
  return segs.some(
    (s) =>
      s.kind === "text" && /(\\(d|t)?frac|\\over|\$|\u000C|rac\{)/.test(s.text)
  );
}

/**
 * Pecah teks menjadi segmen teks biasa dan pecahan \frac{a}{b}.
 * Menerima semua varian (dikanonisasi dulu): \frac, \dfrac, \tfrac,
 * "\frac {3} {5}", backslash ganda, $...$, {3}\over{5}, \frac35.
 * Pecahan di dalam pembilang/penyebut bertingkat tidak didukung —
 * cukup untuk soal SD.
 */
export function parseMathSegments(input: string): MathSegment[] {
  const canon = canonicalizeLatex(input ?? "");
  const out: MathSegment[] = [];
  const re = /\\frac\{([^{}]+)\}\{([^{}]+)\}|\\frac(\d)(\d)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(canon)) !== null) {
    if (m.index > last) out.push({ kind: "text", text: canon.slice(last, m.index) });
    const num = m[1] ?? m[3] ?? "";
    const den = m[2] ?? m[4] ?? "";
    out.push({ kind: "frac", text: m[0], num, den });
    last = m.index + m[0].length;
  }
  if (last < canon.length) out.push({ kind: "text", text: canon.slice(last) });
  if (out.length === 0) out.push({ kind: "text", text: canon });
  return out;
}
