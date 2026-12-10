/**
 * MathText — menampilkan teks soal dengan pecahan bertingkat yang benar
 * dan alinea yang rapi.
 *
 * - \frac{3}{4} dirender sebagai pembilang 3 di atas GARIS PER mendatar
 *   dengan penyebut 4 di bawahnya (bukan "3/4" garis miring). Simbol
 *   matematika lain (× ÷ − ≤ ≥ √ ² ³ ° %) tampil apa adanya.
 * - Alinea (2026-12-10, Este): teks dipisah per baris kosong menjadi
 *   <p> sendiri-sendiri, rata kiri-kanan (justify) bila alineanya
 *   panjang (lebih dari 1 baris), line-height 1,7, dan jarak antar
 *   alinea. Baris baru tunggal di dalam alinea jadi <br/>.
 * - Soal pendek satu baris (mis. soal Matematika) tampil persis seperti
 *   dulu: tanpa <p>, tanpa jarak tambahan, rata kiri — karena alinea
 *   pendek tidak di-justify.
 * Dipakai di semua tempat soal ditampilkan: editor draf, daftar Bank
 * Soal, pemain ujian, dan analisis butir soal.
 */
import React from "react"; // Dipakai transform JSX klasik saat dijalankan via tsx (tes).
import type { ReactNode } from "react";
import {
  normalizeMathText,
  parseMathSegments,
  splitParagraphs,
  type MathSegment,
} from "./math-text";

/** Alinea lebih panjang dari ini dianggap lebih dari 1 baris -> justify. */
const JUSTIFY_MIN_LEN = 70;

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

/** Render segmen (teks + pecahan) satu alinea; \n tunggal jadi <br/>. */
function renderSegments(segments: MathSegment[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  segments.forEach((s, i) => {
    if (s.kind === "frac") {
      out.push(
        <Fraction key={`${keyPrefix}-${i}`} num={s.num ?? ""} den={s.den ?? ""} />
      );
      return;
    }
    const lines = s.text.split("\n");
    lines.forEach((line, li) => {
      if (li > 0) out.push(<br key={`${keyPrefix}-${i}-br${li}`} />);
      if (line) out.push(<span key={`${keyPrefix}-${i}-l${li}`}>{line}</span>);
    });
  });
  return out;
}

export function MathText({ text }: { text: string }) {
  // Normalisasi dulu di sini juga: draf lama yang tersimpan rusak
  // (form-feed ▲rac, garis miring) ikut tampil benar tanpa ubah data.
  const normalized = normalizeMathText(text ?? "");
  const paragraphs = splitParagraphs(normalized);
  if (paragraphs.length === 0) return null;
  if (paragraphs.length === 1 && !paragraphs[0].includes("\n")) {
    // Satu baris pendek: tampil inline persis seperti dulu — tanpa <p>,
    // tanpa jarak tambahan, rata kiri. Pilihan jawaban dan soal Matematika
    // pendek masuk jalur ini, jadi tampilannya tidak berubah.
    return <>{renderSegments(parseMathSegments(paragraphs[0]), "p0")}</>;
  }
  return (
    <>
      {paragraphs.map((para, pi) => {
        // Justify hanya untuk alinea panjang (lebih dari ~1 baris).
        // Alinea pendek (mis. kalimat pengantar "Bacalah teks berikut ...")
        // tetap rata kiri supaya tidak renggang aneh.
        const long =
          para.replace(/\s+/g, " ").trim().length > JUSTIFY_MIN_LEN;
        return (
          <p
            key={pi}
            style={{
              textAlign: long ? "justify" : "left",
              textJustify: "inter-word",
              lineHeight: 1.7,
              margin: pi === paragraphs.length - 1 ? "0" : "0 0 10px",
            }}
          >
            {renderSegments(parseMathSegments(para), `p${pi}`)}
          </p>
        );
      })}
    </>
  );
}
