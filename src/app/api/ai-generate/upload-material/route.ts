import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import {
  parseMaterialFile,
  MAX_MATERIAL_FILE_BYTES,
} from "@/lib/material-parse";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai-generate/upload-material
 *
 * Guru meng-upload bahan soal (PDF / DOCX). Sistem mengekstrak teksnya
 * (+ mendeteksi gambar di dalam bahan) dan mengembalikannya sebagai draf
 * bahan — teks masuk ke kolom Materi, gambar bisa dilampirkan ke draf soal.
 * File TIDAK disimpan ke database; hanya hasil ekstraksi yang dikembalikan.
 */
export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Pilih file bahan soal (PDF atau Word .docx)." },
      { status: 400 }
    );
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "File kosong." }, { status: 400 });
  }
  if (file.size > MAX_MATERIAL_FILE_BYTES) {
    return NextResponse.json(
      { error: "Ukuran file maksimal 10 MB." },
      { status: 400 }
    );
  }
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await parseMaterialFile(buffer, file.name, file.type);
    return NextResponse.json({
      fileName: result.fileName,
      kind: result.kind,
      text: result.text,
      truncated: result.truncated,
      charCount: result.text.length,
      images: result.images,
    });
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? e.message
            : "Gagal membaca file bahan. Pastikan file PDF / DOCX tidak rusak.",
      },
      { status: 400 }
    );
  }
}
