"""Bahan contoh untuk uji upload bahan soal TKA SIMULATOR v2.

Membuat dua file bahan (PDF + DOCX) berisi teks materi Matematika Kelas VI
tentang pecahan, masing-masing dengan satu gambar (diagram lingkaran pecahan).
"""
import pathlib
from PIL import Image, ImageDraw

OUT = pathlib.Path("/tmp/bahan-contoh")
OUT.mkdir(exist_ok=True)

# --- Gambar contoh: lingkaran dibagi 4, satu bagian diarsir (1/4) ---
img_path = OUT / "pecahan-seperempat.png"
img = Image.new("RGB", (400, 400), "white")
d = ImageDraw.Draw(img)
d.ellipse([20, 20, 380, 380], outline="black", width=4)
d.line([200, 20, 200, 380], fill="black", width=4)
d.line([20, 200, 380, 200], fill="black", width=4)
d.pieslice([20, 20, 380, 380], start=270, end=360, fill="#f97316")
d.text((285, 95), "1/4", fill="black")
img.save(img_path)

TEKS = [
    "Materi: Pecahan Sederhana — Kelas VI",
    "",
    "Pecahan adalah bilangan yang menyatakan bagian dari keseluruhan. "
    "Pecahan ditulis dalam bentuk a/b, dengan a disebut pembilang dan b "
    "disebut penyebut. Contoh: 1/2 berarti satu bagian dari dua bagian yang sama besar.",
    "",
    "Pecahan senilai adalah pecahan yang nilainya sama meskipun pembilang dan "
    "penyebutnya berbeda. Contoh: 1/2 senilai dengan 2/4 dan 3/6, karena "
    "ketiganya menyatakan setengah bagian.",
    "",
    "Perhatikan gambar berikut. Gambar lingkaran dibagi menjadi 4 bagian yang "
    "sama besar, dan 1 bagian diarsir. Bagian yang diarsir menyatakan pecahan 1/4.",
    "",
    "Menyederhanakan pecahan: bagi pembilang dan penyebut dengan bilangan yang "
    "sama. Contoh: 4/8 disederhanakan menjadi 1/2 karena 4 dibagi 4 sama dengan 1 "
    "dan 8 dibagi 4 sama dengan 2.",
    "",
    "Membandingkan pecahan: pecahan dengan penyebut sama dibandingkan melalui "
    "pembilangnya. Contoh: 3/5 lebih besar dari 2/5 karena 3 lebih besar dari 2.",
]

# --- DOCX ---
from docx import Document
from docx.shared import Inches

doc = Document()
doc.add_heading("Bahan Soal: Pecahan Sederhana — Kelas VI", level=1)
for para in TEKS:
    if para:
        doc.add_paragraph(para)
doc.add_picture(str(img_path), width=Inches(2.5))
doc.add_paragraph("Gambar 1: Lingkaran dibagi 4 bagian, 1 bagian diarsir (1/4).")
docx_path = OUT / "bahan-pecahan.docx"
doc.save(docx_path)

# --- PDF ---
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image as RLImage
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import cm

pdf_path = OUT / "bahan-pecahan.pdf"
styles = getSampleStyleSheet()
story = [Paragraph("Bahan Soal: Pecahan Sederhana — Kelas VI", styles["Heading1"])]
for para in TEKS:
    if para:
        story.append(Paragraph(para, styles["Normal"]))
        story.append(Spacer(1, 6))
story.append(RLImage(str(img_path), width=6 * cm, height=6 * cm))
story.append(Paragraph("Gambar 1: Lingkaran dibagi 4 bagian, 1 bagian diarsir (1/4).", styles["Normal"]))
SimpleDocTemplate(str(pdf_path), pagesize=A4).build(story)

print("DOCX:", docx_path, docx_path.stat().st_size, "byte")
print("PDF:", pdf_path, pdf_path.stat().st_size, "byte")
print("IMG:", img_path, img_path.stat().st_size, "byte")
