// Puerta de aprobación: NADA se publica, envía, comenta ni paga sin el "sí"
// explícito de Gonzalo. Todo lo que crean los agentes o la UI nace como
// borrador (approved=false) y solo pasa a programado/publicado con
// approved=true en la petición, registrado con fecha.

/** Comprueba que el cuerpo de la petición trae aprobación explícita. */
export function assertApproved(body: unknown): { ok: true } | { ok: false; error: string } {
  if (
    body &&
    typeof body === "object" &&
    (body as Record<string, unknown>).approved === true
  ) {
    return { ok: true };
  }
  return {
    ok: false,
    error:
      "Falta aprobación explícita de Gonzalo. Todo envío real requiere approved=true en la petición (nada se publica solo).",
  };
}

export function approvalErrorResponse() {
  return Response.json(
    {
      error:
        "Falta aprobación explícita de Gonzalo. Todo envío real requiere approved=true en la petición (nada se publica solo).",
    },
    { status: 403 }
  );
}
