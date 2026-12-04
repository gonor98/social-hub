// Herramientas de perfil de marca y candados. Solo leen o PROPONEN: el
// perfil lo guarda Gonzalo en /marcas; un agente deja una propuesta que él
// aplica o descarta. check_guardrails no cambia nada.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

const PLATFORMS = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"] as const;

export function registerBrandProfileTools(server: McpServer, client: HubClient): void {
  server.tool(
    "get_brand_profile",
    "Lee el perfil de una marca: voz y tono, público, pilares de contenido, palabras prohibidas, datos obligatorios (p. ej. el único teléfono), hashtags base, emojis sí/no, horario, zona horaria, ventanas de publicación y frecuencia objetivo por red. Léelo SIEMPRE antes de redactar un borrador para esa marca.",
    { brand_id: z.string().describe("ID de la marca (ver list_brands).") },
    async ({ brand_id }) =>
      jsonResult(await client.request("GET", `/api/brands/${encodeURIComponent(brand_id)}/profile`))
  );

  server.tool(
    "update_brand_profile_draft",
    "PROPONE cambios al perfil de una marca (no lo cambia). La propuesta queda pendiente en /marcas hasta que Gonzalo la aplique o descarte. Manda solo los campos que quieres cambiar y explica por qué en note.",
    {
      brand_id: z.string().describe("ID de la marca."),
      changes: z
        .object({
          voice: z.string().max(2000).optional(),
          audience: z.string().max(2000).optional(),
          pillars: z.array(z.string().max(200)).max(50).optional(),
          banned_words: z.array(z.string().max(200)).max(50).optional(),
          required_data: z.array(z.string().max(200)).max(50).optional(),
          base_hashtags: z.array(z.string().max(60)).max(30).optional(),
          max_hashtags: z.number().int().min(0).max(30).nullable().optional(),
          emojis: z.boolean().optional(),
          business_hours: z.string().max(300).optional(),
          timezone: z.string().max(60).optional(),
          frequency: z.record(z.enum(PLATFORMS), z.number().int().min(0).max(21)).optional(),
          ai_disclosure_required: z.boolean().optional(),
          ai_disclosure_text: z.string().max(300).optional(),
        })
        .describe("Campos del perfil a cambiar."),
      note: z.string().max(2000).optional().describe("Por qué propones el cambio (evidencia)."),
    },
    async ({ brand_id, changes, note }) =>
      jsonResult(
        await client.request("POST", `/api/brands/${encodeURIComponent(brand_id)}/profile/proposals`, {
          changes,
          note,
        })
      )
  );

  server.tool(
    "check_guardrails",
    "Revisa un texto contra los candados de la marca antes de guardarlo: palabras prohibidas, datos obligatorios, teléfono distinto, largo por red, demasiados hashtags, links en Instagram/TikTok, aviso de IA y marcadores sin completar. Devuelve puntaje 0-10 y problemas; con un problema 'grave' Gonzalo no podrá aprobarlo. Pasa post_id para revisar un post ya guardado.",
    {
      brand_id: z.string().optional().describe("ID de la marca (obligatorio si no pasas post_id)."),
      text: z.string().max(70000).optional().describe("Texto a revisar."),
      account_ids: z.array(z.string()).optional().describe("Cuentas destino (definen las redes)."),
      target_platform: z.enum(PLATFORMS).optional().describe("Red destino si no hay cuentas."),
      ai_generated: z.boolean().optional().describe("true si el texto lo hizo una IA (por defecto true para agentes)."),
      post_id: z.string().optional().describe("Revisar un post guardado en vez de un texto."),
    },
    async ({ brand_id, text, account_ids, target_platform, ai_generated, post_id }) =>
      jsonResult(
        await client.request("POST", "/api/guardrails/check", {
          brand_id,
          text,
          account_ids,
          target_platform,
          ai_generated: ai_generated ?? true,
          post_id,
        })
      )
  );
}
