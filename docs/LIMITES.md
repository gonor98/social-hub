# Límites de Social Hub (v1)

Límites honestos de lo que Social Hub puede y no puede hacer en su primera
versión. Si algo de aquí cambia (una aprobación llega, una cuota sube), se
actualiza este documento.

> **Actualización del 4-dic-2026** (fuentes en `docs/INVESTIGACION-2026-12.md`).
> Estos puntos mandan sobre lo que diga abajo:
> - **Meta sin App Review para cuentas propias.** Con *Standard Access* se
>   publica en Instagram, Facebook Pages y Threads de las cuentas de Gonzalo y
>   Nat (con rol en la app) sin revisión de Meta. Advanced Access sí la pide.
> - **Graph API v27.** El código ya usa v27.0 (`lib/meta-graph.ts`); v21.0 se
>   elimina el 21-ene-2027. Métricas nuevas: en páginas `page_media_view` y
>   `page_total_media_view_unique`; en Instagram `views` (antes impresiones),
>   `reach` y `profile_links_taps`.
> - **Instagram:** hasta 100 publicaciones por API en 24 h (leer
>   `content_publishing_limit`); las Stories sí se pueden publicar por API.
> - **YouTube:** desde el 1-jun-2026 subir y buscar tienen cupo propio (100
>   al día cada uno); el resto comparte 10,000 unidades. Sin auditoría, los
>   videos suben privados.
> - **TikTok:** sin auditoría solo publica en privado y no aprueba apps de uso
>   interno; se usa "subir a borradores" o el paquete listo y publicación a mano.
> - **X:** ya no hay plan gratis (US$0.015 por post, US$0.20 con enlace). Queda
>   apagado.
> - **LinkedIn:** el producto para páginas se llama Community Management API;
>   el conector actual usa la API v2 antigua y hay que revisarlo antes de conectar.

## Límites de las plataformas

### Meta (Instagram + Facebook): revisión de app para publicar

- Publicar en cuentas que no sean la del desarrollador exige que Meta
  **revise y apruebe la app** para los permisos de publicación
  (`instagram_content_publish`, `pages_manage_posts`). La revisión tarda
  de días a semanas y puede pedir verificación de la empresa.
- Mientras la app no esté aprobada, solo la cuenta que creó la app puede
  conectar y publicar. Las demás marcas quedan en borrador.
- Fuente: documentación de revisión de apps de Meta for Developers
  (developers.facebook.com/docs/app-review).

### TikTok: aprobación de Content Posting API

- Subir videos como borrador funciona en desarrollo, pero **publicar
  directo exige la Content Posting API**, que TikTok aprueba por
  solicitud. Es la aprobación más lenta del proyecto: puede tardar
  semanas.
- Mientras no esté aprobada, los posts de TikTok quedan como borradores
  para subirlos manualmente desde la app de TikTok.
- Fuente: TikTok for Developers, documentación de Content Posting API
  (developers.tiktok.com/doc/content-posting-api-get-started).

### YouTube Data API: cuota de 10,000 unidades al día

- Cada proyecto de Google Cloud tiene **10,000 unidades de cuota al día**
  para la YouTube Data API v3. Los costos aproximados:
  - Búsqueda (`search.list`): **100 unidades** por llamada.
  - Leer un video (`videos.list`): **1 unidad** por llamada.
  - Leer comentarios: **1 unidad** por llamada.
- Con 10,000 unidades caben ~100 búsquedas al día si no se hace nada más.
  El laboratorio de YouTube debe espaciar sus búsquedas y guardar los
  resultados (tabla `youtube_analyses`) en lugar de repetirlas.
- Si se agota la cuota, la API responde 403 hasta el día siguiente
  (medianoche, hora del Pacífico). Se puede pedir aumento de cuota a
  Google, con revisión.
- Fuente: documentación de cuota de YouTube Data API v3
  (developers.google.com/youtube/v3/getting-started#quota).

### X: la API ya no es gratis (apagado por defecto)

- Desde el 6-feb-2026 la API de X es de **pago por uso**: ~US$0.015 por
  post, US$0.20 si el post lleva un link, y leer el perfil también cobra. El
  tier gratuito ya no existe para cuentas nuevas
  (docs.x.com/x-api/getting-started/pricing). La v1 decía "1.500 posts/mes
  gratis"; eso ya no es cierto.
- Como la regla es $0, el conector de X está **apagado** hasta que Gonzalo
  ponga `X_PAID_API_OK=true`. Mientras, X se publica a mano desde la app.
- El radar del 29-nov-2026 ya lista "API de X" como choque con las reglas.

### LinkedIn: revisión para publicar como organización

- Publicar como **miembro** (`w_member_social`) funciona con la cuenta
  personal de Gonzalo sin revisión especial.
- Publicar como **organización** exige la Marketing Developer Platform,
  que LinkedIn aprueba tras revisar el caso de uso (días a semanas).
- Fuente: LinkedIn Developers, documentación de Marketing Developer
  Platform (learn.microsoft.com/linkedin/marketing).

### Instagram: historias manuales en v1

- La API de Instagram **no permite publicar historias con contenido
  automático** de la misma forma que posts y reels. En v1, las historias
  se crean en Social Hub como posts de tipo `story` para seguimiento
  manual: el equipo las sube desde la app de Instagram. No se publican
  solas y el MCP lo advierte en la descripción de `create_post`.

## Límites del propio sistema

### Datadog es monitoreo de infra, no métricas sociales

- Datadog (opcional, `DATADOG_API_KEY`) mide salud del propio sistema:
  errores, latencia, disponibilidad. **No** mide seguidores, alcance ni
  impresiones. Esas métricas vienen de las APIs oficiales de cada
  plataforma y de Google Ads/GA4, y se guardan en `metric_snapshots`.
- Ninguna herramienta MCP consulta Datadog.

### Publicar exige cuentas conectadas por Gonzalo

- Social Hub no publica en una plataforma donde Gonzalo no haya
  conectado la cuenta por OAuth. No hay credenciales compartidas ni
  cuentas prestadas: cada cuenta se conecta desde la UI con su login.
- Si el token expira (`status: expired` en `list_accounts`), hay que
  reconectar la cuenta en la web. El MCP avisa, no reconecta solo.

### Nada crea cuentas ni pasa verificaciones por Gonzalo

- El sistema **no crea cuentas** en Instagram, TikTok, X, LinkedIn ni
  ninguna red; **no pasa verificaciones** (teléfono, identidad, CAPTCHA)
  por él; **no crea las apps OAuth** en su nombre: Gonzalo las crea con
  sus cuentas (ver `docs/OAUTH-APPS.md`).
- Tampoco paga nada: no hay pagos, suscripciones ni anuncios lanzados
  sin su aprobación explícita. Google Ads solo se lee (gasto y métricas);
  crear campañas no está en v1.

### Sin reintentos automáticos de publicación

- Si la API de una plataforma falla al publicar, el post queda en estado
  `failed` con el error guardado. No hay reintento automático: Gonzalo
  (o el agente con su aprobación) lo reintenta. Un worker con reintentos
  es trabajo futuro.

### Sin subida de medios desde el MCP

- `create_post` recibe `media_ids` de medios ya subidos desde la UI.
  Subir imágenes o video por MCP no está en v1.

### Un solo usuario

- Social Hub es personal: un usuario (Gonzalo), un `MCP_TOKEN`, sin roles
  ni permisos por persona. No está pensado para que un equipo entero
  publique desde él.

## Límites del plan gratuito ($0)

| Servicio | Plan | Límite relevante |
|---|---|---|
| Vercel | Hobby | Uso personal; si el tráfico crece, pide upgrade |
| Neon Postgres | Gratuito | Almacenamiento y horas de cómputo limitadas; suficiente para 4 marcas |
| YouTube Data API | Cuota estándar | 10,000 u/día (ver arriba) |
| X | Free | Pocos posts/lecturas al mes |
| Datadog | Opcional | Solo si se contrata; no es necesario para v1 |

Si algún límite se alcanza, la app devuelve el error de la plataforma y
queda registrado en el post o en los logs: nunca se inventan métricas ni
publicaciones.
