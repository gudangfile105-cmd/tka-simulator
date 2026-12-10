// Tampilkan langsung saat pindah menu, supaya klik terasa responsif
// dan halaman lama tidak terlihat "beku" selama data halaman baru
// dimuat. Isi halaman tetap dimuat oleh komponen halaman itu sendiri.
export default function Loading() {
  return <div className="loading">Memuat…</div>;
}
