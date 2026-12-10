# Pengujian TKA SIMULATOR v2

Jalankan dari root copy v2 (butuh `npm install` dulu):

```bash
npx tsx tests/test-material.mts            # parse PDF/DOCX contoh -> teks + gambar
npx tsx tests/test-material-generate.mts   # bahan -> prompt -> draf 4 tipe (Gemini di-mock)
npx tsx tests/test-generate-40-v2.mts      # perbaikan retry 40 soal (Gemini di-mock)
```

`tests/bahan-contoh/` berisi `bahan-pecahan.pdf` dan `bahan-pecahan.docx`
(materi pecahan Kelas VI + 1 gambar diagram lingkaran) dan skrip
`buat-bahan-contoh.py` untuk membuatnya ulang. Uji HTTP end-to-end
(login guru/siswa, upload bahan, ujian 4 tipe + gambar, isolasi sekolah)
tercatat di laporan serah terima; butuh PostgreSQL lokal + `npm start`.
