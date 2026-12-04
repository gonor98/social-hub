---
name: revisar-cola-y-candados
description: Revisa la Cola de Social Hub de una o todas las marcas y señala qué está trabado, qué falta aprobar y qué cuentas bloquean la publicación. Úsala con "revisa la cola", "qué falta aprobar", "por qué no salió", "candados" o "pendientes de publicar".
---

# Revisar la cola y los candados

Objetivo: un diagnóstico claro de la Cola, sin tocar aprobaciones. Puedes corregir textos de borradores, pero nunca aprobar, programar ni publicar.

## Pasos

1. `list_brands`. Si Gonzalo o Nat no dijeron marca, revisa todas.
2. Por marca, `list_accounts` y anota cada cuenta con `status` distinto de `connected` o con `token_expires_at` en los próximos 7 días. Esos son los candados de cuenta.
3. Por marca, `list_posts` con cada estado: `draft`, `scheduled`, `publishing`, `failed`.
4. Clasifica:
   - **Esperando aprobación:** borradores (`draft`) con fecha sugerida en los próximos 7 días.
   - **Borradores sin fecha** o con fecha ya pasada.
   - **Programados sobre una cuenta con candado:** van a fallar si no se reconecta la cuenta.
   - **Fallidos:** muestra el campo `error` tal cual, sin inventar la causa.
   - **Atorados en publishing** por más de una hora.
5. Si un borrador tiene un error de texto claro (typo, enlace roto, hashtag repetido), puedes corregirlo con `update_post`. Avisa que si estaba aprobado, la app lo regresa a borrador y hay que volver a aprobarlo.

## Reglas

- No cambies `scheduled_at` de posts ya programados salvo que te lo pidan.
- No intentes reconectar cuentas: el MCP no puede y no debe.

## Cierre (obligatorio)

Una tabla corta por marca (estado, cuántos, ids) y luego:

- **Qué debe aprobar Gonzalo o Nat:** los borradores de la lista "Esperando aprobación" en **Cola**.
- **Qué deben reconectar:** las cuentas con candado, en **Cuentas** (botón Reconectar).
- **Qué deben revisar:** los fallidos, con su error.
