// Uji judul aplikasi yang bisa diedit admin (Profil Sekolah -> semua pengguna).
// Mock / tanpa DB. Membuktikan:
// (1) normalizeAppTitle: spasi dirapikan, kosong / >100 karakter ditolak;
// (2) publicSettingsFromRows hanya mengembalikan app_title + school_name —
//     kunci API, URL database, dan kunci lain TIDAK PERNAH ikut;
// (3) file route settings mengizinkan key app_title (GET mengembalikan,
//     PUT menyimpannya); route publik memakai helper aman di atas;
// (4) halaman login, AppShell, dan dashboard memakai judul dari server,
//     bukan hardcode "TKA SIMULATOR" (fallback hanya bila gagal dimuat).
import { readFileSync } from "node:fs";
import {
  DEFAULT_APP_TITLE,
  normalizeAppTitle,
  publicSettingsFromRows,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/app-title.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };
const ROOT = "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy";
const read = (p: string) => readFileSync(`${ROOT}/${p}`, "utf8");

// --- (1) normalisasi judul ---
t("normalizeAppTitle merapikan spasi", normalizeAppTitle("  KKKS KECAMATAN REJOSO  ") === "KKKS KECAMATAN REJOSO");
t("normalizeAppTitle menolak judul kosong", normalizeAppTitle("   ") === null);
t("normalizeAppTitle menolak bukan string", normalizeAppTitle(123) === null);
t("normalizeAppTitle menolak >100 karakter", normalizeAppTitle("A".repeat(101)) === null);
t("normalizeAppTitle menerima tepat 100 karakter", normalizeAppTitle("A".repeat(100)) === "A".repeat(100));
t("judul bawaan tetap TKA SIMULATOR", DEFAULT_APP_TITLE === "TKA SIMULATOR");

// --- (2) endpoint publik hanya mengembalikan field aman ---
const pub = publicSettingsFromRows([
  { key: "app_title", value: "KKKS KECAMATAN REJOSO" },
  { key: "school_name", value: "SD Negeri Talang" },
  { key: "gemini_api_key", value: "RAHASIA-JANGAN-BOCOR" },
  { key: "gemini_model", value: "gemini-3.8-flash" },
  { key: "school_address", value: "Ile Mandiri" },
]);
t("public settings mengembalikan app_title baru", pub.app_title === "KKKS KECAMATAN REJOSO");
t("public settings mengembalikan school_name", pub.school_name === "SD Negeri Talang");
t("public settings TIDAK membocorkan kunci API", !("gemini_api_key" in pub) && JSON.stringify(pub).indexOf("RAHASIA") === -1);
t("public settings hanya punya 2 field", Object.keys(pub).sort().join(",") === "app_title,school_name");
const pubDefault = publicSettingsFromRows([]);
t("public settings tanpa baris -> judul bawaan", pubDefault.app_title === "TKA SIMULATOR" && pubDefault.school_name === "");
const pubBad = publicSettingsFromRows([{ key: "app_title", value: "   " }]);
t("public settings judul kosong -> judul bawaan", pubBad.app_title === "TKA SIMULATOR");

// --- (3) route settings mengizinkan app_title ---
const settingsRoute = read("src/app/api/settings/route.ts");
t("settings KEYS memuat app_title", /"app_title"/.test(settingsRoute) && /school_name.*app_title|app_title/.test(settingsRoute));
t("settings PUT memvalidasi judul kosong", /Judul aplikasi tidak boleh kosong/.test(settingsRoute));
const publicRoute = read("src/app/api/public-settings/route.ts");
t("route publik memakai publicSettingsFromRows", /publicSettingsFromRows/.test(publicRoute));
t("route publik hanya query app_title + school_name", /key IN \('app_title', 'school_name'\)/.test(publicRoute));

// --- (4) halaman memakai judul dari server ---
const login = read("src/app/login/page.tsx");
t("login mengambil /api/public-settings", /\/api\/public-settings/.test(login));
t("login h1 memakai state appTitle, bukan hardcode", /<h1>\{appTitle\}<\/h1>/.test(login));
const shell = read("src/components/AppShell.tsx");
t("AppShell mengambil /api/public-settings", /\/api\/public-settings/.test(shell));
t("AppShell h1 + sub memakai appTitle", /<h1>\{appTitle\}<\/h1>/.test(shell) && /<div className="sub">\{appTitle\}<\/div>/.test(shell));
t("AppShell refetch saat admin menyimpan profil", /app-title-changed/.test(shell));
const sekolah = read("src/app/(app)/sekolah/page.tsx");
t("Profil Sekolah punya field Judul Aplikasi", /Judul Aplikasi/.test(sekolah) && /app_title/.test(sekolah));
t("Profil Sekolah memberi tahu AppShell setelah simpan", /app-title-changed/.test(sekolah));
const dashboard = read("src/app/(app)/dashboard/page.tsx");
t("dashboard subtitle memakai schoolName lalu appTitle", /data\.schoolName \|\| data\.appTitle/.test(dashboard));
const dashboardApi = read("src/app/api/dashboard/route.ts");
t("dashboard API mengembalikan appTitle", /appTitle:/.test(dashboardApi));

console.log(`\n${pass} lolos, ${fail} gagal`);
if (fail > 0) process.exit(1);
