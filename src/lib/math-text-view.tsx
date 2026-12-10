/**
 * MathText — menampilkan teks soal dengan pecahan bertingkat yang benar.
 * \frac{3}{4} dirender sebagai pembilang 3 di atas GARIS PER mendatar
 * dengan penyebut 4 di bawahnya (bukan "3/4" garis miring). Simbol
 * matematika lain (× ÷ − ≤ ≥ √ ² ³ ° %) tampil apa adanya.
 * Dipakai di semua tempat soal ditampilkan: editor draf, daftar Bank
 * Soal, pemain ujian, dan analisis butir soal.
 */
import { normalizeMathText, parseMathSegments } from "./math-text";

function Fraction({ num, den }: { num: string; den: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        verticalAlign: "middle",
        margin: "0 2px",
        lineHeight: 1.15,
        fontSize: "0.92em",
      }}
    >
      <span style={{ padding: "0 3px" }}>{num}</span>
      <span
        style={{
          width: "100%",
          borderTop: "1.5px solid currentColor",
          lineHeight: 0,
        }}
      >
        &nbsp;
      </span>
      <span style={{ padding: "0 3px" }}>{den}</span>
    </span>
  );
}

export function MathText({ text }: { text: string }) {
  // Normalisasi dulu di sini juga: draf lama yang tersimpan rusak
  // (form-feed ▲rac, garis miring) ikut tampil benar tanpa ubah data.
  const segments = parseMathSegments(normalizeMathText(text ?? ""));
  return (
    <>
      {segments.map((s, i) =>
        s.kind === "frac" ? (
          <Fraction key={i} num={s.num ?? ""} den={s.den ?? ""} />
        ) : (
          <span key={i}>{s.text}</span>
        )
      )}
    </>
  );
}
