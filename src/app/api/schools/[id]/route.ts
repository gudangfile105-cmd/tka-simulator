import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Edit sekolah (nama + alamat) — hanya admin.
 * Nama harus unik (kolom schools.name UNIQUE); bila nama baru sudah
 * dipakai sekolah lain, ditolak dengan pesan jelas, tidak diam-diam gagal.
 */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const schoolId = Number(id);
  if (!Number.isInteger(schoolId) || schoolId <= 0) {
    return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim();
  const address = String(body.address ?? "").trim();
  if (!name || name.length > 150) {
    return NextResponse.json(
      { error: "Nama sekolah wajib diisi (maks. 150 karakter)." },
      { status: 400 }
    );
  }
  const cur = await query<{ id: number }>(`SELECT id FROM schools WHERE id = $1`, [schoolId]);
  if (!cur.rows[0]) {
    return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 404 });
  }
  const dup = await query<{ id: number }>(
    `SELECT id FROM schools WHERE LOWER(name) = LOWER($1) AND id <> $2`,
    [name, schoolId]
  );
  if (dup.rows.length > 0) {
    return NextResponse.json(
      { error: "Sekolah dengan nama itu sudah ada." },
      { status: 400 }
    );
  }
  await query(`UPDATE schools SET name = $1, address = $2 WHERE id = $3`, [
    name,
    address,
    schoolId,
  ]);
  return NextResponse.json({ ok: true, id: schoolId, name, address });
}

/**
 * Hapus sekolah — hanya admin, dan AMAN:
 * ditolak (409) bila sekolah masih punya data terkait (siswa, akun
 * guru/siswa, paket soal, jadwal, bahan upload). Data siswa/guru tidak
 * pernah ikut terhapus diam-diam; admin harus memindahkan/menghapus
 * data terkait itu dulu secara sadar.
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const schoolId = Number(id);
  if (!Number.isInteger(schoolId) || schoolId <= 0) {
    return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
  }
  const cur = await query<{ name: string }>(
    `SELECT name FROM schools WHERE id = $1`,
    [schoolId]
  );
  if (!cur.rows[0]) {
    return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 404 });
  }

  const counts = await query<{
    students: string;
    teachers: string;
    student_users: string;
    packages: string;
    schedules: string;
    materials: string;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM students WHERE school_id = $1) AS students,
       (SELECT COUNT(*) FROM users WHERE school_id = $1 AND role = 'guru') AS teachers,
       (SELECT COUNT(*) FROM users WHERE school_id = $1 AND role = 'siswa') AS student_users,
       (SELECT COUNT(*) FROM packages WHERE school_id = $1) AS packages,
       (SELECT COUNT(*) FROM schedules WHERE school_id = $1) AS schedules,
       (SELECT COUNT(*) FROM material_uploads WHERE school_id = $1) AS materials`,
    [schoolId]
  ).catch(async () => {
    // Tabel material_uploads mungkin belum ada di database lama —
    // hitung tanpa tabel itu, jangan gagalkan seluruh penghapusan.
    const r = await query<{
      students: string;
      teachers: string;
      student_users: string;
      packages: string;
      schedules: string;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM students WHERE school_id = $1) AS students,
         (SELECT COUNT(*) FROM users WHERE school_id = $1 AND role = 'guru') AS teachers,
         (SELECT COUNT(*) FROM users WHERE school_id = $1 AND role = 'siswa') AS student_users,
         (SELECT COUNT(*) FROM packages WHERE school_id = $1) AS packages,
         (SELECT COUNT(*) FROM schedules WHERE school_id = $1) AS schedules`,
      [schoolId]
    );
    return { rows: [{ ...r.rows[0], materials: "0" }] };
  });
  const c = counts.rows[0];
  const related: string[] = [];
  if (Number(c.students) > 0) related.push(`${c.students} siswa`);
  if (Number(c.teachers) > 0) related.push(`${c.teachers} akun guru`);
  if (Number(c.student_users) > 0) related.push(`${c.student_users} akun siswa yang pernah login`);
  if (Number(c.packages) > 0) related.push(`${c.packages} paket soal`);
  if (Number(c.schedules) > 0) related.push(`${c.schedules} jadwal ujian`);
  if (Number(c.materials) > 0) related.push(`${c.materials} bahan upload`);
  if (related.length > 0) {
    return NextResponse.json(
      {
        error: `Sekolah "${cur.rows[0].name}" belum bisa dihapus karena masih punya ${related.join(", ")}. Pindahkan atau hapus data itu dulu, baru hapus sekolahnya.`,
        related: {
          students: Number(c.students),
          teachers: Number(c.teachers),
          student_users: Number(c.student_users),
          packages: Number(c.packages),
          schedules: Number(c.schedules),
          materials: Number(c.materials),
        },
      },
      { status: 409 }
    );
  }

  await query(`DELETE FROM schools WHERE id = $1`, [schoolId]);
  return NextResponse.json({ ok: true, id: schoolId, name: cur.rows[0].name });
}
