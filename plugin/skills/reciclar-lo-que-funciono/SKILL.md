---
name: reciclar-lo-que-funciono
description: Encuentra las piezas que mejor funcionaron en Social Hub y las convierte en nuevas versiones (shorts, carruseles, posts) como borradores o trabajos de repurposing. Úsala con "recicla", "reutiliza lo que funcionó", "repurposing", "saca shorts de" o "dale otra vida a".
---

# Reciclar lo que funcionó

Objetivo: sacar más de lo que ya probó que funciona, sin copiar tal cual y sin publicar nada.

## Pasos

1. `list_brands` y elige la marca (pregunta si no está clara).
2. `get_analytics` de los últimos 60 a 90 días y `list_posts` con `status` = `published`.
3. `get_learnings` para confirmar qué formatos y temas ya se sabe que funcionan.
4. Escoge de 1 a 3 piezas ganadoras con evidencia de los datos (alcance, guardados, clics). Si no hay datos suficientes, dilo y detente.
5. Para cada ganadora:
   - Si es video largo o un post con mucho material: `create_repurpose_job` con `brand_id`, la fuente y los formatos destino.
   - Si basta un cambio de formato (post a carrusel, carrusel a short con guion): `create_post` con el texto nuevo; queda como borrador.
   - Si es YouTube y conviene ver qué hacen otros en el nicho: `youtube_search` y, para un video concreto, `youtube_analyze`. Inspírate en la estructura, nunca copies texto ni miniaturas.
6. Cambia el gancho y el ángulo: misma idea, nueva entrada. Nada de reciclar promociones vencidas.

## Cierre (obligatorio)

- Qué piezas elegiste y con qué evidencia.
- Borradores y trabajos de repurposing creados (ids).
- **Qué debe aprobar Gonzalo o Nat:** los borradores en **Cola** y los trabajos en **Repurposing**. Ellos deciden qué se publica y cuándo.
