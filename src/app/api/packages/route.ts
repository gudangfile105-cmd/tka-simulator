import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage, ownerLabel } from "@/lib/scope";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const r = await query<{
    id: number;
    title: string;
    subject: string;
    description: string;
    owner_id: number | null;
    school_id: number | null;
    owner_name: string | null;
    created_at: string;
    question_count: string;
  }>(
    `SELECT p.id, p.title, p.subject, p.description, p.owner_id, p.school_id,
            u.name AS owner_name, p.created_at,
            (SELECT COUNT(*) FROM questions q WHERE q.package_id = p.id) AS question_count
     FROM packages p LEFT JOIN users u ON u.id = p.owner_id
     ORDER BY p.created_at DESC`
  );
  const pkgs = r.rows
    .filter((p) => canSeePackage(me, p))
    .map((p) => ({
      ...p,
      question_count: Number(p.question_count),
      label: ownerLabel(p, me),
      editable: me.role === "admin" || (me.role === "guru" && p.owner_id === me.id),
    }));
  return NextResponse.json({ packages: pkgs });
}

export async function POST(req: Request) {
  // Buat paket HANYA admin (2026-12-10): akun guru/sekolah hanya
  // melihat paket admin, tidak membuat paket sendiri.
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const title = String(body.title ?? "").trim();
  const subject = String(body.subject ?? "").trim();
  const description = String(body.description ?? "").trim();
  if (!title) {
    return NextResponse.json({ error: "Judul paket wajib diisi." }, { status: 400 });
  }
  // Paket buatan guru dimiliki guru itu; paket buatan admin = Paket bersama.
  const ownerId = me.role === "guru" ? me.id : null;
  const schoolId = me.role === "guru" ? me.schoolId ?? null : (body.school_id ? Number(body.school_id) : null);
  const r = await query<{ id: number }>(
    `INSERT INTO packages (title, subject, description, owner_id, school_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [title, subject, description, ownerId, schoolId]
  );
  return NextResponse.json({ ok: true, id: r.rows[0].id });
}
