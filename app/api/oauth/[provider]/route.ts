// GET /api/oauth/[provider]
// Inicia el flujo OAuth: genera un state aleatorio, lo guarda junto con la
// marca (y el code_verifier PKCE de X) en una cookie segura httpOnly, y
// redirige a la URL de autorización del proveedor.
// Query: ?brand_id=<id> (obligatorio, la cuenta queda ligada a esa marca).
// Solo Gonzalo, con su sesión: conectar una cuenta es un login humano.

import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { getSql } from "@/lib/db";
import {
  getProvider,
  isSupportedProvider,
  redirectUriFor,
} from "@/lib/connectors/index";

export async function GET(
  request: NextRequest,
  { params }: { params: { provider: string } }
) {
  const denied = await requireOwner(request);
  if (denied) return denied;
  const provider = params.provider;
  if (!isSupportedProvider(provider)) {
    return NextResponse.json(
      { error: `Proveedor no soportado: ${provider}` },
      { status: 400 }
    );
  }
  const brandId = request.nextUrl.searchParams.get("brand_id");
  if (!brandId) {
    return NextResponse.json(
      { error: "Falta brand_id en la query (?brand_id=...)." },
      { status: 400 }
    );
  }
  const sql = getSql();
  if (sql) {
    const brand = (await sql`SELECT id FROM brands WHERE id = ${brandId}`) as { id: string }[];
    if (!brand[0]) {
      return NextResponse.json({ error: "La marca no existe." }, { status: 404 });
    }
  }

  let authorize: { url: string; codeVerifier?: string };
  try {
    authorize = getProvider(provider).authorizeUrl(
      randomUUID(),
      redirectUriFor(provider)
    );
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? e.message
            : "No se pudo generar la URL de autorización.",
      },
      { status: 500 }
    );
  }

  const state = new URL(authorize.url).searchParams.get("state") ?? randomUUID();
  const response = NextResponse.redirect(authorize.url);
  response.cookies.set(
    "social_hub_oauth",
    JSON.stringify({
      state,
      brandId,
      provider,
      codeVerifier: authorize.codeVerifier ?? null,
    }),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600, // 10 minutos para completar el flujo.
    }
  );
  return response;
}
