// Envío de respuestas de inbox. Regla de oro: solo se intenta enviar a la
// plataforma con aprobación explícita (la ruta lo verifica antes de llamar
// aquí). En v1 el envío real solo existe para comentarios de Instagram y
// Facebook cuando el hilo guarda el id externo del comentario; en cualquier
// otro caso la respuesta se guarda en la base de datos y se devuelve como
// MANUAL con el texto listo para copiar — nunca se finge un envío que no
// ocurrió. Plataformas sin API de respuesta en v1: TikTok, YouTube, X,
// LinkedIn (sus APIs no permiten responder comentarios/DMs desde una app
// de terceros sin permisos adicionales).

import { decryptToken } from "./crypto";
import { getSql } from "./db";
import type { Platform } from "./types";
import { metaGraphBase } from "./meta-graph";

export interface ReplyResult {
  sent: boolean;
  manual: boolean;
  note: string;
}

const GRAPH_BASE = metaGraphBase(); // v27.0, ver lib/meta-graph.ts

export async function sendInboxReply(opts: {
  threadId: string;
  accountId: string;
  platform: Platform;
  text: string;
}): Promise<ReplyResult> {
  const sql = getSql();
  if (!sql) {
    return {
      sent: false,
      manual: true,
      note: "Sin base de datos configurada: la respuesta no se guardó.",
    };
  }

  const threads = (await sql`
    SELECT external_thread_id FROM inbox_threads WHERE id = ${opts.threadId}
  `) as { external_thread_id: string | null }[];
  const externalId = threads[0]?.external_thread_id ?? null;

  const accounts = (await sql`
    SELECT encrypted_access_token FROM social_accounts WHERE id = ${opts.accountId}
  `) as { encrypted_access_token: string | null }[];
  const encrypted = accounts[0]?.encrypted_access_token ?? null;

  if (!externalId || !encrypted) {
    return {
      sent: false,
      manual: true,
      note:
        "Sin id externo del hilo o sin token: envía la respuesta manualmente desde la app de la plataforma. El texto ya quedó guardado.",
    };
  }

  if (opts.platform !== "instagram" && opts.platform !== "facebook") {
    return {
      sent: false,
      manual: true,
      note: `La API de ${opts.platform} no permite responder desde esta herramienta en v1: envía la respuesta manualmente. El texto ya quedó guardado.`,
    };
  }

  try {
    const token = decryptToken(encrypted);
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(externalId)}/replies`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: opts.text, access_token: token }),
      }
    );
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok) {
      return {
        sent: false,
        manual: true,
        note: `La plataforma rechazó la respuesta (${data.error?.message ?? res.status}). Envíala manualmente.`,
      };
    }
    return {
      sent: true,
      manual: false,
      note: `Respuesta publicada en la plataforma (id ${data.id ?? "desconocido"}).`,
    };
  } catch (e) {
    return {
      sent: false,
      manual: true,
      note: `No se pudo contactar a la plataforma (${e instanceof Error ? e.message : "error de red"}). Envíala manualmente.`,
    };
  }
}
