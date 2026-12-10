/**
 * Gambar soal yang responsif — dipakai di draf, Bank Soal, pemain ujian,
 * dan Penilaian.
 *
 * Aturan tampilan (2026-12-10): gambar TIDAK BOLEH meluber di layar HP.
 * max-width 100% + height auto membuat gambar mengecil mengikuti lebar
 * layar (lebar ~390 px), dengan caption di bawahnya. Gambar bahan sendiri
 * sudah dikecilkan saat upload (lebar maks. 800 px, JPEG) supaya cepat
 * dibuka di HP dan muat di kolom image_url.
 */
export function QuestionImage({
  src,
  caption,
  maxHeight,
  alt = "Gambar soal",
}: {
  src: string;
  caption?: string | null;
  maxHeight?: number;
  alt?: string;
}) {
  return (
    <div style={{ textAlign: "center", margin: "8px 0" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        style={{
          display: "block",
          margin: "0 auto",
          maxWidth: "100%",
          height: "auto",
          ...(maxHeight ? { maxHeight } : {}),
          borderRadius: 8,
        }}
      />
      {caption ? (
        <div className="hint" style={{ textAlign: "center", marginTop: 4 }}>
          {caption}
        </div>
      ) : null}
    </div>
  );
}
