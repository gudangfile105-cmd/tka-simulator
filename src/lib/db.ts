import { Pool, type PoolClient } from "pg";

// Satu pool Postgres untuk seluruh aplikasi (serverless-friendly).
// Semua akses data memakai DATABASE_URL — tidak ada penyimpanan file lokal.
let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL is not set");
    }
    pool = new Pool({
      connectionString: url,
      ssl:
        process.env.PGSSL === "false"
          ? false
          : { rejectUnauthorized: false },
      // Skala 100+ siswa serentak: satu instance serverless hanya
      // membuka koneksi sebanyak yang benar-benar dipakai, dan batas
      // Supavisor mode transaksi (port 6543) di paket gratis adalah
      // 200 klien. Total koneksi yang terbuka kira-kira sama dengan
      // jumlah permintaan yang sedang berjalan (tiap permintaan
      // memegang maksimal 1 koneksi dalam satu waktu, kecuali batch
      // dashboard yang memakai 6) — 150 siswa serentak berarti
      // ~150-170 koneksi, masih di bawah 200. max 10 per instance
      // memberi ruang antrean yang cukup saat satu instance menerima
      // banyak permintaan bersamaan; max yang lebih kecil membuat
      // antrean menumpuk (terbukti di uji beban: max 5 membuat login
      // 150 siswa mengantre ~1 detik).
      // PENTING: DATABASE_URL wajib memakai string Supavisor mode
      // TRANSAKSI (port 6543), bukan mode sesi (port 5432) yang
      // dibatasi hanya 15 klien di paket gratis — 16 siswa serentak
      // saja sudah ditolak di mode sesi.
      max: 10,
      // Lepas koneksi menganggur dengan cepat supaya slot pooler
      // kembali tersedia untuk instance lain.
      idleTimeoutMillis: 10_000,
      // Jangan menunggu koneksi selamanya bila pool penuh — gagal
      // cepat (10 detik) daripada menggantung sampai Vercel mematikan
      // fungsi di 60 detik.
      connectionTimeoutMillis: 10_000,
    });
  }
  return pool;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<{ rows: T[]; rowCount: number | null }> {
  const client = await getPool().connect();
  try {
    const res = await client.query(text, params as never[]);
    return { rows: res.rows as T[], rowCount: res.rowCount };
  } finally {
    client.release();
  }
}

/** Jalankan beberapa query dalam satu transaksi (COMMIT/ROLLBACK otomatis). */
export async function withTx<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
