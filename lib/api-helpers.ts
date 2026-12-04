// Utilidades chicas para las rutas de multimarca e IA.

/** Lee el cuerpo JSON; si no es un objeto, devuelve la respuesta 400 lista. */
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | Response> {
  try {
    const body: unknown = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // cae al 400
  }
  return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
}

export function badRequest(error: string, status = 400): Response {
  return Response.json({ error }, { status });
}

/** JSONB que algunos controladores devuelven como texto. */
export function jsonObject(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v === "string") {
    try {
      const parsed: unknown = JSON.parse(v);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // vacío
    }
  }
  return {};
}
