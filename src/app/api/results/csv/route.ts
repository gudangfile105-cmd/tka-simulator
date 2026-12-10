import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { visibleClasses } from "@/lib/scope";

export const dynamic = "force-dynamic";

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET() {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  const r = await query<{
    student_name: string;
    nis: string;
    rombel: string;
    schedule_title: string;
    package_title: string;
    score: number | null;
    finished_at: string | null;
  }>(
    me.role === "admin"
      ? `SELECT s.name AS student_name, s.nis, s.rombel, sc.title AS schedule_title,
              p.title AS package_title, a.score, a.finished_at
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE a.status = 'finished' ORDER BY s.rombel, s.name`
      : `SELECT s.name AS student_name, s.nis, s.rombel, sc.title AS schedule_title,
              p.title AS package_title, a.score, a.finished_at
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE a.status = 'finished' AND s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2
         ORDER BY s.rombel, s.name`,
    me.role === "admin" ? [] : [classes, me.schoolId ?? null]
  );
  // Pemisah ";" (bukan ","): Excel berbahasa Indonesia memakai ";" sebagai
  // pemisah kolom — file berkoma dibuka langsung jadi satu kolom saja
  // (semua isi menumpuk di kolom A). BOM UTF-8 di depan supaya huruf
  // Indonesia tampil benar.
  const SEP = ";";
  const header = ["Nama", "NIS", "Rombel", "Ujian", "Paket", "Nilai", "Selesai"];
  const lines = [header.map(csvCell).join(SEP)];
  for (const row of r.rows) {
    lines.push(
      [
        row.student_name,
        row.nis,
        row.rombel,
        row.schedule_title,
        row.package_title,
        row.score === null ? "" : Math.round(Number(row.score)),
        row.finished_at
          ? new Date(row.finished_at)
              .toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
              .replace(", ", " ")
          : "",
      ]
        .map(csvCell)
        .join(SEP)
    );
  }
  return new Response("\uFEFF" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="leger-nilai.csv"',
    },
  });
}
