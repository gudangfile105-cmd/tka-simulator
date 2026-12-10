import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage, visibleClasses } from "@/lib/scope";
import { parseScheduleTime } from "@/lib/time";

export const dynamic = "force-dynamic";

async function loadSchedule(id: string) {
  const r = await query<{
    id: number;
    package_id: number;
    package_owner_id: number | null;
    package_school_id: number | null;
    school_id: number | null;
    rombel: string;
  }>(
    `SELECT sc.id, sc.package_id, p.owner_id AS package_owner_id, p.school_id AS package_school_id, sc.school_id, sc.rombel
     FROM schedules sc JOIN packages p ON p.id = sc.package_id WHERE sc.id = $1`,
    [id]
  );
  return r.rows[0] ?? null;
}

function canManage(me: Awaited<ReturnType<typeof requireUser>>, s: { rombel: string; package_owner_id: number | null; package_school_id?: number | null; school_id?: number | null }) {
  if (me instanceof Response) return false;
  if (me.role === "admin") return true;
  if (me.role === "guru") {
    // Jadwal milik sekolah lain tidak bisa dikelola, walau rombelnya sama (VI).
    if (s.school_id !== undefined && s.school_id !== null && me.schoolId !== undefined && me.schoolId !== null && s.school_id !== me.schoolId) return false;
    return (
      (me.classes ?? []).includes(s.rombel) &&
      canSeePackage(me, { owner_id: s.package_owner_id, school_id: s.package_school_id })
    );
  }
  return false;
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const s = await loadSchedule(id);
  if (!s) return NextResponse.json({ error: "Jadwal tidak ditemukan." }, { status: 404 });
  if (!canManage(me, s)) {
    return NextResponse.json({ error: "Jadwal ini bukan hak Anda." }, { status: 403 });
  }
  const body = await req.json();
  const title = String(body.title ?? "").trim();
  const rombel = String(body.rombel ?? s.rombel).trim();
  const duration = Number(body.durationMinutes ?? 60) || 60;
  const status = String(body.status ?? "active");
  const startsAt = parseScheduleTime(body.startsAt);
  const endsAt = parseScheduleTime(body.endsAt);
  if (me.role === "guru") {
    const classes = await visibleClasses(me);
    if (!classes.includes(rombel)) {
      return NextResponse.json(
        { error: "Jadwal hanya bisa untuk kelas yang Anda ampu." },
        { status: 403 }
      );
    }
  }
  await query(
    `UPDATE schedules SET title = $1, rombel = $2, duration_minutes = $3,
     status = $4, starts_at = $5, ends_at = $6 WHERE id = $7`,
    [title || "Ujian", rombel, duration, status, startsAt, endsAt, id]
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const s = await loadSchedule(id);
  if (!s) return NextResponse.json({ error: "Jadwal tidak ditemukan." }, { status: 404 });
  if (!canManage(me, s)) {
    return NextResponse.json({ error: "Jadwal ini bukan hak Anda." }, { status: 403 });
  }
  await query(`DELETE FROM schedules WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}
