/**
 * Ekstrak bahan soal dari file yang diunggah guru (PDF / DOCX).
 *
 * Dipakai di panel "Buat Soal dengan AI": guru meng-upload bahan, sistem
 * membaca teksnya (+ mendeteksi gambar di dalamnya), lalu AI membuat soal
 * dari bahan itu. Gambar dikembalikan sebagai data URL supaya bisa
 * dilampirkan ke draf soal dan tampil di ujian.
 */
import { PDFParse } from "pdf-parse";
import * as mammoth from "mammoth";
import { MAX_IMAGE_LENGTH } from "./question-types";

export interface MaterialImage {
  /** Nama gambar di dalam file, mis. "image1.png" atau "halaman 2 — gambar 1". */
  name: string;
  /** Data URL (data:image/...;base64,...) — siap disimpan ke image_url soal. */
  dataUrl: string;
  width?: number;
  height?: number;
}

export interface MaterialParseResult {
  fileName: string;
  kind: "pdf" | "docx";
  /** Teks bahan, dipotong ke batas prompt (tetap utuh bila pendek). */
  text: string;
  /** true bila teks dipotong karena melebihi batas. */
  truncated: boolean;
  images: MaterialImage[];
}

export const MAX_MATERIAL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MATERIAL_TEXT_CHARS = 12_000;
export const MAX_MATERIAL_IMAGES = 10;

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
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
    let images: MaterialImage[] = [];
    try {
      const imgRes = await parser.getImage({
        imageDataUrl: true,
        imageThreshold: 32,
      });
      const all: MaterialImage[] = [];
      for (const page of imgRes.pages ?? []) {
        for (const img of page.images ?? []) {
          if (!img.dataUrl || img.dataUrl.length > MAX_IMAGE_LENGTH) continue;
          all.push({
            name: `Halaman ${page.pageNumber} — ${img.name}`,
            dataUrl: img.dataUrl,
            width: img.width,
            height: img.height,
          });
        }
      }
      images = all.slice(0, MAX_MATERIAL_IMAGES);
    } catch {
      // Gambar gagal diekstrak — teks tetap dipakai, gambar dilaporkan 0.
      images = [];
    }
    const t = truncateText(text);
    return { fileName, kind: "pdf", text: t.text, truncated: t.truncated, images };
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
  const convertImage = mammoth.images.imgElement(async (image) => {
    const base64 = await image.read("base64");
    const dataUrl = `data:${image.contentType};base64,${base64}`;
    if (dataUrl.length <= MAX_IMAGE_LENGTH && images.length < MAX_MATERIAL_IMAGES) {
      images.push({ name: `Gambar ${images.length + 1}`, dataUrl });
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
    throw new Error("Ukuran file maksimal 10 MB.");
  }
  const result =
    kind === "pdf" ? await parsePdf(buffer, fileName) : await parseDocx(buffer, fileName);
  if (!result.text && result.images.length === 0) {
    throw new Error(
      "Tidak ada teks yang bisa dibaca dari file ini. Pastikan file berisi teks (bukan hasil pindai/foto halaman)."
    );
  }
  return result;
}
