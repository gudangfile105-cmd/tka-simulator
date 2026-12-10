import { readFileSync } from "node:fs";
import { parseMaterialFile } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/material-parse.ts";

for (const f of ["/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/tests/bahan-contoh/bahan-pecahan.pdf", "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/tests/bahan-contoh/bahan-pecahan.docx"]) {
  const buf = readFileSync(f);
  const r = await parseMaterialFile(buf, f.split("/").pop()!, "application/octet-stream");
  console.log("=== ", f);
  console.log("kind:", r.kind, "| chars:", r.text.length, "| truncated:", r.truncated, "| images:", r.images.length);
  console.log("text head:", JSON.stringify(r.text.slice(0, 200)));
  console.log("has 'senilai':", r.text.includes("senilai"), "| has '1/4':", r.text.includes("1/4"));
  for (const img of r.images) {
    console.log("image:", img.name, img.width + "x" + img.height, "dataUrl len:", img.dataUrl.length, "prefix:", img.dataUrl.slice(0, 30));
  }
}
// format tidak didukung
try {
  await parseMaterialFile(Buffer.from("hello"), "bahan.txt", "text/plain");
  console.log("ERROR: txt tidak ditolak");
} catch (e) {
  console.log("txt ditolak OK:", (e as Error).message);
}
console.log("TEST MATERIAL OK");
