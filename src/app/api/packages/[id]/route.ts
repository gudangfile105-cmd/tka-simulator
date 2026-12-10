import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEditPackage, canSeePackage, ownerLabel } from "@/lib/scope";

export const dynamic = "force-dynamic";

async function loadPackage(id: string) {
  const r = await query<{
    id: number;
    title: string;
    subject: string;
    description: string;
    owner_id: number | null;
    school_id: number | null;
    owner_name: string | null;
  }>(
    `SELECT p.id, p.title, p.subject, p.description, p.owner_id, p.school_id, u.name AS owner_name
     FROM packages p LEFT JOIN users u ON u.id = p.owner_id WHERE p.id = $1`,
    [id]
  );
  return r.rows[0] ?? null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const p = await loadPackage(id);
  if (!p) return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  if (!canSeePackage(me, p)) {
    return NextResponse.json(
      { error: "Paket ini milik guru lain dan tidak dapat dibuka." },
      { status: 403 }
    );
  }
  return NextResponse.json({
    package: {
      ...p,
      label: ownerLabel(p, me),
      editable: canEditPackage(me, p),
    },
  });
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const p = await loadPackage(id);
  if (!p) return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  // Ubah paket HANYA admin (2026-12-10): akun guru/sekolah baca saja.
  if (me.role === "guru") {
    return NextResponse.json(
      { error: "Akun sekolah hanya dapat melihat paket soal, tidak dapat mengubahnya." },
      { status: 403 }
    );
  }
  if (!canEditPackage(me, p)) {
    return NextResponse.json(
      { error: "Paket ini bukan milik Anda dan tidak dapat diubah." },
      { status: 403 }
    );
  }
  const body = await req.json();
  await query(
    `UPDATE packages SET title = $1, subject = $2, description = $3 WHERE id = $4`,
    [
      String(body.title ?? p.title).trim(),
      String(body.subject ?? p.subject).trim(),
      String(body.description ?? p.description).trim(),
      id,
    ]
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
  const p = await loadPackage(id);
  if (!p) return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  // Hapus paket HANYA admin (2026-12-10): akun guru/sekolah baca saja.
  if (me.role === "guru") {
    return NextResponse.json(
      { error: "Akun sekolah hanya dapat melihat paket soal, tidak dapat menghapusnya." },
      { status: 403 }
    );
  }
  if (!canEditPackage(me, p)) {
    return NextResponse.json(
      { error: "Paket ini bukan milik Anda dan tidak dapat dihapus." },
      { status: 403 }
    );
  }
  await query(`DELETE FROM packages WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}
