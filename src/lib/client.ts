"use client";

/** Helper fetch JSON untuk komponen client. */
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
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg =
      (data as { error?: string } | null)?.error ??
      `Permintaan gagal (${res.status})`;
    throw new Error(msg);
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
