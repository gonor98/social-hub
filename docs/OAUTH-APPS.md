# Apps OAuth: cómo conectar cada red social

Social Hub no usa la contraseña de Gonzalo en ninguna red: cada plataforma
se conecta con **OAuth 2.0** mediante una *app* creada por Gonzalo en el
portal de desarrolladores de esa plataforma. Este documento explica, para
cada una, dónde crearla, qué permisos pedir y dónde pegar cada dato.

**Principio:** Gonzalo crea cada app con su cuenta (solo él puede hacerlo:
son sus cuentas y sus verificaciones). Mole prepara los pasos, pero no crea
cuentas en su nombre ni pasa verificaciones por él.

**Dónde pegar los datos:** en `.env.local` (local) y en el dashboard de
Vercel → Settings → Environment Variables (producción). Nunca en el código.
Después de cambiar variables en Vercel, hay que redeplegar.

> Los nombres de permisos/scopes cambian con el tiempo: si el portal muestra
> un nombre distinto al de aquí, usa el equivalente actual y anota el cambio.
> Los enlaces y pasos se verificaron contra la documentación pública de cada
> plataforma en diciembre de 2026.

## Tabla de estados de revisión/aprobación

Algunas plataformas permiten publicar de inmediato en modo desarrollo y
otras exigen una revisión antes de publicar en cuentas que no sean la del
desarrollador. Esta tabla resume el estado esperado; el detalle está en la
sección de cada plataforma.

| Plataforma | ¿Se puede probar sin revisión? | ¿Qué exige revisión? | Tiempo típico de revisión |
|---|---|---|---|
| Meta (Instagram/Facebook) | Sí, con cuentas de prueba / la propia cuenta | Publicar en cuentas de las marcas y permisos como `instagram_content_publish` | Días a semanas; puede pedir verificación de empresa |
| TikTok | Sí, solo borradores/subidas en modo sandbox | **Content Posting API** (publicar directo) | Semanas; es la aprobación más lenta del proyecto |
| YouTube (Google Cloud) | Sí, con la cuenta propia | Publicar con `youtube.upload` (scope sensible, verificación OAuth de Google) | Días a semanas si pide verificación |
| X | Sí, de inmediato | Nada en tier gratuito, pero los límites son muy bajos | No aplica (acceso inmediato) |
| LinkedIn | Sí, con la cuenta propia | Publicar como organización / `w_member_social` | Días a semanas |
| Google Ads / GA4 | Sí, con la cuenta propia | Acceso a la cuenta de anuncios (cliente 854-353-3447) | No aplica si ya tienes acceso |

## 1. Meta: Instagram + Facebook

**Portal:** [developers.facebook.com](https://developers.facebook.com)
(una sola app de Meta cubre Instagram y Facebook).

### Pasos

1. Entra con la cuenta de Facebook vinculada a las páginas de las marcas.
2. **Mis apps → Crear app.** Tipo: *Otro* (u *Empresa* si vas a pedir
   verificación de empresa). Nombre sugerido: `Social Hub`.
3. En el panel de la app, añade los productos:
   - **Instagram** (API de Instagram con inicio de sesión de Facebook).
   - **Inicio de sesión con Facebook** (para conectar las páginas).
4. Configura la **URI de redirección de OAuth** con la URL de la app:
   - Local: `http://localhost:3000/api/oauth/instagram/callback` y `http://localhost:3000/api/oauth/facebook/callback`
   - Producción: `https://social-hub.vercel.app/api/oauth/instagram/callback` y `https://social-hub.vercel.app/api/oauth/facebook/callback`
   - La página `/configuracion` de la app muestra las URLs exactas de tu dominio para copiarlas.
5. Copia el **ID de app** y el **secreto de app** (App secret → Mostrar).

### Permisos (scopes) a solicitar

| Permiso | Para qué |
|---|---|
| `instagram_basic` | Leer el perfil y medios de Instagram |
| `instagram_content_publish` | Publicar en Instagram (reels, posts, carruseles) |
| `instagram_manage_insights` | Métricas de Instagram |
| `pages_show_list` | Listar las páginas de Facebook |
| `pages_read_engagement` | Leer engagement de las páginas |
| `pages_manage_posts` | Publicar en Facebook |
| `pages_messaging` | Leer y responder el inbox de Facebook/Instagram |

### Dónde pegar

```bash
META_APP_ID=<ID de app>
META_APP_SECRET=<secreto de app>
```

### Revisión

- En modo desarrollo solo la cuenta que creó la app (y cuentas de prueba)
  puede conectar. Para que las cuentas de las marcas publiquen, Meta pide
  **revisión de la app** para los permisos de publicación
  (`instagram_content_publish`, `pages_manage_posts`): hay que explicar el
  uso, subir un video del flujo y, a veces, **verificar la empresa**
  (PropMatch SA de CV tiene documentación legal; ndg studio opera como
  agencia).
- Las **historias de Instagram no se pueden publicar por API** con
  contenido automático: en v1 de Social Hub las historias son manuales.
  Ver `docs/LIMITES.md`.

## 2. TikTok

**Portal:** [developers.tiktok.com](https://developers.tiktok.com)
(TikTok for Developers).

### Pasos

1. Entra con la cuenta de TikTok de la marca (o la cuenta personal de
   Gonzalo) y crea una app. Nombre sugerido: `Social Hub`.
2. En **Manage app**, configura la **Redirect URI**:
   - Local: `http://localhost:3000/api/oauth/tiktok/callback`
   - Producción: `https://social-hub.vercel.app/api/oauth/tiktok/callback`
3. Copia el **Client key** y el **Client secret**.

### Permisos (scopes) a solicitar

| Permiso | Para qué |
|---|---|
| `user.info.basic` | Leer perfil de TikTok |
| `video.list` | Listar videos publicados (métricas) |
| `video.upload` | Subir videos (Content Posting API) |

### Dónde pegar

```bash
TIKTOK_CLIENT_KEY=<Client key>
TIKTOK_CLIENT_SECRET=<Client secret>
```

### Revisión — la más lenta del proyecto

- Subir videos en modo borrador funciona en desarrollo, pero **publicar
  directo exige la Content Posting API**, que TikTok aprueba por
  solicitud: hay que justificar el caso de uso, y la aprobación puede
  tardar **semanas**. Mientras no esté aprobada, los posts de TikTok
  quedan como borradores para subirlos manualmente desde la app de TikTok.
- TikTok también revisa que la app cumpla sus políticas de contenido
  antes de dar acceso de producción.

## 3. Google Cloud: YouTube (y Google Ads / GA4)

**Portal:** [Google Cloud Console](https://console.cloud.google.com)
(un solo proyecto de Google Cloud cubre YouTube, Google Ads y GA4).

### Pasos

1. Crea un proyecto (nombre sugerido: `social-hub`).
2. En **APIs y servicios → Biblioteca**, habilita:
   - **YouTube Data API v3** (laboratorio de YouTube y publicación).
   - **Google Ads API** (analítica de anuncios; cliente 854-353-3447).
   - **Google Analytics Data API** (métricas de GA4).
3. En **APIs y servicios → Credenciales → Crear credenciales → ID de
   cliente de OAuth**, tipo *Aplicación web*. Añade las URIs de
   redirección:
   - Local: `http://localhost:3000/api/oauth/youtube/callback`
   - Producción: `https://social-hub.vercel.app/api/oauth/youtube/callback`
4. Copia el **ID de cliente** y el **secreto de cliente**.
5. En la **pantalla de consentimiento de OAuth**, añade a Gonzalo como
   usuario de prueba mientras la app esté en modo "Pruebas".

### Permisos (scopes) a solicitar

| Permiso | Para qué |
|---|---|
| `https://www.googleapis.com/auth/youtube.readonly` | Leer videos, métricas y canales |
| `https://www.googleapis.com/auth/youtube.upload` | Subir videos / shorts |
| `https://www.googleapis.com/auth/adwords` | Leer Google Ads (o el scope de la Ads API) |
| `https://www.googleapis.com/auth/analytics.readonly` | Leer GA4 |

### Dónde pegar

```bash
YOUTUBE_CLIENT_ID=<ID de cliente OAuth>
YOUTUBE_CLIENT_SECRET=<secreto de cliente>
GOOGLE_ADS_DEVELOPER_TOKEN=<token de desarrollador de Google Ads>
GOOGLE_ADS_CLIENT_ID=<ID de cliente OAuth para Ads>
GOOGLE_ADS_CLIENT_SECRET=<secreto OAuth para Ads>
GOOGLE_ADS_REFRESH_TOKEN=<refresh token con acceso a la cuenta>
GOOGLE_ADS_CUSTOMER_ID=854-353-3447
GA4_PROPERTY_ID=<ID de la propiedad de GA4>
GA4_SERVICE_ACCOUNT_JSON=<JSON de la cuenta de servicio con acceso a GA4>
```

> El `GOOGLE_ADS_REFRESH_TOKEN` se obtiene con el flujo OAuth de Google
> Ads (hay que autorizar la cuenta de anuncios una vez). Sin él, la Ads
> API no devuelve datos aunque el resto esté configurado.

### Revisión y cuota

- `youtube.upload` es un **scope sensible**: Google puede pedir
  **verificación OAuth** de la app antes de permitir su uso en cuentas
  que no sean de prueba. La verificación tarda días a semanas y puede
  pedir un video del flujo y una política de privacidad.
- **Cuota de YouTube Data API v3: 10,000 unidades al día** por proyecto.
  Una búsqueda cuesta 100 unidades y leer un video 1 unidad: con 10,000
  unidades caben ~100 búsquedas al día si no se hace nada más. El
  laboratorio de YouTube debe espaciar sus llamadas (ver `docs/LIMITES.md`).

## 4. X (Twitter)

**Portal:** [developer.x.com](https://developer.x.com) (X Developer Portal).

### Pasos

1. Entra con la cuenta de X de la marca y crea un **proyecto** y una **app**.
   Nombre sugerido: `Social Hub`.
2. En la configuración de la app, activa **OAuth 2.0** y pon la
   **Callback URI**:
   - Local: `http://localhost:3000/api/oauth/x/callback`
   - Producción: `https://social-hub.vercel.app/api/oauth/x/callback`
3. Copia el **Client ID** y el **Client Secret**.

### Permisos (scopes) a solicitar

| Permiso | Para qué |
|---|---|
| `tweet.read` | Leer tweets y métricas |
| `tweet.write` | Publicar tweets |
| `users.read` | Leer perfil |
| `offline.access` | Refresh token (no pedir login cada vez) |

### Dónde pegar

```bash
X_CLIENT_ID=<Client ID>
X_CLIENT_SECRET=<Client Secret>
```

### Límites del tier gratuito

- El acceso es **inmediato, sin revisión**, pero el tier gratuito de X es
  el más limitado de todas las plataformas: pocos posts al mes y pocas
  lecturas (ver `docs/LIMITES.md`). Para publicar a diario en X hay que
  valorar el tier básico de pago; en v1 se publica dentro del límite
  gratuito y el resto queda en borrador.

## 5. LinkedIn

**Portal:** [LinkedIn Developers](https://www.linkedin.com/developers/apps).

### Pasos

1. Crea una app (nombre sugerido: `Social Hub`). LinkedIn pide asociar
   una **página de empresa** (la de ndg studio o PropMatch) para publicar
   como organización.
2. En **Auth**, configura la **Redirect URL**:
   - Local: `http://localhost:3000/api/oauth/linkedin/callback`
   - Producción: `https://social-hub.vercel.app/api/oauth/linkedin/callback`
3. En **Products**, solicita acceso a:
   - **Share on LinkedIn** (publicar como miembro).
   - **Marketing Developer Platform** (publicar como organización y leer
     métricas; requiere revisión).
4. Copia el **Client ID** y el **Client Secret**.

### Permisos (scopes) a solicitar

| Permiso | Para qué |
|---|---|
| `openid`, `profile` | Identidad del usuario |
| `w_member_social` | Publicar como miembro |
| `r_organization_social` | Leer métricas de la organización |
| `w_organization_social` | Publicar como organización |

### Dónde pegar

```bash
LINKEDIN_CLIENT_ID=<Client ID>
LINKEDIN_CLIENT_SECRET=<Client Secret>
```

### Revisión

- Publicar como organización exige la **Marketing Developer Platform**,
  que LinkedIn aprueba tras revisar el caso de uso (días a semanas).
  Mientras tanto, publicar como miembro (`w_member_social`) funciona con
  la cuenta personal de Gonzalo.

## Checklist de conexión por marca

Para cada marca, marca qué cuentas ya están conectadas (en la UI de Social
Hub → Cuentas):

| Marca | Instagram | Facebook | TikTok | YouTube | X | LinkedIn |
|---|---|---|---|---|---|---|
| ndg studio | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| PropMatch | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Finple | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Gonzalo Acuña | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |

**Orden recomendado** (de más rápido a más lento en aprobación): X →
YouTube (lectura) → Meta → LinkedIn → TikTok (Content Posting API al final,
porque es la que más tarda).
