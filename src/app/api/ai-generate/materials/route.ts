import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { listMaterials } from "@/lib/materials";

export const dynamic = "force-dynamic";

/**
 * GET /api/ai-generate/materials
 *
 * Daftar bahan soal yang sudah tersimpan milik guru/admin yang login
 * (maks. 5 terbaru), supaya bahan bisa dipakai ulang tanpa upload lagi.
 * Bila tabel material_uploads belum ada, mengembalikan daftar kosong
 * dengan tableMissing:true (bukan error).
 */
export async function GET() {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { materials, tableMissing } = await listMaterials(me);
  return NextResponse.json({
    materials: materials.map((m) => ({
      id: m.id,
      fileName: m.fileName,
      kind: m.kind,
      text: m.text,
      truncated: m.truncated,
      charCount: m.charCount,
      images: m.images,
      createdAt: m.createdAt,
    })),
    tableMissing,
  });
}
