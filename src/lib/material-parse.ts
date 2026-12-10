/**
 * Ekstrak bahan soal dari file yang diunggah guru (PDF / DOCX).
 *
 * Dipakai di panel "Buat Soal dengan AI": guru meng-upload bahan, sistem
 * membaca teksnya (+ mendeteksi gambar di dalamnya), lalu AI membuat soal
 * dari bahan itu. Gambar dikembalikan sebagai data URL supaya bisa
 * dilampirkan ke draf soal dan tampil di ujian.
 */
import { createHash } from "node:crypto";
import { PDFParse } from "pdf-parse";
import * as mammoth from "mammoth";
import sharp from "sharp";
import { MAX_IMAGE_LENGTH } from "./question-types";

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

/** Jalankan janji dengan batas waktu; bila lewat, kembalikan nilai cadangan. */
async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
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
  for (const [width, quality] of [
    [maxWidth, 72],
    [600, 60],
  ] as const) {
    try {
      const out = await sharp(input)
        .resize({ width, withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      const url = `data:image/jpeg;base64,${out.toString("base64")}`;
      if (url.length <= MAX_IMAGE_LENGTH) {
        const meta = await sharp(out).metadata();
        return { dataUrl: url, width: meta.width ?? width, height: meta.height ?? 0 };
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
  const parser = new PDFParse({ data: buffer });
  try {
    const textRes = await parser.getText();
    const text = cleanText(textRes.text ?? "");
    // Gambar: lewati yang sangat kecil (ikon/logo < 32 px) supaya yang
    // terlampir hanya gambar isi, bukan ornamen.
    //
    // PELAJARAN DARI ERROR 500 LIVE (2026-12-10): ekstraksi gambar PDF
    // bisa SANGAT lambat — PDF 10 halaman berisi foto 1 MB/halaman butuh
    // ~9 detik hanya untuk getImage di mesin lokal (padahal gambarnya
    // lalu dibuang karena melebihi MAX_IMAGE_LENGTH). Route upload TIDAK
    // punya maxDuration, jadi di Vercel (batas default 15 detik) cold
    // start + parsing seperti itu mudah melewati batas dan fungsi
    // dimatikan platform menjadi HTTP 500. Karena itu ekstraksi gambar
    // dibatasi 6 detik: bila lewat, upload tetap berhasil dengan teks,
    // gambar dilaporkan dilewati — bukan gagal total.
    let images: MaterialImage[] = [];
    let imageNote: string | undefined;
    const imgRes = await withTimeout(
      parser
        .getImage({ imageDataUrl: true, imageThreshold: 32 })
        .catch(() => null),
      MAX_IMAGE_EXTRACT_MS,
      null
    );
    if (imgRes === null) {
      // null = gagal ATAU kehabisan waktu. Bedakan lewat waktu: bila
      // getImage masih berjalan saat timeout, withTimeout mengembalikan
      // null yang sama — keduanya diperlakukan sama: teks tetap jalan.
      imageNote =
        "Gambar di dalam PDF tidak diekstrak (terlalu besar/lama) — teks bahan tetap bisa dipakai.";
      images = [];
    } else {
      // Gambar yang sama sering dipakai ulang di banyak halaman (logo,
      // kop, gambar yang sama diulang) — buang duplikat berdasarkan hash
      // isi gambar supaya tidak menyimpan gambar yang sama berkali-kali.
      const seen = new Set<string>();
      let dropped = 0;
      for (const page of imgRes.pages ?? []) {
        for (const img of page.images ?? []) {
          if (!img.dataUrl) continue;
          const hash = createHash("sha256").update(img.dataUrl).digest("hex");
          if (seen.has(hash)) continue;
          seen.add(hash);
          // Kecilkan ke ukuran HP (maks. lebar 800 px, JPEG) — gambar
          // asli dari pdf-parse berupa PNG yang sangat besar.
          const small = await compressMaterialImage(img.dataUrl);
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
          if (images.length >= MAX_MATERIAL_IMAGES) break;
        }
        if (images.length >= MAX_MATERIAL_IMAGES) break;
      }
      if (dropped > 0 && images.length === 0) {
        imageNote = `${dropped} gambar di PDF terlalu besar untuk disimpan, jadi tidak dilampirkan.`;
      } else if (dropped > 0) {
        imageNote = `${dropped} gambar di PDF terlalu besar untuk disimpan dan dilewati.`;
      }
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
  });
  await mammoth.convertToHtml({ buffer }, { convertImage });
  const raw = await mammoth.extractRawText({ buffer });
  const text = cleanText(raw.value ?? "");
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
    throw e;
  }
  if (!result.text && result.images.length === 0) {
    throw new Error(
      "Tidak ada teks yang bisa dibaca dari file ini. Pastikan file berisi teks (bukan hasil pindai/foto halaman)."
    );
  }
  return result;
}
