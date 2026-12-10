import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Font dibundel lokal (public/fonts) — next/font/google gagal di
// lingkungan build tertentu karena respons Google Fonts tidak terurai
// oleh loader; font yang sama, kini tanpa dependensi jaringan saat build.
const nunito = localFont({
  src: "../../public/fonts/nunito.woff2",
  variable: "--font-nunito",
  weight: "400 900",
});

// Aksara Jawa (Hanacaraka): Nunito tidak punya glyph aksara Jawa, jadi
// tanpa font ini soal Bahasa Jawa yang mengandung aksara Jawa tampil
// sebagai kotak-kotak di perangkat yang tidak punya font Jawa bawaan.
// Noto Sans Javanese dimuat sebagai cadangan di tumpukan font (lihat
// globals.css): huruf Latin tetap Nunito, aksara Jawa jatuh ke font ini.
const notoJavanese = localFont({
  src: "../../public/fonts/noto-sans-javanese.woff2",
  variable: "--font-javanese",
  weight: "400 700",
});

export const metadata: Metadata = {
  title: "TKA SIMULATOR",
  description: "TKA SIMULATOR - Tes Kemampuan Akademik, Kelas VI",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body className={`${nunito.variable} ${notoJavanese.variable}`}>{children}</body>
    </html>
  );
}
