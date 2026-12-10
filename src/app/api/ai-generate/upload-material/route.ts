import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import {
  parseMaterialFile,
  MAX_MATERIAL_FILE_BYTES,
} from "@/lib/material-parse";
import { saveMaterial } from "@/lib/materials";

export const dynamic = "force-dynamic";
// PDF bergambar bisa butuh waktu parsing lama (terutama ekstraksi gambar);
// tanpa maxDuration, Vercel memakai batas default 15 detik dan fungsi
// yang kehabisan waktu dikembalikan sebagai HTTP 500 misterius.
export const maxDuration = 60;

/**
 * POST /api/ai-generate/upload-material
 *
 * Guru meng-upload bahan soal (PDF / DOCX). Sistem mengekstrak teksnya
 * (+ mendeteksi gambar di dalam bahan) dan MENYIMPAN hasilnya ke tabel
 * material_uploads — baru setelah itu guru mengklik "Ekstrak Soal".
 * Respons membawa materialId + saved:true bila tersimpan di database.
 * Bila tabel belum ada (migrasi belum dijalankan), bahan tetap
 * dikembalikan sebagai draf di memori (saved:false) dengan pesan jelas,
 * supaya upload tidak gagal total.
 */
export async function POST(req: Request) {
  // Upload bahan HANYA untuk admin (generate hanya admin sejak 2026-12-10).
  const me = await requireUser(["admin"]);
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
      { error: "Ukuran file maksimal 4 MB (batas server)." },
      { status: 400 }
    );
  }
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await parseMaterialFile(buffer, file.name, file.type);
    // Gagal SIMPAN tidak boleh menggagalkan upload: bahan tetap
    // dikembalikan sebagai draf di memori dengan catatan yang jelas.
    // (Sebelumnya: error simpan apa pun selain tabel-hilang melempar ke
    // catch dan upload gagal total dengan pesan yang membingungkan.)
    let saved: { id: number | null; tableMissing: boolean };
    let saveError: string | null = null;
    try {
      saved = await saveMaterial(me, result);
    } catch (e) {
      saved = { id: null, tableMissing: false };
      saveError = e instanceof Error ? e.message : "tidak diketahui";
    }
    return NextResponse.json({
      fileName: result.fileName,
      kind: result.kind,
      text: result.text,
      truncated: result.truncated,
      charCount: result.text.length,
      images: result.images,
      imageNote: result.imageNote ?? null,
      pageTexts: result.pageTexts ?? [],
      materialId: saved.id,
      saved: saved.id !== null,
      saveNote: saved.tableMissing
        ? "Bahan belum tersimpan di database — jalankan migrasi-bahan-tka.sql sekali di Supabase, lalu upload ulang. Untuk sekarang bahan hanya tersimpan di halaman ini."
        : saveError
          ? `Bahan tidak tersimpan di database (${saveError}) — untuk sekarang bahan hanya tersimpan di halaman ini. Coba upload ulang; bila tetap, periksa database di Supabase.`
          : null,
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
