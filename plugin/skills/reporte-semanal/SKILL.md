---
name: reporte-semanal
description: Arma el reporte semanal de redes de una o todas las marcas de Social Hub con datos reales de la app y propone 3 acciones como borradores. Úsala con "reporte semanal", "cómo nos fue esta semana", "resumen de la semana" o "números de la semana".
---

# Reporte semanal

Objetivo: un reporte corto, con números reales de Social Hub, y propuestas concretas que quedan como borradores.

## Pasos

1. `list_brands`.
2. Por marca, `get_analytics` de los últimos 7 días y de los 7 anteriores (`from`/`to` en `YYYY-MM-DD`) para comparar.
3. Por marca, `list_posts` con `status` = `published` para ver qué salió y `failed` para lo que no salió.
4. `get_learnings` para contrastar lo que pasó con lo que ya sabíamos.
5. Si una métrica no viene en los datos, escribe "sin dato". Nunca estimes ni inventes cifras.

## Formato del reporte

Por marca, en este orden:

1. Seguidores (inicio, fin, cambio).
2. Alcance e impresiones contra la semana anterior.
3. Las 3 piezas que mejor funcionaron y por qué (formato, tema, hora), con evidencia de los datos.
4. Lo que no salió o falló.
5. Tres acciones para la próxima semana.

## Propuestas como borradores

Para cada acción que sea contenido, crea el borrador con `create_post` (queda con `approved=false`). Si es un video largo que conviene recortar, usa `create_repurpose_job`. Nada de pauta pagada.

## Cierre (obligatorio)

- Resumen de 5 líneas máximo para leer en el teléfono.
- Lista de borradores creados (id y primera línea).
- **Qué debe aprobar Gonzalo o Nat:** los borradores nuevos en **Cola** y, si hubo repurposing, el trabajo en **Repurposing**. Nada se publica sin su clic.
