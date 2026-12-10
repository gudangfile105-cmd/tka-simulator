/**
 * Ekstrak bahan soal dari file yang diunggah guru (PDF / DOCX).
 *
 * Dipakai di panel "Buat Soal dengan AI": guru meng-upload bahan, sistem
 * membaca teksnya (+ mendeteksi gambar di dalamnya), lalu AI membuat soal
 * dari bahan itu. Gambar dikembalikan sebagai data URL supaya bisa
 * dilampirkan ke draf soal dan tampil di ujian.
 */
import { createHash } from "node:crypto";
import * as mammoth from "mammoth";
import { MAX_IMAGE_LENGTH } from "./question-types";

/**
 * Pustaka berat dimuat MALAS (lazy), bukan diimpor di atas modul.
 *
 * PELAJARAN DARI ERROR 500 LIVE (2026-12-10): `sharp` dan `pdf-parse`
 * diimpor di level atas modul. Bila biner natif sharp gagal dimuat di
 * runtime serverless Vercel (modul JS terbawa, file .node tidak — kasus
 * klasik saat bundel serverless), SELURUH modul gagal diimpor dan route
 * upload mengembalikan 500 untuk SEMUA file, bahkan PDF teks saja.
 * Dengan lazy import di dalam try/catch, kegagalan memuat satu pustaka
 * hanya mematikan fitur itu (gambar dilewati / pesan jelas), bukan
 * seluruh upload.
 */
/** Fungsi sharp itu sendiri (default export) — yang bisa dipanggil. */
import type sharpDefault from "sharp";
type SharpFn = typeof sharpDefault;
let sharpCache: SharpFn | null | undefined;
let sharpLoaderOverride: (() => Promise<SharpFn | null>) | null = null;
/** Seam tes: paksa loader sharp gagal/berhasil tanpa menyentuh node_modules. */
export function __setSharpLoaderForTests(
  fn: (() => Promise<SharpFn | null>) | null
): void {
  sharpLoaderOverride = fn;
  sharpCache = undefined;
}
async function loadSharp(): Promise<SharpFn | null> {
  if (sharpCache !== undefined) return sharpCache;
  try {
    if (sharpLoaderOverride) {
      sharpCache = await sharpLoaderOverride();
      return sharpCache;
    }
    const mod = await import("sharp");
    sharpCache = (mod.default ?? mod) as unknown as SharpFn;
  } catch {
    // Biner natif tidak ada/rusak di server ini — gambar dilewati atau
    // dipakai apa adanya (lihat compressMaterialImage), upload tetap jalan.
    sharpCache = null;
  }
  return sharpCache;
}

type PdfParseCtor = new (opts: { data: Buffer }) => {
  getText(): Promise<{ text?: string }>;
  getImage(opts: {
    imageDataUrl: boolean;
    imageThreshold: number;
  }): Promise<{
    pages?: { pageNumber: number; images?: { name: string; dataUrl?: string }[] }[];
  }>;
  destroy(): Promise<void>;
};
let pdfParseCache: PdfParseCtor | null | undefined;
async function loadPdfParse(): Promise<PdfParseCtor | null> {
  if (pdfParseCache !== undefined) return pdfParseCache;
  try {
    const mod = await import("pdf-parse");
    pdfParseCache = ((mod as unknown as { PDFParse?: PdfParseCtor }).PDFParse ??
      (mod as unknown as { default?: PdfParseCtor }).default ??
      null) as PdfParseCtor | null;
  } catch {
    pdfParseCache = null;
  }
  return pdfParseCache;
}

export interface MaterialImage {
  /** Nama gambar di dalam file, mis. "image1.png" atau "halaman 2 — gambar 1". */
  name: string;
  /** Data URL (data:image/...;base64,...) — siap disimpan ke image_url soal. */
  dataUrl: string;
  width?: number;
  height?: number;
  /** Nomor halaman PDF tempat gambar ini berada (untuk mengaitkan ke soal). */
  page?: number;
}

export interface MaterialParseResult {
  fileName: string;
  kind: "pdf" | "docx";
  /** Teks bahan, dipotong ke batas prompt (tetap utuh bila pendek). */
  text: string;
  /** true bila teks dipotong karena melebihi batas. */
  truncated: boolean;
  images: MaterialImage[];
  /** Diisi bila ekstraksi gambar dilewati karena terlalu lama (lihat parsePdf). */
  imageNote?: string;
  /** Teks per halaman PDF (untuk mengaitkan gambar ke soal terdekat). */
  pageTexts?: { page: number; text: string }[];
}

import {
  MAX_MATERIAL_FILE_BYTES,
  MAX_MATERIAL_TEXT_CHARS,
  MAX_MATERIAL_IMAGES,
  MAX_IMAGE_EXTRACT_MS,
} from "./material-limits";
export {
  MAX_MATERIAL_FILE_BYTES,
  MAX_MATERIAL_TEXT_CHARS,
  MAX_MATERIAL_IMAGES,
  MAX_IMAGE_EXTRACT_MS,
};

/** Jenis file bahan yang diterima, dari nama file / tipe MIME. */
export function detectMaterialKind(
  fileName: string,
  mimeType: string
): "pdf" | "docx" | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") return "pdf";
  if (
    lower.endsWith(".docx") ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  )
    return "docx";
  return null;
}

function cleanText(raw: string): string {
  return (
    raw
      // Postgres menolak byte NUL (U+0000) di kolom TEXT dengan error
      // 22021 — teks hasil ekstraksi PDF kadang mengandung byte kontrol
      // seperti itu. Buang semua karakter kontrol kecuali \n dan \t.
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/**
 * Jalankan janji dengan batas waktu; bila lewat, kembalikan nilai cadangan.
 * Penolakan yang datang TERLAMBAT (setelah timeout) ikut ditelan, supaya
 * tidak menjadi unhandled rejection yang mematikan fungsi serverless.
 */
async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const safe = p.then(
      (v) => v,
      () => fallback
    );
    return await Promise.race([
      safe,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const TEXT_TIMEOUT = Symbol("text-timeout");
/**
 * Seperti withTimeout, tapi bila lewat batas waktu MELEMPAR pesan yang jelas.
 * Penolakan diubah jadi nilai (bukan dilempar di rantai janji), supaya
 * penolakan yang datang TERLAMBAT tidak menjadi unhandled rejection.
 */
async function withTimeoutOrThrow<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const safe = p.then(
      (v) => ({ ok: true as const, value: v }),
      (e: unknown) => ({ ok: false as const, error: e })
    );
    const res = await Promise.race([
      safe,
      new Promise<typeof TEXT_TIMEOUT>((resolve) => {
        timer = setTimeout(() => resolve(TEXT_TIMEOUT), ms);
      }),
    ]);
    if (res === TEXT_TIMEOUT) throw new Error(message);
    if (!res.ok) throw res.error;
    return res.value;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Kecilkan gambar bahan ke ukuran yang wajar untuk HP.
 *
 * Masalah yang diperbaiki (2026-12-10): pdf-parse mengembalikan gambar
 * sebagai PNG — foto JPEG 1 MB di PDF menjadi data URL PNG ~5 JUTA
 * karakter, jauh di atas batas kolom image_url (600.000 karakter), jadi
 * gambar dari PDF praktis TIDAK PERNAH tersimpan. Di sini gambar
 * dikecilkan ke lebar maks. 800 px dan dikodekan ulang sebagai JPEG
 * kualitas 72 (lalu 600 px/kualitas 60 bila masih kebesaran). Hasilnya
 * biasanya 50–150 ribu karakter: muat di DB, cepat dibuka di HP.
 * Mengembalikan null bila gambar tetap kebesaran atau gagal diproses.
 */
export async function compressMaterialImage(
  dataUrl: string,
  maxWidth = 800
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const m = /^data:image\/[a-zA-Z+]+;base64,(.+)$/.exec(dataUrl ?? "");
  if (!m) return null;
  const input = Buffer.from(m[1], "base64");
  // Jangan biarkan satu gambar raksasa memakan memori fungsi serverless.
  if (input.length > 12 * 1024 * 1024) return null;
  const sharpLib = await loadSharp();
  if (!sharpLib) {
    // sharp tidak tersedia di server ini (biner natif gagal dimuat):
    // pakai gambar apa adanya bila muat di batas kolom; kalau tidak,
    // lewati gambarnya — upload TIDAK boleh gagal karena ini.
    if (dataUrl.length <= MAX_IMAGE_LENGTH) {
      return { dataUrl, width: 0, height: 0 };
    }
    return null;
  }
  for (const [width, quality] of [
    [maxWidth, 72],
    [600, 60],
  ] as const) {
    try {
      const out = await withTimeout(
        sharpLib(input)
          .resize({ width, withoutEnlargement: true })
          .jpeg({ quality, mozjpeg: true })
          .toBuffer(),
        5000,
        null
      );
      if (!out) continue; // timeout atau gagal — coba ukuran berikutnya.
      const url = `data:image/jpeg;base64,${out.toString("base64")}`;
      if (url.length <= MAX_IMAGE_LENGTH) {
        const meta = await withTimeout(sharpLib(out).metadata(), 3000, null);
        return { dataUrl: url, width: meta?.width ?? width, height: meta?.height ?? 0 };
      }
    } catch {
      // Lanjut ke percobaan berikutnya / fallback di bawah.
    }
  }
  return null;
}

/**
 * Pecah teks hasil pdf-parse menjadi teks per halaman ("-- N of M --").
 * Penanda halaman muncul SETELAH teks halaman itu, jadi teks sebelum
 * penanda "-- 2 of 5 --" adalah isi halaman 2.
 */
export function splitTextByPage(text: string): { page: number; text: string }[] {
  const re = /--\s*(\d+)\s+of\s+(\d+)\s*--/g;
  const pages: { page: number; text: string }[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const page = Number(m[1]);
    const chunk = text.slice(last, m.index).trim();
    if (Number.isFinite(page) && page > 0) pages.push({ page, text: chunk });
    last = m.index + m[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) {
    if (pages.length > 0) {
      pages[pages.length - 1].text = `${pages[pages.length - 1].text}\n${tail}`.trim();
    } else {
      pages.push({ page: 1, text: tail });
    }
  }
  if (pages.length === 0 && text.trim()) pages.push({ page: 1, text: text.trim() });
  return pages;
}

function truncateText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_MATERIAL_TEXT_CHARS)
    return { text, truncated: false };
  return {
    text: text.slice(0, MAX_MATERIAL_TEXT_CHARS),
    truncated: true,
  };
}

async function parsePdf(
  buffer: Buffer,
  fileName: string
): Promise<MaterialParseResult> {
  // Pustaka PDF dimuat malas: bila gagal dimuat di server ini, lempar
  // pesan yang jelas (route mengubahnya jadi JSON 400) — bukan 500.
  const PdfParseCtor = await loadPdfParse();
  if (!PdfParseCtor) {
    throw new Error(
      "Pustaka pembaca PDF tidak dapat dimuat di server. Coba upload ulang; bila tetap gagal, hubungi admin."
    );
  }
  const parser = new PdfParseCtor({ data: buffer });
  try {
    // getText SEBELUMNYA tanpa batas waktu: PDF yang lambat/dibuat aneh
    // bisa menggantung fungsi sampai Vercel mematikannya. Batas 20 detik
    // (masih jauh di bawah maxDuration 60) — lewat dari itu, gagal
    // dengan pesan jelas, bukan digantung platform.
    const textRes = await withTimeoutOrThrow(
      parser.getText(),
      20_000,
      "File PDF terlalu lama dibaca (lebih dari 20 detik). Coba PDF yang lebih kecil atau lebih sederhana."
    );
    const text = cleanText(textRes.text ?? "");
    // Gambar: lewati yang sangat kecil (ikon/logo < 32 px) supaya yang
    // terlampir hanya gambar isi, bukan ornamen.
    //
    // SELURUH bagian gambar dibungkus try/catch sendiri: APAPUN yang
    // gagal di sini (getImage melempar, sharp rusak, gambar korup)
    // TIDAK BOLEH menggagalkan upload — teks tetap jalan, gambar
    // dilaporkan dilewati. Ini inti perbaikan "bulletproof" 2026-12-10:
    // sebelumnya satu gambar bermasalah bisa meruntuhkan seluruh upload.
    let images: MaterialImage[] = [];
    let imageNote: string | undefined;
    try {
      const imgRes = await withTimeout(
        parser
          .getImage({ imageDataUrl: true, imageThreshold: 32 })
          .catch(() => null),
        MAX_IMAGE_EXTRACT_MS,
        null
      );
      if (imgRes === null) {
        imageNote =
          "Gambar di dalam PDF tidak diekstrak (terlalu besar/lama) — teks bahan tetap bisa dipakai.";
        images = [];
      } else {
        // Gambar yang sama sering dipakai ulang di banyak halaman (logo,
        // kop, gambar yang sama diulang) — buang duplikat berdasarkan hash
        // isi gambar supaya tidak menyimpan gambar yang sama berkali-kali.
        const seen = new Set<string>();
        let dropped = 0;
        // Batas waktu TOTAL untuk mengecilkan gambar: 8 detik. Lewat dari
        // itu, berhenti — gambar yang sudah jadi tetap dipakai, sisanya
        // dilaporkan dilewati. (Sebelumnya perulangan ini tanpa batas dan
        // 10 gambar besar bisa menghabiskan sisa waktu fungsi.)
        const imgStart = Date.now();
        let timedOut = false;
        outer: for (const page of imgRes.pages ?? []) {
          for (const img of page.images ?? []) {
            if (Date.now() - imgStart > 8_000) {
              timedOut = true;
              break outer;
            }
            if (!img.dataUrl) continue;
            const hash = createHash("sha256").update(img.dataUrl).digest("hex");
            if (seen.has(hash)) continue;
            seen.add(hash);
            // Kecilkan ke ukuran HP (maks. lebar 800 px, JPEG) — gambar
            // asli dari pdf-parse berupa PNG yang sangat besar. Satu
            // gambar gagal TIDAK boleh meruntuhkan yang lain.
            let small: Awaited<ReturnType<typeof compressMaterialImage>> = null;
            try {
              small = await compressMaterialImage(img.dataUrl);
            } catch {
              small = null;
            }
            if (!small) {
              dropped++;
              continue;
            }
            images.push({
              name: `Halaman ${page.pageNumber} — ${img.name}`,
              dataUrl: small.dataUrl,
              width: small.width,
              height: small.height,
              page: page.pageNumber,
            });
            if (images.length >= MAX_MATERIAL_IMAGES) break outer;
          }
        }
        if (timedOut) {
          imageNote =
            "Sebagian gambar di PDF dilewati karena terlalu lama diproses — teks bahan dan gambar yang sudah jadi tetap bisa dipakai.";
        } else if (dropped > 0 && images.length === 0) {
          imageNote = `${dropped} gambar di PDF terlalu besar untuk disimpan, jadi tidak dilampirkan.`;
        } else if (dropped > 0) {
          imageNote = `${dropped} gambar di PDF terlalu besar untuk disimpan dan dilewati.`;
        }
      }
    } catch {
      images = [];
      imageNote =
        "Gambar di dalam PDF tidak dapat diekstrak — teks bahan tetap bisa dipakai.";
    }
    const t = truncateText(text);
    return {
      fileName,
      kind: "pdf",
      text: t.text,
      truncated: t.truncated,
      images,
      imageNote,
      pageTexts: splitTextByPage(text),
    };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function parseDocx(
  buffer: Buffer,
  fileName: string
): Promise<MaterialParseResult> {
  const images: MaterialImage[] = [];
  // convertToHtml dengan convertImage kustom: tiap gambar di DOCX diubah
  // menjadi data URL dan dikumpulkan, supaya bisa dilampirkan ke draf.
  // Gambar juga dikecilkan ke ukuran HP (lihat compressMaterialImage).
  const convertImage = mammoth.images.imgElement(async (image) => {
    // Satu gambar DOCX yang rusak TIDAK boleh meruntuhkan seluruh konversi.
    try {
      const base64 = await image.read("base64");
      const dataUrl = `data:${image.contentType};base64,${base64}`;
      if (images.length < MAX_MATERIAL_IMAGES) {
        const small = await compressMaterialImage(dataUrl);
        if (small) {
          images.push({ name: `Gambar ${images.length + 1}`, dataUrl: small.dataUrl, width: small.width, height: small.height });
        } else if (dataUrl.length <= MAX_IMAGE_LENGTH) {
          images.push({ name: `Gambar ${images.length + 1}`, dataUrl });
        }
      }
      return { src: dataUrl };
    } catch {
      return { src: "" };
    }
  });
  // convertToHtml boleh gagal (DOCX aneh) — teks mentah tetap dicoba.
  try {
    await mammoth.convertToHtml({ buffer }, { convertImage });
  } catch {
    // Abaikan: extractRawText di bawah tetap jalan.
  }
  let rawText = "";
  try {
    const raw = await mammoth.extractRawText({ buffer });
    rawText = raw.value ?? "";
  } catch {
    throw new Error(
      "File Word ini tidak dapat dibaca. Coba buka di Word lalu simpan ulang sebagai .docx baru."
    );
  }
  const text = cleanText(rawText);
  const t = truncateText(text);
  return { fileName, kind: "docx", text: t.text, truncated: t.truncated, images };
}

/** Ekstrak teks + gambar dari satu file bahan (PDF atau DOCX). */
export async function parseMaterialFile(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<MaterialParseResult> {
  const kind = detectMaterialKind(fileName, mimeType);
  if (!kind) {
    throw new Error("Format file tidak didukung. Unggah bahan dalam format PDF atau Word (.docx).");
  }
  if (buffer.length === 0) {
    throw new Error("File kosong.");
  }
  if (buffer.length > MAX_MATERIAL_FILE_BYTES) {
    throw new Error("Ukuran file maksimal 4 MB (batas server).");
  }
  let result: MaterialParseResult;
  try {
    result =
      kind === "pdf" ? await parsePdf(buffer, fileName) : await parseDocx(buffer, fileName);
  } catch (e) {
    // Terjemahkan pesan mentah pustaka PDF ke bahasa Indonesia yang bisa
    // ditindaklanjuti — jangan biarkan "No password given" mentah ke layar.
    // Pesan yang TIDAK dikenali dipetakan ke pesan umum yang jelas, dan
    // pesan aslinya dicatat ke log server (langkah + pesan, tanpa isi file)
    // supaya penyebab sebenarnya bisa dibaca di Vercel Runtime Logs.
    const msg = e instanceof Error ? e.message : "";
    if (/password/i.test(msg)) {
      throw new Error(
        "File PDF ini terkunci kata sandi. Buka kunci PDF-nya dulu (atau simpan ulang tanpa kata sandi), lalu upload lagi."
      );
    }
    if (/invalid pdf|malformed|damaged|corrupt/i.test(msg)) {
      throw new Error(
        "File PDF ini rusak atau tidak bisa dibaca. Coba buka di penampil PDF lalu simpan ulang sebagai PDF baru."
      );
    }
    console.error("[material-parse] langkah=parse kind=" + kind, msg || "(tanpa pesan)");
    throw new Error(
      "File ini tidak dapat dibaca. Coba buka di penampil PDF/Word lalu simpan ulang sebagai file baru, kemudian upload lagi."
    );
  }
  if (!result.text && result.images.length === 0) {
    throw new Error(
      "Tidak ada teks yang bisa dibaca dari file ini. Pastikan file berisi teks (bukan hasil pindai/foto halaman)."
    );
  }
  return result;
}
