/**
 * Leger PDF — server saja (pdf-lib, JS murni, aman di Vercel serverless).
 *
 * Isi dan urutan PERSIS sama dengan leger Excel (leger-xlsx.ts): data
 * berasal dari rankLegerRows yang sama di route, jadi kolom, urutan,
 * dan peringkat kedua format tidak pernah berbeda.
 *   KOP: judul, nama sekolah, hari/tanggal ujian (rata tengah)
 *   Tabel 8 kolom: Nama, NIS, Nama SD, Ujian, Paket, Nilai, Selesai,
 *   Peringkat — header blok warna biru tua + teks putih tebal, border
 *   semua sel, Nilai + Peringkat rata tengah.
 *
 * Kertas: F4 Indonesia persis 210 x 330 mm, orientasi landscape
 * (lebar 330 mm, tinggi 210 mm) supaya 8 kolom rapi. Bila baris
 * banyak, tabel lanjut ke halaman berikutnya dan header tabel
 * diulang di tiap halaman; tidak ada baris yang terpotong hilang.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatSelesai, type LegerRow } from "./leger";
import { LEGER_COLUMNS } from "./leger-xlsx";

/** 1 mm dalam point PDF. */
const MM = 72 / 25.4;
/** F4 landscape: lebar 330 mm, tinggi 210 mm. */
export const LEGER_PDF_PAGE_WIDTH = 330 * MM; // 935,43 pt
export const LEGER_PDF_PAGE_HEIGHT = 210 * MM; // 595,28 pt

const MARGIN = 28; // pt, margin sempit seperti Excel
const FONT_SIZE = 10;
const LINE_HEIGHT = 12.5;
const CELL_PAD_X = 4;
const CELL_PAD_Y = 3.5;
const HEADER_FILL = rgb(0x1f / 255, 0x38 / 255, 0x64 / 255); // biru tua, sama dengan Excel
const BORDER_COLOR = rgb(0x80 / 255, 0x80 / 255, 0x80 / 255);
const WHITE = rgb(1, 1, 1);
const BLACK = rgb(0, 0, 0);

/**
 * Font bawaan PDF (Helvetica) memakai encoding WinAnsi: huruf Indonesia
 * umum aman, tetapi tanda baca khas (— – ‘ ’ “ ” …) dan karakter lain
 * di luar WinAnsi harus dipetakan/dibuang supaya pdf-lib tidak gagal.
 */
export function pdfSafeText(input: string): string {
  return (input ?? "")
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    // Buang karakter di luar Latin-1 yang tidak bisa digambar Helvetica.
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Pecah teks jadi baris-baris yang muat di lebar kolom (per kata). */
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = pdfSafeText(text);
  if (!clean) return [""];
  const lines: string[] = [];
  let line = "";
  for (const word of clean.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      line = word;
    } else {
      // Kata tunggal lebih lebar dari kolom: potong per huruf.
      let chunk = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      line = chunk;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export async function buildLegerPdf(opts: {
  title: string;
  /** Nama sekolah (ditampilkan huruf besar di KOP + kolom "Nama SD"). */
  schoolName: string;
  /** Mis. "KAMIS, 10 DESEMBER 2026". */
  dateLabel: string;
  /** Sudah diurutkan + berperingkat (pakai rankLegerRows). */
  rows: LegerRow[];
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafeText(opts.title) || "Leger TKA");
  doc.setCreator("TKA SIMULATOR");
  doc.setProducer("TKA SIMULATOR");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = LEGER_PDF_PAGE_WIDTH;
  const pageHeight = LEGER_PDF_PAGE_HEIGHT;
  const tableWidth = pageWidth - MARGIN * 2;
  // Lebar kolom sebanding dengan lebar kolom Excel-nya.
  const totalExcelWidth = LEGER_COLUMNS.reduce((a, c) => a + c.width, 0);
  const colWidths = LEGER_COLUMNS.map((c) => (c.width / totalExcelWidth) * tableWidth);
  const colX: number[] = [];
  {
    let x = MARGIN;
    for (const w of colWidths) {
      colX.push(x);
      x += w;
    }
  }

  let page: PDFPage = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - MARGIN; // tepi atas area gambar berikutnya

  const drawCentered = (text: string, size: number, bold: boolean, height: number) => {
    const f = bold ? fontBold : font;
    const clean = pdfSafeText(text);
    const w = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, {
      x: Math.max(MARGIN, (pageWidth - w) / 2),
      y: y - size,
      size,
      font: f,
      color: BLACK,
    });
    y -= height;
  };

  // --- KOP (halaman pertama) ---
  drawCentered(opts.title, 14, true, 24);
  drawCentered(opts.schoolName.toUpperCase(), 12, true, 20);
  drawCentered(opts.dateLabel, 11, false, 18);
  y -= 8; // baris kosong, seperti baris 4 di Excel

  const drawHeader = () => {
    const rowHeight = 22;
    LEGER_COLUMNS.forEach((c, i) => {
      page.drawRectangle({
        x: colX[i],
        y: y - rowHeight,
        width: colWidths[i],
        height: rowHeight,
        color: HEADER_FILL,
        borderColor: BORDER_COLOR,
        borderWidth: 0.5,
      });
      const label = pdfSafeText(c.header);
      const w = fontBold.widthOfTextAtSize(label, 11);
      page.drawText(label, {
        x: colX[i] + Math.max(CELL_PAD_X, (colWidths[i] - w) / 2),
        y: y - rowHeight + (rowHeight - 11) / 2 + 1,
        size: 11,
        font: fontBold,
        color: WHITE,
      });
    });
    y -= rowHeight;
  };

  drawHeader();

  // --- Data ---
  for (const r of opts.rows) {
    const values = [
      r.student_name,
      r.nis,
      r.school_name.toUpperCase(),
      r.schedule_title,
      r.package_title,
      r.score === null ? "" : String(Math.round(Number(r.score))),
      formatSelesai(r.finished_at),
      String(r.rank),
    ];
    const wrapped = values.map((v, i) =>
      wrapText(v, i === 5 ? fontBold : font, FONT_SIZE, colWidths[i] - CELL_PAD_X * 2)
    );
    const maxLines = Math.max(...wrapped.map((l) => l.length));
    const rowHeight = Math.max(18, maxLines * LINE_HEIGHT + CELL_PAD_Y * 2);

    // Halaman baru bila baris tidak muat; header tabel diulang.
    if (y - rowHeight < MARGIN) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - MARGIN;
      drawHeader();
    }

    wrapped.forEach((lines, i) => {
      page.drawRectangle({
        x: colX[i],
        y: y - rowHeight,
        width: colWidths[i],
        height: rowHeight,
        borderColor: BORDER_COLOR,
        borderWidth: 0.5,
      });
      const f = i === 5 ? fontBold : font;
      lines.forEach((line, li) => {
        if (!line) return;
        const w = f.widthOfTextAtSize(line, FONT_SIZE);
        // Nilai (5), Selesai (6), Peringkat (7) rata tengah seperti Excel.
        const centered = i === 5 || i === 6 || i === 7;
        page.drawText(line, {
          x: centered
            ? colX[i] + Math.max(CELL_PAD_X, (colWidths[i] - w) / 2)
            : colX[i] + CELL_PAD_X,
          y: y - CELL_PAD_Y - FONT_SIZE - li * LINE_HEIGHT,
          size: FONT_SIZE,
          font: f,
          color: BLACK,
        });
      });
    });
    y -= rowHeight;
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
