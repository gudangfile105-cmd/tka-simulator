/**
 * Leger — logika murni (tanpa dependensi berat, aman dipakai client + server).
 *
 * Format target = file contoh Este (leger_TKA_BIN.csv), 8 kolom:
 *   Baris 1: "HASIL SIMULASI TKA BAHASA INDONESIA" (judul, merge A:H)
 *   Baris 2: "SD NEGERI TALANG" (nama sekolah)
 *   Baris 3: "KAMIS, 10 DESEMBER 2026" (hari/tanggal ujian, Indonesia)
 *   Baris 4: kosong
 *   Baris 5: header Nama;NIS;Nama SD;Ujian;Paket;Nilai;Selesai;Peringkat
 *   Baris 6+: data, diurutkan peringkat.
 *
 * Aturan isi:
 * - Satu leger = SATU paket soal + SATU sekolah. Matematika dan Bahasa
 *   Indonesia tidak pernah dicampur (filter wajib di route + UI).
 * - Peringkat: Nilai tertinggi dulu; bila Nilai sama, durasi mengerjakan
 *   TERCEPAT yang menang (finished_at - started_at). Durasi hanya dipakai
 *   sebagai penentu peringkat — TIDAK ada kolom Durasi di lembar, supaya
 *   8 kolom contoh Este tetap persis.
 * - Peringkat memakai sistem kompetisi: bila Nilai DAN durasi sama persis,
 *   peringkatnya sama dan peringkat berikutnya melompat (1, 1, 3).
 * - Satu baris per siswa: attempt selesai yang dihitung (terbaru bila ada
 *   lebih dari satu untuk paket yang sama).
 */

export interface LegerRowInput {
  /** Id attempt (opsional, hanya untuk mengaitkan peringkat kembali ke baris layar). */
  id?: number;
  student_name: string;
  nis: string;
  /** Nama sekolah siswa (dari tabel schools). */
  school_name: string;
  schedule_title: string;
  package_title: string;
  score: number | null;
  started_at: string;
  finished_at: string | null;
}

export interface LegerRow extends LegerRowInput {
  /** Durasi mengerjakan dalam detik (null bila tidak bisa dihitung). */
  durationSeconds: number | null;
  rank: number;
}

const HARI = ["MINGGU", "SENIN", "SELASA", "RABU", "KAMIS", "JUMAT", "SABTU"];
const BULAN = [
  "JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI",
  "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER",
];

function partsWib(d: Date): { day: number; month: number; year: number; hour: number; minute: number } {
  // Hitung komponen waktu WIB (UTC+7) tanpa Intl, supaya hasilnya
  // deterministik di server mana pun.
  const t = d.getTime() + 7 * 60 * 60 * 1000;
  const u = new Date(t);
  return {
    day: u.getUTCDay(),
    month: u.getUTCMonth(),
    year: u.getUTCFullYear(),
    hour: u.getUTCHours(),
    minute: u.getUTCMinutes(),
  };
}

/** "KAMIS, 10 DESEMBER 2026" dari tanggal (diartikan sebagai waktu WIB). */
export function formatTanggalIndonesia(input: string | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const p = partsWib(d);
  // Tanggal (1-31) dari komponen WIB:
  const t = d.getTime() + 7 * 60 * 60 * 1000;
  const dateNum = new Date(t).getUTCDate();
  return `${HARI[p.day]}, ${dateNum} ${BULAN[p.month]} ${p.year}`;
}

/** "10/12/2026 21.03" — sama seperti file contoh Este. */
export function formatSelesai(input: string | Date | null): string {
  if (!input) return "";
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const t = d.getTime() + 7 * 60 * 60 * 1000;
  const u = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(u.getUTCDate())}/${pad(u.getUTCMonth() + 1)}/${u.getUTCFullYear()} ${pad(u.getUTCHours())}.${pad(u.getUTCMinutes())}`;
}

/** Durasi mengerjakan (detik), null bila salah satu waktu kosong/invalid. */
export function durationSeconds(startedAt: string, finishedAt: string | null): number | null {
  if (!finishedAt) return null;
  const s = new Date(startedAt).getTime();
  const f = new Date(finishedAt).getTime();
  if (Number.isNaN(s) || Number.isNaN(f) || f < s) return null;
  return Math.round((f - s) / 1000);
}

/** Judul KOP dari mapel paket: "HASIL SIMULASI TKA BAHASA INDONESIA". */
export function buildLegerTitle(subject: string, packageTitle: string): string {
  const s = (subject ?? "").trim();
  if (s) return `HASIL SIMULASI TKA ${s.toUpperCase()}`;
  const t = (packageTitle ?? "").trim();
  if (t) return `HASIL SIMULASI ${t.toUpperCase()}`;
  return "HASIL SIMULASI TKA";
}

/**
 * Urutkan + beri peringkat. Input diasumsikan sudah 1 baris per siswa.
 * Nilai null dianggap paling rendah. Peringkat kompetisi (1, 1, 3).
 */
export function rankLegerRows(rows: LegerRowInput[]): LegerRow[] {
  const withDuration: LegerRow[] = rows.map((r) => ({
    ...r,
    durationSeconds: durationSeconds(r.started_at, r.finished_at),
    rank: 0,
  }));
  const scoreOf = (r: LegerRow) => (r.score === null ? -1 : Number(r.score));
  const durOf = (r: LegerRow) => (r.durationSeconds === null ? Number.POSITIVE_INFINITY : r.durationSeconds);
  withDuration.sort((a, b) => {
    const ds = scoreOf(b) - scoreOf(a);
    if (ds !== 0) return ds;
    return durOf(a) - durOf(b);
  });
  for (let i = 0; i < withDuration.length; i++) {
    const r = withDuration[i];
    // Peringkat = 1 + jumlah baris yang "lebih baik" (nilai lebih tinggi,
    // atau nilai sama tapi durasi lebih cepat).
    let better = 0;
    for (let j = 0; j < i; j++) {
      const o = withDuration[j];
      if (scoreOf(o) > scoreOf(r) || (scoreOf(o) === scoreOf(r) && durOf(o) < durOf(r))) better++;
    }
    r.rank = better + 1;
  }
  return withDuration;
}

/** Format unduhan leger: satu pilihan, Excel (.xlsx) atau PDF. */
export type LegerFormat = "xlsx" | "pdf";

/**
 * Baca pilihan format dari query (?format=xlsx|pdf). Kosong = xlsx
 * (pemanggil lama). Nilai lain -> null supaya route menolak dengan
 * pesan jelas, bukan diam-diam mengunduh format yang salah.
 */
export function parseLegerFormat(raw: string | null | undefined): LegerFormat | null {
  if (raw === null || raw === undefined || raw === "") return "xlsx";
  const f = raw.trim().toLowerCase();
  if (f === "xlsx" || f === "xls") return "xlsx";
  if (f === "pdf") return "pdf";
  return null;
}

/** Nama file unduhan, mis. "leger-tka-bahasa-indonesia-sd-negeri-talang.xlsx" / ".pdf". */
export function legerFilename(title: string, schoolName: string, format: LegerFormat = "xlsx"): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "leger";
  return `leger-${slug(title)}-${slug(schoolName)}.${format}`;
}
