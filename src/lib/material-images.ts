/**
 * Mengaitkan gambar bahan ke draf soal — murni, tanpa dependensi.
 *
 * Aturan (2026-12-10):
 * 1. Bila AI mengisi `image_index` pada draf (gambar ke-N dari bahan,
 *    sesuai halaman/konteks yang diberikan di prompt), lampirkan gambar
 *    itu beserta caption "Gambar N (halaman P)".
 * 2. Bila tidak ada image_index tapi teks soal menyebut "gambar",
 *    lampirkan gambar pertama yang belum dipakai draf lain.
 * 3. Selain itu, jangan lampirkan apa-apa — gambar yang tidak dipakai
 *    tetap bisa dipilih manual oleh guru di editor draf.
 */
import type { MaterialImage } from "./material-parse";

export interface DraftWithImage {
  question_text?: string;
  image_url?: string;
  image_caption?: string;
  image_index?: number | null;
}

export function attachMaterialImages<T extends DraftWithImage>(
  drafts: T[],
  images: MaterialImage[]
): T[] {
  if (!images || images.length === 0) return drafts;
  const used = new Set<number>();
  return drafts.map((dr) => {
    if (dr.image_url) return dr;
    const idx =
      typeof dr.image_index === "number" &&
      Number.isInteger(dr.image_index) &&
      dr.image_index >= 0 &&
      dr.image_index < images.length
        ? dr.image_index
        : null;
    if (idx !== null) {
      used.add(idx);
      const img = images[idx];
      return {
        ...dr,
        image_url: img.dataUrl,
        image_caption: `Gambar ${idx + 1}${img.page ? ` (halaman ${img.page})` : ""}`,
      };
    }
    if (/gambar/i.test(dr.question_text ?? "")) {
      const firstFree = images.findIndex((_, i) => !used.has(i));
      if (firstFree >= 0) {
        used.add(firstFree);
        const img = images[firstFree];
        return {
          ...dr,
          image_url: img.dataUrl,
          image_caption: `Gambar ${firstFree + 1}${img.page ? ` (halaman ${img.page})` : ""}`,
        };
      }
    }
    return dr;
  });
}
