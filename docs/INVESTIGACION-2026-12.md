# Investigación Social Hub: diciembre 2026

**Fecha:** 4-dic-2026 · **Para:** Gonzalo Acuña y Nat · **Archivo:** `docs/INVESTIGACION-2026-12.md`
**Alcance:** cómo hacer que Social Hub sea mejor que Metricool y más automático con IA, con tres reglas: todo $0, solo APIs oficiales, y una persona da el clic final.

**Cómo leer este informe**
- Cada dato trae su fuente y su fecha. La fecha es la de publicación o actualización de la fuente; cuando la página no tiene fecha, dice "consultado 4-dic-2026".
- **No confirmado** quiere decir que no lo pude verificar en una fuente oficial.
- **†** marca conocimiento general que no volví a verificar hoy. Hay que confirmarlo antes de construir sobre él.

---

## Resumen ejecutivo

1. **Dónde está la oportunidad frente a Metricool.** Metricool cobra por marca y solo da aprobación de posts, roles y API desde el plan Advanced: US$53/mes en pago anual, que es el plan de 15 marcas. Su IA viene racionada: entre 20 y 35 créditos por marca al mes. Las quejas más repetidas no piden funciones nuevas. Hablan de confiabilidad (desconexiones y posts que aparecen como "publicados" pero no salieron), de reportes sin interpretación y de cobros inesperados. Todo eso se puede resolver con $0.
2. **Instagram, Facebook Pages y Threads se conectan sin App Review.** Basta el Standard Access de Meta porque Social Hub solo maneja cuentas propias, con Gonzalo y Nat como roles de la app. Costo $0.
3. **TikTok y X no son viables por API; YouTube sí.**
   - TikTok rechaza apps "de uso privado o personal" y, sin auditoría, solo publica en privado. Lo realista es un "paquete listo" y publicación manual.
   - X ya no tiene plan gratis: cobra US$0.015 por post y US$0.20 si lleva link. Se queda apagado.
   - YouTube sí funciona. Las subidas quedan privadas hasta pasar la auditoría, lo cual encaja con la regla del clic humano.
4. **Urgente:** el repo usa Graph API v21.0, que Meta elimina el **21-ene-2027**. Hay que migrar a v27, publicada el 4-nov-2026.
5. **Login:** botón "Continuar con Google" (gratis y sin verificación con scopes básicos), passkeys como segundo método y enlace mágico de respaldo. Apple cuesta US$99/año, así que no.
6. **MCP:** Claude.ai ya acepta conectores con header estático (Bearer) en todos los planes, así que hoy no hace falta OAuth. OAuth 2.1 solo sería necesario para ChatGPT, y ahí las herramientas de escritura piden un plan de pago.
7. **Meta Muse:** es el agente personal de Meta y llegó a México en noviembre de 2026. La app no tiene MCP configurable por el usuario; Muse Code (la herramienta de línea de comandos) sí lo tiene. **Riesgo:** Muse conecta IG, FB y Threads automáticamente por el Centro de cuentas, así que hay que revisar sus aprobaciones.
8. **Vercel Hobby es solo para uso "personal, no comercial".** Una herramienta interna de negocio queda en zona gris y no encontré respuesta oficial. Además, su cron corre una sola vez al día. La alternativa $0 más sólida es una VM de Oracle Always Free.

---

## 1. Metricool hoy y la competencia

### 1.1 Metricool: planes y precios

Fuente: [metricool.com/pricing](https://metricool.com/pricing/) (consultado 4-dic-2026). Precios en USD, sin IVA. El pago anual ahorra hasta 24%.

| Plan | Precio anual / mensual (US$/mes) | Marcas | Qué incluye |
|---|---|---|---|
| Free | 0 | 1 | 20 posts al mes, 5 competidores, 30 días de analítica |
| Starter | 20 / 25 (5 marcas) · 36 / 45 (10 marcas) | 5–10 | Programación "ilimitada" con límite de uso justo, 100 competidores, historial ilimitado, LinkedIn, reportes PDF/PPT, Canva y Drive |
| Advanced | 53 / 67 (15) · 85 / 107 (25) · 159 / 210 (50) | 15–50 | Equipo y roles, **aprobación de posts**, API (Zapier/Make), Looker Studio |
| Custom | A cotizar | — | Marca blanca |

**Complementos de pago**
- **X/Twitter:** US$12/mes según la página de precios. Otras fuentes dicen US$10/mes o US$120/año desde el 13-jul-2026 ([postmonk.co](https://postmonk.co/blog/metricool-review), 4-ago-2026; [enrichlabs.ai](https://www.enrichlabs.ai/blog/metricool-pricing)). **No confirmado** cuál aplica hoy.
- **Advanced Analytics:** desde US$12.
- **Flows:** US$12 por 2,500 ejecuciones, y US$0.01 por cada ejecución extra.
- **Hashtag Tracker:** US$25 por día.

Los tres últimos vienen de metricool.com/pricing (consultado 4-dic-2026).

### 1.2 La IA de Metricool

- **Créditos de IA por marca al mes:** Free 5, Starter 20, Advanced 35, Custom 20 o más ([metricool.com/ai-social-media](https://metricool.com/ai-social-media/), 24-ago-2026).
- **MetriLAB AI** (junio de 2025): análisis con MCP y Claude ([nota de prensa](https://metricool.com/press-release-metricool-launches-metrilab-ai/)).
- **MCP oficial** en `https://ai.metricool.com/mcp`, disponible en todos los planes, incluido el gratis, aunque "pueden aplicar límites".
- **Metricool Studio:** asistente integrado "powered by Claude" ([metricool.com](https://metricool.com/metricool-studio-vs-metricools-mcp-when-to-use-each/), 8-may-2026).
- **Lo que vi directamente (4-dic-2026).** El conector MCP de Metricool disponible en esta sesión expone, entre otras, estas herramientas:
  - `createScheduledPost`
  - `createScheduledPostForReview`
  - `sendScheduledPostForReview`
  - `getBestTimeToPostByNetwork`

  Es decir, un agente puede **programar posts directamente** con el MCP de Metricool. Ahí debe diferenciarse Social Hub: su MCP **nunca** publica, solo crea borradores.

### 1.3 Quejas de los usuarios

| Fuente | Calificación | Quejas que se repiten |
|---|---|---|
| [Trustpilot](https://www.trustpilot.com/review/metricool.com) (página al 25-nov-2026) | 4.1, 712 reseñas | <ul><li>Caro para una sola marca (16-nov-2026).</li><li>Meta restringió una cuenta nueva justo después de conectarla (11-nov-2026).</li><li>El chatbot de IA "Bruno" es lento y genérico (28-oct-2026).</li><li>Desconexiones que hicieron perder semanas de posts en cola (9-jun-2026).</li></ul> |
| [distribution.ai](https://www.distribution.ai/blog/metricool-reviews) (20-oct-2026) | — | Posts marcados como "publicados" que nunca salieron (caso del 11-oct-2026) |
| [G2](https://www.g2.com/products/metricool/reviews?qs=pros-and-cons) (28-oct-2026) | 4.4/5, 112 reseñas | <ul><li>Publicación en LinkedIn limitada.</li><li>Publicación directa limitada (sin música en IG).</li><li>Cargos de renovación inesperados.</li><li>Desconexiones frecuentes.</li><li>Reportes rígidos, **sin resumen interpretativo**.</li><li>Interfaz anticuada.</li><li>No deja elegir la miniatura en TikTok.</li></ul> |
| [Capterra](https://capterra.com/p/203702/Metricool/) (actualizada 20-nov-2026) | 4.4, 100 reseñas | <ul><li>Las notificaciones de posts manuales solo le llegan al dueño (may-2025).</li><li>Cobro después de cancelar (nov-2024).</li><li>Límites del plan gratis.</li></ul> |
| Reddit, vía agregadores | — | <ul><li>Bugs y falta de correo de confirmación al cancelar (ene-2026), según [opiniondeck.com](https://opiniondeck.com/reddit/metricool-complaints/).</li><li>Publicación doble y fallas entre febrero y junio de 2026, según [checkthat.ai](https://checkthat.ai/brands/metricool/reviews).</li></ul>No leí Reddit directamente; son fuentes secundarias. |

**Lectura:** las quejas no piden "más funciones". Piden **confiabilidad** (conexiones estables y publicación verificada), **precio por marca razonable** e **IA y reportes menos genéricos**.

### 1.4 La competencia en breve

| Herramienta | Precio de entrada (USD) | Qué destaca | Fuente y fecha |
|---|---|---|---|
| Buffer | <ul><li>Free: 3 canales, 10 posts programados por canal.</li><li>Essentials: US$5 por canal al mes (anual).</li><li>Team: US$10 por canal al mes (anual).</li></ul> | <ul><li>El plan gratis incluye asistente de IA, API (1,000 solicitudes por canal al mes) y bandeja.</li><li>Team trae usuarios ilimitados y aprobaciones.</li><li>Soporta Bluesky, Threads, Mastodon y Google Business Profile.</li></ul> | [buffer.com/pricing](https://buffer.com/pricing), consultado 4-dic-2026 |
| Hootsuite | <ul><li>Essentials: US$69/mes (5 cuentas, 1 usuario).</li><li>Standard: US$99 por usuario.</li><li>Professional: US$199.</li><li>Advanced: US$399.</li></ul>Cobro anual. | IA "Wisdom" con 100 créditos al mes; conectores MCP en todos los planes | [hootsuite.com/plans](https://www.hootsuite.com/plans), consultado 4-dic-2026 |
| Later | <ul><li>Starter: US$18.75 anual (US$25 mensual).</li><li>Growth: US$37.50 (US$50).</li><li>Scale: US$82.50 (US$110).</li></ul> | <ul><li>Grupos de perfiles ("Social Sets"): 1, 2 y 6.</li><li>Starter: 30 posts por perfil al mes y 5 créditos de IA.</li><li>Publicación por notificación en IG y TikTok.</li></ul> | [later.com/pricing](https://later.com/pricing/); [socialpilot.co](https://www.socialpilot.co/insights/later-pricing) (oct–nov 2026) |
| Sprout Social | <ul><li>Essentials: US$79 por asiento.</li><li>Standard: US$199.</li><li>Professional: US$299.</li><li>Advanced: US$399.</li></ul> | Agente Trellis con 100 créditos por asiento; Trellis Plus a US$28 por asiento (anual) | [sproutsocial.com/pricing](https://sproutsocial.com/pricing/), consultado 4-dic-2026 |
| Agorapulse | <ul><li>Standard: US$79 anual / US$99 mensual por usuario.</li><li>Professional: US$119 / US$149.</li><li>Advanced: US$149 / US$199.</li></ul> | 10 perfiles; perfil extra a US$10 / US$15 | [agorapulse.com/pricing](https://www.agorapulse.com/pricing/), consultado 4-dic-2026 |
| Publer | <ul><li>Free: 3 cuentas (sin X), 10 posts programados por cuenta, 25 borradores.</li><li>Professional: ~US$5 por cuenta.</li><li>Business: ~US$10 por cuenta.</li></ul> | Planes pagados por cuenta | [publer.com/plans](https://publer.com/plans); los precios pagados vienen de terceros ([postiz.com/compare](https://postiz.com/compare/publer/vista-social), TrustRadius) y **no están confirmados** |
| Vista Social | <ul><li>Professional, Advanced y Scale.</li><li>Precio en conflicto: US$79 / 149 / 349 ([G2](https://www.g2.com/products/vista-social/pricing); [casrai](https://www.casrai.org/software/vista-social-review), 18-ago-2026) o US$99 / 199 / 449 ([softwares.com](https://www.softwares.com/software/vista-social/pricing), 11-oct-2026; [postiv.ai](https://postiv.ai/blog/vista-social-pricing), 19-oct-2026).</li><li>**Precio no confirmado.**</li></ul> | <ul><li>15, 30 y 70 perfiles.</li><li>2,000, 4,000 y 8,000 créditos de IA.</li><li>X cuesta US$29 al mes por perfil.</li></ul> | [vistasocial.com/pricing](https://vistasocial.com/pricing/) |
| SocialBee | <ul><li>Bootstrap: ~US$24 anual (US$29 mensual), 5 perfiles.</li><li>Accelerate: ~US$41 anual, 10 perfiles.</li><li>Pro: ~US$83 anual, 25 perfiles.</li></ul> | <ul><li>"Generación de contenido con IA ilimitada".</li><li>Accelerate incluye aprobaciones.</li><li>El reciclaje de contenido es su función central.</li></ul> | [socialbee.com/pricing](https://socialbee.com/pricing/), consultado 4-dic-2026 |

### 1.5 Proyectos de código abierto (solo para sacar ideas)

- **Postiz** ([github.com/gitroomhq/postiz-app](https://github.com/gitroomhq/postiz-app))
  - Licencia **AGPL-3.0**: **no se copia código, solo se toman ideas**.
  - Versión hospedada ([postiz.com/pricing](https://postiz.com/pricing), consultado 4-dic-2026): Standard US$29 (5 canales), Team US$39 (10), Pro US$49 (30), Ultimate US$99 (100).
  - Todos los planes traen MCP, CLI, API y webhooks. Incluye copiloto de IA, imágenes y videos con IA, y un CLI de agente "para OpenClaw".
  - Ideas útiles: un CLI para agentes, webhooks de eventos y vista previa por red.
- **Mixpost** ([github.com/inovector/mixpost](https://github.com/inovector/mixpost))
  - La versión **Lite es MIT**, pero solo cubre Facebook Pages, X y Mastodon, y está hecha en Laravel/PHP.
  - Pro cuesta US$299 en pago único (API, MCP, asistente de IA, aprobaciones, marca blanca). Enterprise cuesta US$1,199 y es la que se necesita para un SaaS. Estos precios vienen de [blotato.com](https://www.blotato.com/blog/mixpost-vs-postiz) y [socialk.it](https://socialk.it/en/vs/mixpost) y **no están confirmados** en la página oficial.
  - Sirve como referencia de diseño, no como código para reutilizar.

### 1.6 Dónde gana Social Hub

| Punto | Metricool | Social Hub (propuesta) |
|---|---|---|
| 4 marcas con aprobación de posts | Advanced: US$53/mes anual, unos US$636 al año | $0 |
| IA | 35 créditos por marca al mes (Advanced) | Modelos gratis, sujetos al cupo del proveedor |
| MCP para agentes | Puede programar posts directamente (`createScheduledPost`) | **Solo borradores**: nunca publica |
| Reglas por marca | No encontré candados bloqueantes documentados | Candados duros por marca |
| Confiabilidad | Desconexiones y posts "fantasma" | Monitor de salud de tokens y verificación de que el post salió |

---

## 2. Funciones "premium" que valen la pena

Están ordenadas por **valor contra esfuerzo**: las de arriba van primero.
- **Dificultad (Dif.):** B = baja (días), M = media (1 a 2 semanas), A = alta.
- **Regla común:** todo lo que hace la IA queda **en borrador**, y Gonzalo o Nat dan el clic.

| # | Función | Qué hace | Dif. | ¿$0 con API oficial? | Por qué supera a Metricool |
|---|---|---|---|---|---|
| 1 | Aprobación con un toque desde el celular | <ul><li>Llega un aviso por Telegram Bot o PWA con vista previa.</li><li>Gonzalo o Nat tocan "Aprobar".</li><li>El servidor verifica su ID antes de aceptar.</li></ul> | B | Sí; la API de Telegram Bot es gratis † | En Metricool, aprobar es de Advanced (US$53 o más) y los avisos de posts manuales solo le llegan al dueño (Capterra) |
| 2 | Salud de conexiones | <ul><li>Revisa a diario cada token: vencimiento y permisos.</li><li>Avisa 7 días antes de que venza.</li><li>Vuelve a revisar antes de cada publicación.</li><li>Botón de "reconectar".</li></ul> | B | Sí | La queja número uno de Metricool son las desconexiones (Trustpilot 9-jun-2026; G2) |
| 3 | "Publicado de verdad" | <ul><li>Después de publicar, lee el post por su ID o enlace permanente.</li><li>Si no existe, alerta.</li><li>El reintento lo decide una persona.</li></ul> | B | Sí | Metricool ha marcado como publicados posts que no salieron (oct-2026) |
| 4 | Medidores de cupo por red | Muestra cuánto cupo queda en cada red: <ul><li>IG: 100 posts en 24 h (`content_publishing_limit`).</li><li>Threads: 250 en 24 h (`threads_publishing_limit`).</li><li>YouTube: 100 subidas al día.</li><li>TikTok: 5 pendientes en 24 h.</li><li>LinkedIn: 500 llamadas al día.</li></ul> | B | Sí | Evita fallas silenciosas; no encontré algo equivalente en Metricool |
| 5 | Paquete listo para publicar a mano | Para TikTok, X y Stories con música: <ul><li>Archivo final.</li><li>Texto listo para copiar.</li><li>Lista de pasos.</li><li>Recordatorio.</li></ul> | B | Sí; no necesita API | Las redes sin API gratis quedan a "copiar, pegar y publicar" |
| 6 | Borradores con voz de marca | <ul><li>Perfil por marca: tono, ejemplos aprobados y palabras prohibidas.</li><li>Aprende de lo que Gonzalo aprueba o edita.</li></ul> | M | Sí, con el nivel gratis de Gemini o modelos locales; los cupos por modelo **no están confirmados** ([ai.google.dev](https://ai.google.dev/gemini-api/docs/rate-limits)) | Metricool da 20 a 35 créditos por marca al mes y su chatbot es "genérico" (Trustpilot 28-oct-2026) |
| 7 | Variantes por red | <ul><li>De un brief salen las variantes para IG, FB, Threads, LinkedIn, YouTube y TikTok.</li><li>Cada una respeta los límites de su red e incluye hashtags y texto alternativo (`alt_text`, que IG soporta desde el 24-mar-2025).</li></ul> | M | Sí | Ahorra la adaptación manual, sin créditos racionados |
| 8 | Candados de marca y cumplimiento | Reglas que **bloquean** el borrador si no se cumplen: <ul><li>Teléfono único.</li><li>Frases prohibidas.</li><li>Precios tomados solo de la fuente oficial.</li><li>Etiqueta de IA en IG y FB (`is_ai_generated` y la etiqueta de FB en v27, según `REVISION-2026-12-03.md` del repo) y en YouTube (`containsSyntheticMedia`).</li><li>Divulgación comercial en TikTok.</li></ul> | M | Sí | No encontré algo equivalente documentado en Metricool; baja el riesgo legal y de marca |
| 9 | Reporte semanal con explicación | <ul><li>Cada lunes: qué funcionó, por qué y qué repetir.</li><li>En español sencillo.</li><li>Queda en borrador para Gonzalo.</li></ul> | M | Sí: Insights de IG, FB y Threads, y YouTube Analytics | G2 se queja de reportes "sin resumen interpretativo" |
| 10 | Mejores horas con datos propios | <ul><li>Calcula horas por marca, red **y formato** con los resultados propios.</li><li>Prueba horarios alternos de forma controlada.</li></ul> | M | Sí | Metricool ya da "mejor hora" (está en su MCP), pero no la cruza con el formato ni la explica |
| 11 | Bandeja con clasificación y borrador de respuesta | <ul><li>Clasifica comentarios y mensajes directos: venta, duda, queja, spam o crisis.</li><li>Propone una respuesta.</li><li>Una persona la envía.</li></ul> | M–A | <ul><li>Sí, con `instagram_business_manage_comments` y `instagram_business_manage_messages` ([App Review IG](https://developers.facebook.com/documentation/instagram-platform/app-review)).</li><li>Que Standard Access alcance para mensajes de cuentas propias está **por confirmar en el panel**.</li></ul> | Las respuestas nunca salen solas, y responder es más rápido |
| 12 | Reciclaje de contenido que no caduca | Detecta los mejores posts de hace más de 90 días y propone una versión **nueva** (nunca repite el mismo post) | B–M | Sí | SocialBee lo vende como función central; Metricool no lo destaca (**no confirmado**) |
| 13 | Competidores con datos públicos | <ul><li>`business_discovery` de IG: seguidores, número de posts, likes y comentarios de posts públicos.</li><li>`channels.list` de YouTube.</li></ul> | B–M | Sí, con `instagram_basic` y `pages_read_engagement` usando Facebook Login ([doc](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery), actualizada ago-2026). Las cuentas con restricción de edad no regresan datos | Metricool limita: 5 competidores en Free y 100 en Starter |
| 14 | Radar de tendencias con APIs oficiales | <ul><li>Búsqueda de YouTube: 100 llamadas al día.</li><li>Búsqueda por palabra en Threads: sin aprobación, solo posts propios.</li><li>Bluesky: gratis.</li><li>Hashtags de IG: 30 por 7 días, requiere App Review.</li><li>API de Google Trends: en alfa y con lista de espera ([developers.google.com](https://developers.google.com/search/apis/trends)).</li></ul> | M | Parcial | El Hashtag Tracker de Metricool cuesta US$25 al día |
| 15 | Calendario multimarca balanceado | Muestra huecos, pilares de contenido por marca y choques entre marcas | M | Sí | Vista cruzada entre marcas en Metricool **no confirmada** |
| 16 | UTM automáticos | Agrega UTM por red y campaña y mide clics | B | Sí | Pequeño, pero ordena la medición |
| 17 | Bitácora del "por qué" | Cada borrador guarda la fuente, el modelo, las reglas aplicadas y quién aprobó | B | Sí | Auditoría para Gonzalo y Nat |
| 18 | De video largo a clips | <ul><li>Transcripción local (Whisper †).</li><li>Cortes y subtítulos para Shorts y Reels.</li><li>Todo queda en borrador.</li></ul> | A | Sí, si corre en una máquina propia | Metricool no corta videos |
| 19 | MCP solo de borradores para cualquier agente | <ul><li>Claude, Gemini CLI, Muse Code, Hermes y OpenClaw crean borradores y leen analítica.</li><li>Nunca publican.</li></ul> | Ya existe | Sí | El MCP de Metricool sí puede programar posts directamente |

---

## 3. APIs oficiales: lo que se puede hacer a diciembre 2026

### 3.1 Tabla por red

| Red | ¿Publica por API? | Qué se necesita para "conectar con un clic" | ¿Requiere revisión? | Costo | Veredicto |
|---|---|---|---|---|---|
| **Instagram** | <ul><li>Sí: feed, carrusel, Reels y **Stories**.</li><li>Hasta 100 posts en 24 h.</li><li>Imágenes JPEG en URL pública.</li></ul> | <ul><li>App de Meta de Gonzalo.</li><li>Instagram Login (Unified Login, el recomendado).</li><li>Cuenta profesional.</li><li>Gonzalo y Nat con rol en la app.</li></ul> | <ul><li>**No** con Standard Access si solo se usan cuentas propias o administradas.</li><li>Advanced Access sí pide App Review y verificación de negocio.</li></ul> | $0 | Conectar ya |
| **Facebook Pages** | Sí (`POST /{page-id}/feed`) | Misma app de Meta, con `pages_manage_posts`, `pages_read_engagement` y `pages_show_list` | No (Standard Access) | $0 | Conectar ya |
| **Threads** | <ul><li>Sí: 250 posts en 24 h.</li><li>1,000 respuestas.</li><li>100 borrados.</li></ul> | Caso de uso de Threads en la app de Meta, con `threads_basic` y `threads_content_publish` | <ul><li>Para cuentas propias con rol, **por confirmar en el panel**.</li><li>La búsqueda pública por palabra sí requiere aprobación.</li></ul> | $0 | Conectar ya |
| **TikTok** | <ul><li>Publicación directa (Direct Post) solo con auditoría.</li><li>Sin auditoría: solo privado y máximo 5 usuarios en 24 h.</li><li>Subir a borradores (inbox) sí se puede: máximo 5 pendientes en 24 h.</li></ul> | <ul><li>App aprobada por TikTok.</li><li>No aceptan apps "de uso privado o personal".</li></ul> | Sí, y su guía rechaza herramientas para subir a cuentas "que tú o tu equipo manejan" | $0, pero no es viable | Paquete listo y publicación manual |
| **YouTube** | Sí: 100 subidas al día, en su propio cupo desde el 1-jun-2026 | Proyecto de Google Cloud y pantalla de consentimiento; `youtube.upload` es un permiso sensible | Proyecto sin auditar: videos **privados** hasta pasar la auditoría | $0 | Conectar; privado por defecto |
| **LinkedIn** | <ul><li>Perfil personal: sí, con `w_member_social`.</li><li>Páginas de empresa: con la Community Management API.</li></ul> | <ul><li>App de LinkedIn.</li><li>Para páginas: organización legal registrada, correo de negocio verificado y ser super admin de la página.</li></ul> | <ul><li>Development tier tras verificación: 500 llamadas por app en 24 h.</li><li>Standard tier: pide un video de demostración.</li></ul> | $0 | Perfil personal ya; páginas solo si hay razón social |
| **X** | Sí, pagando | Tarjeta y compra de créditos | — | US$0.015 por post; US$0.20 si lleva URL | Apagado; publicar a mano |
| **Pinterest** | Sí | <ul><li>Trial: los pines solo los ve quien los crea.</li><li>Standard: pide un video de demostración.</li></ul> | Sí, para Standard | $0 | Después, si alguna marca lo usa |
| **Bluesky** | Sí | Contraseña de app u OAuth del protocolo | No | $0 | Fácil; agregar si interesa |
| **Google Business Profile** | Sí: posts y reseñas | <ul><li>Formulario de acceso.</li><li>Perfil verificado y activo con más de 60 días.</li><li>Sitio web.</li></ul> | Sí, unos 14 días | $0 | Solo si alguna marca tiene local físico |

### 3.2 Detalle por red

**Instagram** ([content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/), consultado 4-dic-2026; el ejemplo de la página ya usa v27.0)
- **Límite:** 100 posts por API en 24 horas móviles; un carrusel cuenta como uno. Ojo: la sección de carruseles de la misma página todavía dice 50, así que hay una inconsistencia. Conviene leer siempre `/content_publishing_limit`.
- **Formato:** solo JPEG y carruseles de hasta 20 elementos. Soporta `REELS` y `STORIES`. El archivo debe estar en una URL pública.
- **Acceso:**
  - El [overview](https://developers.facebook.com/documentation/instagram-platform/overview/) recomienda Unified Login para integraciones nuevas y dice que Standard Access alcanza "si tu app solo sirve a tu cuenta profesional o a una que administras".
  - La tabla de la [página de App Review](https://developers.facebook.com/documentation/instagram-platform/app-review) lo confirma: si la app es solo para un negocio propio o administrado, basta Standard Access y **no requiere App Review**.
  - Advanced Access pide App Review y verificación de negocio.
- **Métricas:** Meta reemplazó impresiones y alcance por "views" en varias métricas ([blog Graph API v25](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25), 18-feb-2026). La analítica del repo debe usar las métricas nuevas.
- **Búsqueda de hashtags:** 30 hashtags distintos cada 7 días. Requiere App Review y "Instagram Public Content Access" ([doc](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/hashtag-search), actualizada ago-2026).

**Facebook Pages** ([Pages API](https://developers.facebook.com/documentation/pages-api/posts), consultado 4-dic-2026). Se publica con `pages_manage_posts` y `pages_read_engagement`. Para páginas propias basta Standard Access ([niveles de acceso](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels)).

**Threads** ([overview](https://developers.facebook.com/documentation/threads/overview), consultado 4-dic-2026)
- **Límites:** 250 posts en 24 h (un carrusel cuenta como uno), 1,000 respuestas, 100 borrados y 500 búsquedas de ubicación.
- **Búsqueda por palabra:** sin el permiso `threads_keyword_search` aprobado, solo regresa posts propios. El límite de consultas cambió el 25-mar-2026; el número nuevo **no está confirmado** ([keyword search](https://developers.facebook.com/documentation/threads/keyword-search)).

**TikTok**
- **Publicación directa** ([Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post), actualizada 26-nov-2026; [guía de contenido](https://developers.tiktok.com/doc/content-sharing-guidelines), actualizada 30-nov-2026):
  - Sin auditoría, los posts salen solo como privados (`SELF_ONLY`) y para un máximo de 5 usuarios en 24 h. Hay un tope de unos 15 posts al día por creador.
  - La guía pone como **"no aceptable"**: "una herramienta para subir contenido a la(s) cuenta(s) que tú o tu equipo manejan".
  - Exige una interfaz con datos del creador, selector de privacidad sin valor por defecto, divulgación comercial y confirmación de uso de música.
- **Subir a borradores** ([Upload](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video)):
  - Usa `video.upload`. El video llega al inbox y el usuario termina de publicarlo en la app.
  - Máximo 5 subidas pendientes en 24 h y 6 solicitudes por minuto por token.
  - Para subir desde una URL (`PULL_FROM_URL`) se necesita un dominio verificado.
- **Revisión de apps** ([App Review Guidelines](https://developers.tiktok.com/doc/app-review-guidelines), 30-nov-2026):
  - "Apps must not be for private or personal use" (no se aprueban apps de uso privado o personal).
  - Piden sitio público con privacidad y términos, y un video de demostración.
  - El sandbox admite hasta 10 usuarios de prueba y no publica nada público.
- **Veredicto:** no invertir en la API de TikTok mientras no haya un producto público. Usar "paquete listo" y que Gonzalo o Nat suban desde la app.

**YouTube** ([costo de cupo](https://developers.google.com/youtube/v3/determine_quota_cost); [historial de cambios](https://developers.google.com/youtube/v3/revision_history))
- **Cupo:**
  - Desde el 1-jun-2026, `search.list` y `videos.insert` tienen cada uno su propio cupo: 100 llamadas al día por defecto, a 1 unidad por llamada.
  - El resto de las llamadas comparte 10,000 unidades al día.
  - El costo de subir un video bajó de unas 1,600 a unas 100 unidades el 4-dic-2025.
  - `videos.batchGetStats` llegó el 3-jun-2026 con cupo propio de 10,000 al día.
  - El cupo se reinicia a medianoche, hora del Pacífico.
- **Proyectos sin auditar:** los creados después del 28-jul-2020 suben los videos como privados hasta pasar la auditoría de cumplimiento. Esto viene de fuentes secundarias; la auditoría es un trámite gratuito.
- **OAuth** ([support.google.com](https://support.google.com/cloud/answer/10311615/setting-up-your-oauth-consent-screen); [OAuth 2.0](https://developers.google.com/identity/protocols/oauth2), 19-nov-2026):
  - En modo **Testing**, con permisos sensibles: máximo 100 usuarios de prueba y los tokens vencen a los **7 días**.
  - En modo **producción sin verificar**: menos de 100 usuarios pueden pasar la advertencia de app no verificada.
- **Veredicto:** proyecto de Google Cloud propio para YouTube, en producción sin verificar (son solo 2 usuarios). Las subidas quedan privadas y Gonzalo las hace públicas. Pedir la auditoría cuando se quiera publicar en público desde la app.

**LinkedIn** ([Community Management API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview?view=li-lms-2026-11), versión li-lms-2026-11)
- **Acceso:** solo para organizaciones legales registradas con uso comercial, correo de negocio verificado y verificación de super admin de la página.
- **Development tier:** 500 llamadas por app y 100 por miembro en 24 h, sin `BATCH_GET` ni webhooks, válido por 12 meses. Standard tier pide un video de demostración. La solicitud se hace desde una app nueva sin otros productos.
- **Versiones:** la versión 202601 se apaga el **15-ene-2027** ([guía de migración](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-api-migration-guide?view=li-lms-2026-11)).
- **Perfil personal:** se publica con `w_member_social` ("Share on LinkedIn", autoservicio).
- **Lo que encontré en el repo:** `lib/connectors/linkedin.ts` usa `api.linkedin.com/v2` (UGC Posts) y `r_liteprofile`. LinkedIn documenta hoy la Posts API versionada ([posts-api](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-04)). `r_liteprofile` pertenece al Sign In antiguo, que fue reemplazado por OpenID Connect † → verificar antes de conectar.

**X** ([docs.x.com/x-api/getting-started/pricing](https://docs.x.com/x-api/getting-started/pricing), consultado 4-dic-2026)
- **Precios por uso:** crear un post cuesta US$0.015, o US$0.200 si lleva URL. Leer posts cuesta US$0.005 por recurso, y leer lo propio US$0.001.
- **Créditos:** US$20 gratis, pero solo después de registrar tarjeta y hacer una primera compra.
- **Plan gratis:** no hay (fuentes secundarias, p. ej. [blotato.com](https://www.blotato.com/blog/twitter-api-pricing)).
- **Veredicto:** con la regla de $0, X queda apagado y se publica con "paquete listo".

**Pinterest** ([niveles de acceso](https://developers.pinterest.com/docs/key-concepts/access-tiers/), consultado 4-dic-2026)
- **Trial:** pines y tableros visibles solo para quien los crea, 1,000 solicitudes al día.
- **Standard:** pide un video de demostración del flujo OAuth, aunque seas el único usuario.
- Las apps registradas después del 14-sep-2026 pueden recibir `PINNER_DATA_ACCESS_DENIED` con usuarios que no son business.
- Hay retrasos conocidos en las aprobaciones ([foro](https://community.pinterest.biz/t/known-issue-support-for-trial-access-pending-or-denied-access/50249), oct-2026).

**Bluesky** ([límites de uso](https://docs.bsky.app/docs/advanced-guides/rate-limits), consultado 4-dic-2026)
- 5,000 puntos por hora y 35,000 al día. Crear algo cuesta 3 puntos, o sea unas 1,666 creaciones por hora.
- Gratis y sin revisión; lo de "sin revisión" viene de fuente secundaria.
- Que el flujo OAuth esté listo para producción **no está confirmado**; la contraseña de app sí funciona.

**Google Business Profile** ([requisitos](https://developers.google.com/my-business/content/prereqs), actualizada 28-ago-2026)
- Se pide acceso por formulario. El perfil debe estar verificado y activo con más de 60 días, y tener sitio web.
- El cupo es 0 hasta la aprobación y 300 consultas por minuto después. La revisión tarda unos 14 días.

**Versiones de Graph API de Meta**
- v21.0 se elimina el **21-ene-2027** y v22.0 el 20-may-2027.
- v24, v25 y v26 dicen "disponible hasta: por definir".
- v27 se publicó el 4-nov-2026 ([blog v27](https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/)).
- El repo tiene `v21.0` fijo en tres lugares: `lib/connectors/meta.ts`, `lib/analytics/meta.ts` y `lib/inbox-reply.ts` → **hay que migrar ya**.

### 3.3 Documentos del repo que hay que corregir

**En `docs/LIMITES.md`:**
1. Dice que se necesita revisión de Meta para `instagram_content_publish` y `pages_manage_posts`. No es así: para cuentas propias basta Standard Access, sin App Review.
2. YouTube: "10,000 unidades y búsqueda = 100" está desactualizado. Rige el modelo nuevo de cupos separados desde el 1-jun-2026.
3. Instagram: el límite es de 100 posts en 24 h. Las Stories **sí** se pueden publicar por API, así que hay que decidir si se usan.
4. X: el modelo ahora es de pago por uso, sin plan gratis.

**En el código y los demás docs:**
5. LinkedIn: el nombre correcto es "Community Management API", no "MDP". Además el conector usa una API antigua (ver 3.2).
6. Graph API: el código fija v21.0, que se elimina el 21-ene-2027; hay que pasar a v27 (ver 3.2).

---

## 4. Login con un clic

### Google

**Costo y requisitos**
- Es gratis.
- Con scopes básicos (`openid`, `email`, `profile`) no hace falta verificar la app, no hay lista de usuarios de prueba en producción y no aplica el vencimiento de 7 días.
- La verificación de marca solo sirve para mostrar nombre y logo en la pantalla de consentimiento ([support.google.com](https://support.google.com/cloud/answer/10311615/setting-up-your-oauth-consent-screen); [preparación para producción](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview), 18-nov-2026).
- El tipo "Internal" requiere Google Workspace.

**Pasos**
1. Gonzalo crea un proyecto de Google Cloud solo para login, **separado del de YouTube**. Así, el permiso sensible `youtube.upload` no arrastra a la pantalla de login a reglas de verificación.
2. Configura la pantalla de consentimiento como External, con scopes básicos, y la publica en producción.
3. Crea un cliente OAuth Web con la redirección `https://<dominio>/api/auth/callback/google`.
4. En el servidor, una lista de correos permitidos: solo Gonzalo y Nat.
5. Se mantiene la cookie de sesión que ya existe (HMAC, 12 h).

### Apple

- Sign in with Apple en web pide un Services ID y un App ID principal en Certificates, Identifiers & Profiles ([developer.apple.com](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/)). Eso es parte del Apple Developer Program, que cuesta **US$99 al año** ([inscripción](https://developer.apple.com/programs/enroll/)).
- Expo confirma que Sign in with Apple requiere la membresía de pago ([expo.dev](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid.md), 2-nov-2026).
- No encontré una vía gratuita para producción. **Recomendación: no.**
- **Alternativa gratis: passkeys (WebAuthn).** En iPhone y Mac funcionan con Face ID o Touch ID a través del Llavero de iCloud, son un estándar web y no requieren cuenta de desarrollador †. La licencia de la librería que se elija debe ser MIT o Apache; no la verifiqué en esta investigación.

### Enlace mágico por correo

| Proveedor | Cupo gratis | Requisito | Fuente |
|---|---|---|---|
| Resend | 3,000 al mes, 100 al día | Dominio propio verificado para enviar a otros; `onboarding@resend.dev` solo envía a tu propio correo | [resend.com/docs](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain); [precios](https://resend.com/pricing.md) |
| Brevo | 300 al día | Cuenta | [help.brevo.com](https://help.brevo.com/hc/en-us/articles/208580669) |
| Gmail SMTP | Unos 500 destinatarios al día (**no confirmado** en fuente oficial de Google) | Contraseña de app, que requiere verificación en 2 pasos | [nylas](https://developer.nylas.com/docs/cookbook/email/gmail-smtp-settings/) |

### Recomendación concreta

1. **Método principal: "Continuar con Google"**, con lista de 2 correos permitidos.
2. **Segundo método: passkey** (Face ID o huella) para entrar rápido desde el celular.
3. **Respaldo: enlace mágico** por Gmail SMTP, que cabe en lo permitido (IMAP/SMTP), o por Resend si ya existe un dominio verificado.
4. **Sin Apple.**
5. Los agentes nunca usan la sesión humana: siguen entrando con su propio `MCP_TOKEN`.

---

## 5. MCP remoto

### 5.1 Clientes

| Cliente | ¿Acepta Bearer estático? | ¿Acepta OAuth? | Notas |
|---|---|---|---|
| **Claude.ai** (conectores personalizados) | **Sí**: tipo `static_headers` (API key o bearer en header), disponible en Free, Pro, Max, Ultra, Team y Enterprise | Sí: `oauth_dcr`, `oauth_cimd` y `oauth_anthropic_creds`; también existen `custom_connection` y `none` | <ul><li>El plan Free permite 1 conector personalizado.</li><li>Requiere URL pública HTTPS en el puerto 443.</li><li>Headers aceptados: `authorization`, `x-api-key`, `x-auth-token`; nunca el token en la URL.</li><li>No soporta `client_credentials`.</li><li>Necesita una respuesta 401 para iniciar el login y da 10 s de espera en descubrimiento, registro y token.</li></ul>Fuentes: [claude.com/docs](https://claude.com/docs/connectors/building/authentication); [support.claude.com](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), consultados 4-dic-2026 |
| **Claude Code** | **Sí**: `claude mcp add --transport http social-hub https://<dominio>/api/mcp --header "Authorization: Bearer $MCP_TOKEN"` o `claude mcp add-json` | Sí | Problema conocido: si el servidor anuncia OAuth, el header puede ignorarse ([code.claude.com/docs/en/mcp](https://code.claude.com/docs/en/mcp)) |
| **ChatGPT** | **No**: no puede presentar API keys propias en servidores personalizados | Sí: OAuth (con CIMD, DCR o clientes predefinidos), o sin autenticación | <ul><li>Se agrega en la web (Plugins → Add custom MCP server o modo desarrollador).</li><li>Escritura completa: planes Business, Enterprise y Edu. Pro: solo lectura. Plus: poco claro. Si el plan gratis permite conectores propios: **no confirmado**.</li></ul>Fuentes: [developers.openai.com](https://developers.openai.com/api/docs/guides/custom-mcp-server); [autenticación](https://developers.openai.com/plugins/build/auth); [felloai.com](https://felloai.com/chatgpt-connectors/), 1-dic-2026 (secundaria) |
| **Gemini CLI** | **Sí**: en `~/.gemini/settings.json` → `mcpServers` con `httpUrl` y `headers`; acepta variables de entorno | Sí, con descubrimiento; guarda los tokens en `~/.gemini/mcp-oauth-tokens.json` | Fuentes secundarias: [dev.to](https://dev.to/braingrid/how-to-add-mcp-servers-to-gemini-cli-step-by-step-12li); [mescius](https://developer.mescius.com/mcp/docs/configure-your-ai-client/command-line-clients/google-gemini-cli) |
| **Muse Code** (Meta) | **Sí**: `mcp_servers` con `streamable_http` (URL y headers) | Sí: `muse mcp login` (OAuth 2.1), con DCR opcional | [dev.meta.ai/docs/muse-code/extending](https://dev.meta.ai/docs/muse-code/extending) |

**Conclusión:** OAuth **no es obligatorio hoy**. El Bearer estático ya cubre Claude.ai, Claude Code, Gemini CLI, Muse Code, Hermes y OpenClaw. OAuth solo hace falta para ChatGPT, y ahí la escritura pide un plan de pago, lo que choca con la regla de $0.

### 5.2 Qué pide OAuth 2.1 para MCP (si se hace después)

- **El servidor MCP actúa como servidor de recursos.** Publica `/.well-known/oauth-protected-resource` (RFC 9728) y responde 401 con un header `WWW-Authenticate` que apunta a ese archivo. `withMcpAuth` de mcp-handler ya genera estas respuestas.
- **Servidor de autorización:**
  - Publica sus metadatos, usa PKCE (S256) y valida la audiencia del token en cada petición † (esto viene de la especificación de autorización MCP de 2025; no la volví a verificar contra la versión 2026-07-28).
  - Registro de clientes: la especificación **2026-07-28** (sin estado) deja obsoleto DCR y prefiere **CIMD** (Client ID Metadata Documents), según el README de mcp-handler.
  - Claude y ChatGPT aceptan ambos métodos.
- **Nunca** reenviar el token del usuario a terceros.

### 5.3 Librerías para Next.js

- **mcp-handler** ([github.com/vercel/mcp-handler](https://github.com/vercel/mcp-handler), licencia **Apache-2.0**)
  - La v2 usa el SDK de MCP v2 (`@modelcontextprotocol/server` ^2), zod ^4 y Node 20 o superior.
  - Sirve la especificación 2026-07-28 y Streamable HTTP de 2025 como respaldo; ya no soporta SSE.
  - Trae `withMcpAuth` y `protectedResourceHandler`, pero **no incluye servidor de autorización**.
  - Funciona con Next 13 o superior; el repo usa Next 14.
- **Opciones de servidor de autorización:**
  - **Supabase Auth OAuth 2.1 server** ([docs](https://supabase.com/docs/guides/auth/oauth-server)): gratis en todos los planes mientras esté en beta, con DCR opcional. Ojo: un proyecto Supabase Free se pausa tras unos 7 días sin uso, y eso rompería el login de los agentes.
  - **Better Auth** con sus plugins de MCP y CIMD ([docs](https://better-auth.com/docs/plugins/mcp)); DCR viene apagado por defecto. Su licencia **no está confirmada** en esta investigación; verificarla antes de usarla.
- **No copiar el MCP de Postiz**: es AGPL.

### 5.4 Recomendación MCP

1. **Mantener el Bearer estático**, que ya existe (`MCP_TOKEN`), pero con un token **por agente** (Claude, Hermes, Muse, etc.):
   - Con alcance limitado: `drafts:write` y `analytics:read`.
   - Que se pueda revocar.
   - Con límite de uso y bitácora.
2. **Pasar el transporte a mcp-handler v2** en `/api/mcp` (Streamable HTTP), para que funcione como conector remoto en Claude.ai.
3. **Las 12 herramientas siguen siendo solo de borrador.** Agregar una prueba que falle si alguien agrega una herramienta de publicar o enviar.
4. **No anunciar OAuth en el endpoint que usa Bearer**, para evitar el problema de Claude Code. Si algún día se quiere ChatGPT, montar un endpoint aparte (`/api/mcp-oauth`).

---

## 6. Meta Muse

**Qué es (dic-2026)**
- **Muse Spark** es la familia de modelos de Meta Superintelligence Labs:
  - Primer modelo: 8-abr-2026 ([ai.meta.com](https://ai.meta.com/blog/introducing-muse-spark-msl/)).
  - Versión 1.1 y vista previa pública de la Meta Model API: 9-jul-2026 ([ai.meta.com](https://ai.meta.com/blog/introducing-muse-spark-meta-model-api/)).
  - Versión 1.3, con Muse Code: 2-sep-2026.
  - **Muse Spark Open**, con pesos abiertos: 15-oct-2026. Tiene 816B parámetros totales, 42B activos y 1M de contexto ([dev.meta.ai](https://dev.meta.ai/resources/blog/build-with-muse-spark-open)).
- **Muse, la app**, es un agente personal:
  - Se lanzó en EE. UU. el 8-sep-2026 ([about.fb.com](https://about.fb.com/newsroom/introducing-muse-personal-ai-agent/); [Axios](https://axios.com/2026/09/08/meta-debuts-muse-personal-ai-agent); [TechCrunch](https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/)).
  - Llegó a **México** el 5 y 6 de noviembre de 2026, primer país de Latinoamérica, en español. Trae conectores de Cinépolis, Coppel, Despegar, Kavak, Liverpool y Rappi ([Mexico News Daily](https://mexiconewsdaily.com/business/meta-launches-its-muse-ai-agent-mexico-first-for-latin-american-market/), 6-nov-2026).
  - Llegó al Reino Unido el 24-nov-2026 ([ppc.land](https://ppc.land/metas-muse-reaches-the-uk-with-15-partners-from-marks-spencer-to-easyjet/), 1-dic-2026).
  - Funciona en iOS, Android, web y WhatsApp.
  - Tiene plan gratis, plan Power a US$20 al mes y plan Maximum a US$100 al mes.
  - Cada usuario tiene su propia computadora virtual en la nube (Muse Secure VM) con navegador, y un agente de permisos llamado "Sentinel".

**Cómo se conecta con herramientas externas** ([ayuda de Meta](https://www.meta.com/help/superintelligence/1687253048996149/), consultado 4-dic-2026)
- **Conectores integrados.** **Facebook, Instagram y Threads se conectan automáticamente por el Centro de cuentas.**
- **Custom Connectors (conectores propios).**
  - Le pides a Muse que conecte un servicio.
  - Muse escribe el código contra la API o el CLI de ese servicio y guarda las llaves en su "Secure Credentials Store".
  - Meta no revisa estos conectores.
  - Las aprobaciones se pueden configurar, y las escrituras sensibles siempre piden permiso.
- **Conectores de socios** ([platform.muse.ai](https://platform.muse.ai/docs)): requieren verificación de negocio y revisión de Meta. Sus términos rigen desde el 1-dic-2026 y clasifican las herramientas en lectura, escritura y escritura sensible.
- **MCP:**
  - La app de consumo **no documenta un MCP que el usuario pueda configurar** ([aiagentslibrary.com](https://www.aiagentslibrary.com/blog/meta-muse-mcp/), 25-sep-2026, actualizado 14-oct-2026; [twitterapi.io](https://twitterapi.io/blog/muse-connectors)).
  - **Muse Code**, la herramienta de línea de comandos, **sí** lo soporta, con stdio o `streamable_http` y headers.
  - **Meta AI Connectors**, en vista previa para desarrolladores, acepta conexiones por REST/OpenAPI o por MCP ([dev.meta.ai/products/connectors](https://dev.meta.ai/products/connectors)).

**Lo mejor para que Muse trabaje con Social Hub**
1. **Desde Muse Code en la PC.** Conectar el MCP remoto de Social Hub con header Bearer y un token exclusivo para Muse. Es el mismo MCP de solo borradores. `docs/CONEXION-MCP.md`, en su sección "3. Muse (Mole)", ya documenta un esquema parecido.
2. **Desde la app de Muse.**
   - Crear un **Custom Connector** contra una API REST mínima de Social Hub, descrita con OpenAPI:
     - `POST /api/agent/drafts` para crear borradores.
     - `GET /api/agent/analytics` para leer analítica.
     - `GET /api/agent/queue` para ver la cola.
   - Usar una llave exclusiva de "solo borradores" que se pueda rotar.
   - **Gonzalo** pega esa llave en el almacén de credenciales de Muse; nunca la pega un agente.
   - Configurar las aprobaciones en "siempre preguntar".
3. **Cerrar el riesgo.** Los conectores integrados de IG, FB y Threads permitirían que Muse publique **fuera** de Social Hub, sin bitácora ni candados. Gonzalo debe revisar en Muse qué cuentas de marca quedaron conectadas y poner aprobación obligatoria, o desconectarlas.
4. No solicitar conectores de socios por ahora (piden verificación de negocio) ni contratar Power o Maximum.

---

## 7. Hosting

### 7.1 Vercel Hobby

- **Términos:** solo para "uso personal o no comercial" ([vercel.com/terms](https://vercel.com/terms)). La guía de uso justo dice: "Los equipos Hobby están restringidos a uso personal no comercial. Todo uso comercial requiere Pro o Enterprise" ([fair use](https://vercel.com/docs/limits/fair-use-guidelines)).
- **¿Una herramienta interna de negocio cuenta como comercial?** Es **zona gris sin respuesta oficial.** Hay hilos que preguntan exactamente esto y no encontré respuesta del staff de Vercel:
  - "[Hobby plan eligibility for a private internal business application used by two people](https://community.vercel.com/t/hobby-plan-eligibility-for-a-private-internal-business-application-used-by-two-people/1000000436)"
  - "[Is Vercel Hobby allowed for a private single-user tool that supports a business](https://community.vercel.com/t/is-vercel-hobby-allowed-for-a-private-single-user-tool-that-supports-a-business/50396)"

  Mi lectura: una app que maneja marcas que venden es uso comercial, y eso trae riesgo de suspensión de la cuenta.
- **Límites de Hobby** ([vercel.com/docs/plans/hobby](https://vercel.com/docs/plans/hobby)):
  - 1M de invocaciones y 4 horas de CPU activa.
  - 100 GB de transferencia y 100 deploys al día.
  - Funciones de hasta 300 s y logs de 1 hora.
  - Si se rebasan, hay que esperar 30 días.
- **Cron en Hobby:** **una vez al día, con precisión de ±59 minutos** ([vercel.com/docs/cron-jobs/usage-and-pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing), actualizada 15-jul-2026). No sirve para publicar a la hora aprobada.
- **Pro** cuesta US$20 por asiento al mes, lo que rompe la regla de $0.

### 7.2 Alternativas $0

| Opción | Qué da gratis | Next.js | Riesgos |
|---|---|---|---|
| **Cloudflare Workers Free** ([límites](https://developers.cloudflare.com/workers/platform/limits)) | <ul><li>100,000 solicitudes al día; se reinicia a las 00:00 UTC (error 1027 al rebasarlo).</li><li>**10 ms de CPU** por solicitud y 128 MB de memoria.</li><li>50 subsolicitudes por petición.</li><li>5 Cron Triggers por cuenta.</li></ul> | Con el adaptador OpenNext; no lo evalué a fondo y la compatibilidad con Next 14 **no está confirmada** | 10 ms de CPU es poco para renderizar en servidor y cifrar. No encontré cláusula de "no comercial" |
| **Netlify Free** ([changelog](https://www.netlify.com/changelog/netlify-pricing-update-introducing-credit-based-plans/)) | 300 créditos al mes: <ul><li>Cada deploy a producción cuesta 15 créditos (unos 20 al mes).</li><li>Cómputo: 5 créditos por GB-h.</li><li>Transferencia: 10 créditos por GB.</li><li>3 créditos por cada 10,000 solicitudes.</li></ul> | Sí | Hay reportes de deploys bloqueados por créditos ([foro](https://answers.netlify.com/t/free-plan-deploys-blocked-by-credit-usage-exceeded-but-0-of-300-credits-used/167392), jul–sep 2026) |
| **Oracle Always Free** ([docs.oracle.com](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm)) | <ul><li>Ampere A1: 1,500 OCPU-h y 9,000 GB-h al mes, que equivalen a unos 2 núcleos y 12 GB de RAM. Antes eran 4 núcleos y 24 GB; la reducción se reportó en jul–ago 2026 ([InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)).</li><li>Además, 2 máquinas AMD pequeñas.</li></ul> | Sí: `next start` normal, con cron real y el MCP en el mismo servidor | <ul><li>Oracle puede reclamar la máquina si pasa 7 días inactiva: CPU, red y memoria por debajo de 20% (en A1).</li><li>Requiere crear una cuenta, cosa que hace Gonzalo.</li></ul> |
| **Base de datos** | <ul><li>Neon Free: 1 GB por proyecto, 100 CU-h por proyecto; se duerme a los 5 minutos sin uso ([neon.com](https://neon.com/blog/neon-free-plan-1-gb-per-project)).</li><li>Supabase Free: 500 MB, 2 proyectos activos; se pausa tras unos 7 días sin uso y no tiene respaldos.</li></ul> | — | Neon encaja con lo que ya usa el repo |

### 7.3 Recomendación

- **Mientras Gonzalo decide:** no meter datos reales ni tokens de producción en Vercel Hobby. Esto coincide con lo que ya pide `REVISION-2026-12-03.md`.
- **Opción recomendada ($0): una VM Oracle A1**, que ya está en la lista de servicios gratis permitidos del equipo. Llevaría:
  - Next.js en modo `standalone`.
  - Un worker que corre cada minuto y **solo publica posts con `approved_by='owner'`**.
  - El MCP.
  - HTTPS con Caddy y Let's Encrypt, o con un túnel †.
  - La base de datos se queda en Neon.

  Pasar la cuenta a "Pay As You Go" evitaría el reclamo por inactividad † (no confirmado), pero pide tarjeta, así que es decisión de Gonzalo.
- **Si Gonzalo prefiere Vercel:** usarlo solo para la interfaz, sacar el disparador de publicaciones a Oracle o a un Cron Trigger de Cloudflare (los límites de GitHub Actions no los investigué) y aceptar el riesgo de la cláusula no comercial.
- **Programación nativa:** investigar la que ofrecen las propias redes (`scheduled_publish_time` en Facebook, `publishAt` en YouTube †) para depender menos del cron. No la verifiqué. En YouTube no aplica mientras el proyecto no esté auditado, porque todo sube privado.
- **Archivos para Instagram:** la API exige que el archivo esté en una URL pública. Hay que definir dónde viven; por ejemplo, la misma VM con URLs firmadas temporales. No investigué opciones de almacenamiento gratis.

---

## Hoja de ruta recomendada

### Ola 1: ahora (diciembre 2026)
1. **Fusionar la rama y configurar.** Fusionar `claude/revision-meta-muse`. Configurar las variables (login, `MCP_TOKEN`, `CRON_SECRET`, llave de cifrado) y solo después `DATABASE_URL`.
2. **Migrar Graph API de v21 a v27**, porque v21 se elimina el 21-ene-2027. Corregir `docs/LIMITES.md` y revisar el conector de LinkedIn.
3. **App de Meta con Standard Access**, con Gonzalo y Nat como roles. Conectar IG, FB y Threads de las 4 marcas, sin App Review.
4. **Confiabilidad:** monitor de salud de tokens, verificación de que el post salió y medidores de cupo.
5. **Aprobación con un toque** desde el celular (Telegram Bot que verifica el ID de quien aprueba) y **paquete listo** para TikTok, X y Stories con música.
6. **Login** con "Continuar con Google" (2 correos permitidos) y enlace mágico de respaldo. Sin Apple.

### Ola 2: enero 2027
7. **Hosting definitivo** (decide Gonzalo) y una cola con disparador cada minuto que solo publica lo aprobado.
8. **YouTube y LinkedIn.**
   - YouTube: proyecto de Google Cloud propio, en producción sin verificar y con subidas privadas.
   - LinkedIn: perfil personal con `w_member_social`. Si hay razón social, solicitar la Community Management API (Development tier).
9. **IA de marca:** perfiles de voz, variantes por red y candados de marca y cumplimiento (etiquetas de IA, divulgación comercial).
10. **Reporte semanal con explicación** y mejores horas calculadas con datos propios.
11. **MCP renovado.**
    - Migrar a mcp-handler v2 (Apache-2.0), con un token por agente y alcances limitados.
    - Conectar Claude.ai y Muse Code.
    - API REST con OpenAPI de solo borradores para el Custom Connector de Muse.

### Ola 3: después (febrero y marzo 2027)
12. Bandeja con clasificación y borrador de respuesta: primero comentarios; los mensajes directos cuando se confirmen los permisos.
13. Competidores (`business_discovery` de IG y YouTube), radar de tendencias con APIs oficiales y reciclaje de contenido que no caduca.
14. De video largo a clips con modelos locales.
15. Redes extra según se necesiten (Bluesky, Pinterest, Google Business Profile), y OAuth 2.1 para MCP solo si se decide usar ChatGPT.

---

## Decisiones que solo Gonzalo puede tomar

1. **Hosting.** Las opciones:
   - Vercel Hobby, con el riesgo de la cláusula no comercial.
   - Vercel Pro a US$20 por asiento al mes, que rompe la regla de $0.
   - Oracle Always Free, creando una cuenta. **Es la recomendada.**
   - Cloudflare, creando una cuenta.
2. **Oracle "Pay As You Go".** Evitaría el reclamo por inactividad, pero pide tarjeta. Sería $0 si no se rebasan los límites, aunque eso **no está confirmado**.
3. **Crear y ser dueño de las apps de desarrollador.**
   - Meta, agregando a Nat como rol.
   - Google Cloud, con 2 proyectos: uno para login y otro para YouTube.
   - LinkedIn.
   - TikTok, Pinterest y Google Business Profile solo si se van a usar.
4. **Verificación de negocio en Meta:** solo si algún día se necesita Advanced Access. Hoy no.
5. **Páginas de LinkedIn:** confirmar si existe una organización legal registrada y un correo de negocio para pedir la Community Management API.
6. **X:** pagar el modelo por uso o publicar a mano. **Recomendado: a mano.**
7. **Apple Developer** (US$99 al año). **Recomendado: no.**
8. **Dominio para correos.** Resend necesita un dominio verificado: usar uno que ya exista, o Gmail SMTP. Comprar un dominio es gasto.
9. **Muse.** Revisar las cuentas de IG, FB y Threads que Muse conectó solo y sus aprobaciones, pegar la llave del Custom Connector y no contratar Power ni Maximum.
10. **ChatGPT.** Escribir por MCP pide un plan Business, Enterprise o Edu. **Recomendado: no.**
11. **Repo público o privado**, y qué hacer con el ID de Google Ads que quedó expuesto. Este punto ya estaba pendiente en `REVISION-2026-12-03.md`.
12. **Políticas de contenido.**
    - Privacidad por defecto en YouTube y uso de `containsSyntheticMedia`.
    - Etiquetas de IA en IG y FB.
    - Si se permiten respuestas a comentarios por API, siempre con clic humano.
    - Si las Stories se publican por API o a mano.
13. **Nat como segunda usuaria:** en la lista de login, con rol en las apps y con permiso de aprobar.
14. **Auditoría de YouTube:** pedirla para poder publicar en público desde la app. Es gratis, pero el trámite va a su nombre.

---

## Datos no confirmados

- **Precios:**
  - Planes pagados de Vista Social y Publer.
  - Complemento de X en Metricool (US$10 o US$12).
- **Límites:**
  - Límite oficial de Gmail SMTP.
  - Número actual del límite de búsqueda por palabra en Threads.
  - Límites por modelo del nivel gratis de Gemini.
  - Inconsistencia de Instagram en carruseles: 100 contra 50 en 24 h.
- **Licencias:** la de Better Auth y la de las librerías de passkeys.
- **Alcance del acceso:**
  - Si ChatGPT Plus o el plan gratis permiten conectores MCP con escritura.
  - Si Standard Access alcanza para Threads y para mensajes directos de IG en cuentas propias (confirmar en el panel de Meta).
- **Plataformas e infraestructura:**
  - Si el OAuth de Bluesky está listo para producción.
  - Postura oficial de Vercel sobre herramientas internas.
  - Compatibilidad de OpenNext con Next 14 en Cloudflare.
  - Programación nativa en Facebook y YouTube.
  - Límites de GitHub Actions y de Workers AI.
  - Si "Pay As You Go" de Oracle evita el reclamo por inactividad.
- **Sin vía gratis encontrada:** Sign in with Apple. No encontré ninguna ruta gratuita para producción.
