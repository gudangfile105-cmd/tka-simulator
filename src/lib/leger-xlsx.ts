/**
 * Leger Excel (.xlsx) — server saja (exceljs tidak dibundel ke client).
 *
 * Tata letak mengikuti persis file contoh Este (leger_TKA_BIN.csv):
 *   Baris 1: judul KOP (merge A:H, tebal 14, rata tengah)
 *   Baris 2: nama sekolah (merge A:H, tebal 12, rata tengah)
 *   Baris 3: hari/tanggal ujian (merge A:H, rata tengah)
 *   Baris 4: kosong
 *   Baris 5: header 8 kolom (blok warna biru tua + teks putih tebal + border)
 *   Baris 6+: data (border semua sel, Nilai + Peringkat rata tengah)
 *
 * Pengaturan cetak: kertas F4 landscape (permintaan Este 2026-12-12;
 * 8 kolom tidak muat nyaman di portrait), fit-to-page lebar 1 halaman,
 * margin sempit, baris 1-5 diulang di tiap halaman bila leger lebih
 * dari 1 halaman. Font Calibri 11.
 *
 * Catatan F4 di Excel: F4 Indonesia = 210 x 330 mm, tetapi format
 * Excel/OOXML tidak punya kode kertas persis 210x330. Kode terdekat
 * adalah Folio (paperSize 14, 8,5 x 13 inci = 215,9 x 330,2 mm),
 * jadi itu yang dipakai di .xlsx. Di PDF (leger-pdf.ts) ukuran
 * 210 x 330 mm dipakai persis.
 */
import ExcelJS from "exceljs";
import { formatSelesai, type LegerRow } from "./leger";

export const LEGER_COLUMNS = [
  { header: "Nama", key: "nama", width: 28 },
  { header: "NIS", key: "nis", width: 12 },
  { header: "Nama SD", key: "namaSd", width: 18 },
  { header: "Ujian", key: "ujian", width: 30 },
  { header: "Paket", key: "paket", width: 34 },
  { header: "Nilai", key: "nilai", width: 8 },
  { header: "Selesai", key: "selesai", width: 18 },
  { header: "Peringkat", key: "peringkat", width: 10 },
] as const;

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1F3864" }, // biru tua (blok warna header)
};
const THIN_BORDER: ExcelJS.Borders = {
  top: { style: "thin", color: { argb: "FF808080" } },
  left: { style: "thin", color: { argb: "FF808080" } },
  bottom: { style: "thin", color: { argb: "FF808080" } },
  right: { style: "thin", color: { argb: "FF808080" } },
  diagonal: { style: undefined },
};

export async function buildLegerXlsx(opts: {
  title: string;
  /** Nama sekolah (ditampilkan huruf besar di baris 2 + kolom "Nama SD"). */
  schoolName: string;
  /** Mis. "KAMIS, 10 DESEMBER 2026". */
  dateLabel: string;
  /** Sudah diurutkan + berperingkat (pakai rankLegerRows). */
  rows: LegerRow[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TKA SIMULATOR";
  wb.created = new Date();
  const ws = wb.addWorksheet("Leger", {
    pageSetup: {
      // Folio (8,5 x 13 inci) — terdekat dengan F4 210 x 330 mm.
      // Kode OOXML-nya 14; enum PaperSize exceljs tidak memuatnya,
      // jadi di-cast — nilai yang ditulis ke file tetap paperSize="14".
      paperSize: 14 as ExcelJS.PaperSize,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      printTitlesRow: "1:5",
    },
    views: [{ state: "frozen", ySplit: 5 }],
  });
  ws.columns = LEGER_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  // --- KOP (baris 1-3, merge A:H) ---
  ws.mergeCells("A1:H1");
  const titleCell = ws.getCell("A1");
  titleCell.value = opts.title;
  titleCell.font = { name: "Calibri", size: 14, bold: true };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 24;

  ws.mergeCells("A2:H2");
  const schoolCell = ws.getCell("A2");
  schoolCell.value = opts.schoolName.toUpperCase();
  schoolCell.font = { name: "Calibri", size: 12, bold: true };
  schoolCell.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(2).height = 20;

  ws.mergeCells("A3:H3");
  const dateCell = ws.getCell("A3");
  dateCell.value = opts.dateLabel;
  dateCell.font = { name: "Calibri", size: 11 };
  dateCell.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(3).height = 18;

  ws.getRow(4).height = 8;

  // --- Header (baris 5) ---
  const headerRow = ws.getRow(5);
  headerRow.height = 22;
  LEGER_COLUMNS.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = THIN_BORDER;
  });

  // --- Data (baris 6+) ---
  opts.rows.forEach((r, idx) => {
    const row = ws.getRow(6 + idx);
    row.height = 18;
    const values: (string | number)[] = [
      r.student_name,
      r.nis,
      r.school_name.toUpperCase(),
      r.schedule_title,
      r.package_title,
      r.score === null ? "" : Math.round(Number(r.score)),
      formatSelesai(r.finished_at),
      r.rank,
    ];
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: "Calibri", size: 11, bold: i === 5 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        horizontal: i === 5 || i === 7 ? "center" : i === 6 ? "center" : "left",
        vertical: "middle",
      };
    });
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
