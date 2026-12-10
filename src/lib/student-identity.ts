/**
 * Identitas siswa untuk login nama + kelas (tanpa NIS/kata sandi).
 *
 * Aturan pencocokan (sama seperti aplikasi Muse):
 * - Nama: dipangkas spasi ujung dan spasi ganda di tengah; pencocokan
 *   tidak membedakan huruf besar/kecil ("antonius  boli" cocok dengan
 *   "Antonius Boli").
 * - Rombel: "V" dan "Kelas V" adalah kelas yang SAMA. Ejaan yang
 *   tersimpan mengikuti data yang sudah ada (impor Excel dan jadwal
 *   memakai bentuk tanpa awalan: "V", "X-A"); tampilan selalu memakai
 *   "Kelas V" lewat displayRombel. Pencocokan login mengabaikan awalan
 *   "Kelas " (lihat rombelKey dan langkah 0 di student-login), dan
 *   daftar kelas dibuang ejaan gandanya (dedupeRombels) — jadi login
 *   tidak pernah membuat baris siswa ganda hanya karena ejaan kelas.
 * - Dua siswa di kelas yang sama dengan nama yang persis sama berbagi satu
 *   baris data — pengawasan live dan kunci akun guru adalah pengendalinya.
 */

/** Rapikan nama: pangkas spasi ujung, jadikan spasi ganda satu spasi. */
export function normalizeStudentName(name: string): string {
  return String(name ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

/** Normalisasi nama rombel ke bentuk kanonis. */
export function normalizeRombel(input: string): string {
  const clean = String(input ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!clean) return "";
  const m = clean.match(/^kelas\s+(.+)$/i);
  if (m) return `Kelas ${m[1].toUpperCase()}`;
  return clean.toUpperCase();
}

/**
 * Samakan rombel masukan dengan kelas yang sudah dikenal di sistem.
 * Mencocokkan tanpa membedakan huruf besar/kecil, dengan atau tanpa
 * awalan "Kelas ". Bila tidak ada yang cocok, kembalikan bentuk kanonis
 * (kelas baru).
 */
export function resolveRombel(input: string, known: string[]): string {
  const norm = normalizeRombel(input);
  if (!norm) return "";
  const lower = norm.toLowerCase();
  const variants = new Set<string>([
    lower,
    lower.replace(/^kelas\s+/, ""),
    `kelas ${lower.replace(/^kelas\s+/, "")}`,
  ]);
  for (const k of known) {
    if (variants.has(k.toLowerCase())) return k;
  }
  return norm;
}

/**
 * Kunci kanonis rombel untuk perbandingan: "Kelas V" dan "V" sama-sama
 * menjadi "V"; "Kelas X-A" dan "X-A" sama-sama menjadi "X-A".
 * Dipakai supaya pencocokan siswa tidak gagal hanya karena ejaan kelas
 * berbeda ("V" vs "Kelas V") — itu penyebab baris siswa ganda saat login.
 */
export function rombelKey(input: string): string {
  return normalizeRombel(input).replace(/^kelas\s+/i, "");
}

/**
 * Buang ejaan ganda dari daftar rombel ("V" dan "Kelas V" -> satu saja).
 * Ejaan tanpa awalan "Kelas " didahulukan supaya cocok dengan data impor
 * (siswa dan jadwal memakai bentuk tanpa awalan).
 */
export function dedupeRombels(list: string[]): string[] {
  const seen = new Map<string, string>();
  for (const item of list) {
    const key = rombelKey(item);
    if (!key) continue;
    const cur = seen.get(key);
    if (cur === undefined) {
      seen.set(key, item);
    } else if (/^kelas\s+/i.test(cur) && !/^kelas\s+/i.test(item)) {
      seen.set(key, item);
    }
  }
  return [...seen.values()];
}

/**
 * Label rombel untuk tampilan: "Kelas V" tetap "Kelas V", "V" menjadi
 * "Kelas V". Mencegah tampilan ganda "Kelas Kelas V" karena nilai yang
 * tersimpan sudah ternormalisasi dengan awalan "Kelas ".
 */
export function displayRombel(v: string): string {
  const t = v.trim();
  return /^kelas\s/i.test(t) ? t : `Kelas ${t}`;
}
