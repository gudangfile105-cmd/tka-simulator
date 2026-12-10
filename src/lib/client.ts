"use client";

/**
 * Helper fetch JSON untuk komponen client.
 *
 * Pelajaran dari bug upload PDF (2026-12-10): jangan pernah memanggil
 * `res.json()` mentah. Bila server mengembalikan HTML (404 route belum
 * ada di deployment live, halaman error Vercel, redirect login), JSON.parse
 * melempar "Unexpected token '<', "<!DOCTYPE ..." yang tidak memberi tahu
 * apa-apa. Semua pemakaian di sini membaca teks dulu, lalu menerjemahkan
 * respons non-JSON menjadi pesan Indonesia yang bisa ditindaklanjuti.
 */

/** Pesan manusia untuk respons yang BUKAN JSON / gagal HTTP. */
export function humanFetchError(
  res: { status: number },
  text: string
): string {
  const isHtml = /<!doctype html|<html/i.test(text);
  if (res.status === 401) {
    return "Sesi habis, silakan login ulang.";
  }
  if (res.status === 403) {
    return "Anda tidak punya akses untuk tindakan ini. Login lagi dengan akun guru/admin.";
  }
  if (res.status === 404) {
    return "Alamat tidak ditemukan di aplikasi live — kemungkinan zip terbaru belum di-upload ke GitHub atau Vercel belum Ready. Upload zip terbaru dan tunggu status Ready, lalu coba lagi.";
  }
  if (res.status === 413) {
    return "File terlalu besar untuk server. Maksimal 10 MB.";
  }
  if (res.status >= 500) {
    return `Server sedang bermasalah (status ${res.status}). Coba lagi sebentar lagi.`;
  }
  if (isHtml) {
    return `Server mengembalikan halaman error (status ${res.status}), bukan data. Coba lagi sebentar lagi; bila tetap, periksa status deployment di Vercel.`;
  }
  return `Permintaan gagal (status ${res.status}).`;
}

/**
 * Baca respons fetch sebagai JSON bila memang JSON; bila bukan JSON,
 * kembalikan { data: null, isJson: false } beserta pesan manusianya.
 * Tidak pernah melempar "Unexpected token '<'...".
 */
export async function readJsonSafe<T = unknown>(
  res: Response
): Promise<{ data: T | null; isJson: boolean; errorMessage: string | null }> {
  const text = await res.text();
  const contentType = res.headers.get("content-type") ?? "";
  const looksJson =
    contentType.includes("application/json") || text.trimStart().startsWith("{") || text.trimStart().startsWith("[");
  if (!looksJson) {
    return { data: null, isJson: false, errorMessage: humanFetchError(res, text) };
  }
  try {
    return { data: JSON.parse(text) as T, isJson: true, errorMessage: null };
  } catch {
    return { data: null, isJson: false, errorMessage: humanFetchError(res, text) };
  }
}

export async function api<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const { data, isJson, errorMessage } = await readJsonSafe<T>(res);
  if (!res.ok) {
    if (isJson && data && typeof data === "object" && "error" in data) {
      throw new Error(String((data as { error?: unknown }).error));
    }
    throw new Error(errorMessage ?? `Permintaan gagal (${res.status})`);
  }
  if (!isJson) {
    throw new Error(errorMessage ?? "Server mengembalikan data yang tidak dikenali.");
  }
  return data as T;
}

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  // Selalu zona WIB supaya tampil sama di semua perangkat/jaringan,
  // apa pun zona waktu perangkat yang membuka.
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatScore(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return `${Math.round(Number(v))}`;
}
