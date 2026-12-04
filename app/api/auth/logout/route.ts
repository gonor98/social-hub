// POST /api/auth/logout — borra la cookie de sesión.

import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return res;
}
