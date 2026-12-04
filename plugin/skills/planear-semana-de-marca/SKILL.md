---
name: planear-semana-de-marca
description: Planea la semana de contenido de UNA marca en Social Hub y deja los posts como borradores en la Cola. Úsala cuando Gonzalo o Nat pidan "plan de la semana", "calendario de la semana", "qué publicamos esta semana" o "llena la semana de <marca>".
---

# Planear la semana de una marca

Objetivo: dejar en la Cola de Social Hub los borradores de la semana de una marca, listos para que Gonzalo o Nat los revisen y aprueben. Tú no apruebas, no programas y no publicas nada.

## Antes de empezar

- Si no sabes de qué marca se trata, pregunta (una sola pregunta).
- Herramientas del MCP `social-hub`. Si no aparecen, di que falta conectar el MCP (ver `docs/CONEXION-MCP.md`) y detente.

## Pasos

1. `list_brands` y quédate con el `brand_id` de la marca.
2. `list_accounts` con ese `brand_id`. Usa solo cuentas con `status` = `connected`. Si una cuenta está vencida o con error, no la uses y anótala para el final.
3. `get_learnings` de la marca: repite lo que ya funcionó (formatos, temas, horarios) y evita lo que falló.
4. `get_analytics` de los últimos 30 días (`from`/`to` en `YYYY-MM-DD`) para ver qué plataforma y formato rinden más.
5. `list_posts` con `status` = `draft` y luego `scheduled`: no dupliques lo que ya está en la Cola.
6. Arma la semana: de 3 a 7 piezas según lo que la marca ya sostiene. Mezcla formatos (`post`, `carousel`, `short`, `video`); `story` de Instagram es manual en v1.
7. Por cada pieza, `create_post` con `brand_id`, `account_ids`, `kind`, `text` y, si aplica, `scheduled_at` como fecha SUGERIDA en ISO 8601. Esto solo crea un borrador (`approved=false`).
8. Si algo requiere un video o imagen que aún no existe, dilo en el texto del borrador como nota para Gonzalo; no inventes `media_ids`.

## Reglas

- Español natural de México, sin promesas de resultados, precios ni descuentos que no estén en los datos de la marca.
- Nada de likes, comentarios ni DMs automáticos. Nada de pagos ni pauta.
- No copies textos de otras cuentas; inspírate en la estructura, no en las palabras.

## Cierre (obligatorio)

Termina con una lista corta:

- Borradores creados (id, día sugerido, red, formato, primera línea del texto).
- Cuentas que no se usaron por estar vencidas o con error (Gonzalo o Nat las reconectan en **Cuentas**).
- **Qué debe aprobar Gonzalo o Nat:** revisar cada borrador en **Cola**, ajustar si hace falta, aprobar y programar. Nada sale sin su clic.
