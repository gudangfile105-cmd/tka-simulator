import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  let user;
  try {
    user = await getSessionUser();
  } catch {
    // Database tidak dapat dihubungi — kembalikan JSON 503, bukan HTML 500.
    return NextResponse.json(
      { error: "Database tidak dapat dihubungi. Coba lagi sebentar lagi." },
      { status: 503 }
    );
  }
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ user });
}
