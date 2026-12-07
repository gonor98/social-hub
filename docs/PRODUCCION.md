# Producción: cómo está montado Social Hub

Estado al 6-dic-2026. Todo en planes gratis ($0). Aquí no hay llaves ni
correos: solo dónde vive cada cosa y cómo cambiarla.

## Dónde vive

| Pieza | Dónde | Notas |
|---|---|---|
| App | Vercel, proyecto `social-hub` (equipo `gonor98s-projects`) | Se publica sola al subir a `main`. URL: https://social-hub-omega-jade.vercel.app |
| Base de datos | Supabase, proyecto `ndg-studio-leads` | Esquema propio `social_hub` y rol propio `social_hub_app`. No toca las tablas de leads (`public`). |
| Tablas | `db/schema.sql` | Se aplican solas antes de cada build (`npm run vercel-build`). Es idempotente. |
| Cola de publicación | Supabase `pg_cron`, trabajo `social-hub-cola` | Cada 5 minutos llama `POST /api/queue/run` con `CRON_SECRET`. Solo publica lo que una persona ya aprobó. |
| Autopiloto diario | Supabase `pg_cron`, trabajo `social-hub-autopiloto` | Cada día 6:00 (CDMX) llama `POST /api/cron/autopilot` por marca. Solo deja borradores. No hace nada sin IA configurada, y se frena si una marca ya tiene 10 borradores de IA sin revisar. |
| Avisos push | Web Push con llaves VAPID propias (sin servicios de terceros) | En `/cola`, "Avisarme en este dispositivo". Avisa a owner y aprobador cuando un agente o el cron dejan borradores: un aviso por marca cada 30 minutos. En iPhone hay que instalar la app en la pantalla de inicio. |
| Correo de entrada | Resend por SMTP, llave `social-hub-login` (solo envío) | Ver límite abajo. |
| Agentes (MCP) | `https://social-hub-omega-jade.vercel.app/api/mcp` | `Authorization: Bearer <MCP_TOKEN>`. Solo leen y dejan borradores. |

Por qué una base compartida: la cuenta de Supabase ya tiene sus dos proyectos
gratis activos. El esquema y el rol separados aíslan los datos; el rol
`social_hub_app` no tiene permisos sobre las tablas de leads. Para mudarla a
su propio proyecto basta con cambiar `DATABASE_URL` y volver a desplegar.

## Variables en Vercel (solo Production)

`DATABASE_URL`, `DATABASE_CA_CERT` (certificado público de Supabase),
`SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, `MCP_TOKEN`,
`NEXT_PUBLIC_APP_URL`, `OWNER_EMAILS`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, `SMTP_FROM`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
`GOOGLE_ADS_CUSTOMER_ID`.

- `MCP_TOKEN` se puede ver en Vercel (Settings → Environment Variables) para
  pegarlo en un conector. Las demás llaves son de tipo "sensitive": no se
  pueden leer, solo reemplazar.
- No hay `OWNER_PASSWORD`: se entra con enlace por correo (o con Google cuando
  se configure).

## Límite actual del correo

Resend, sin dominio verificado, solo entrega al correo de la cuenta dueña de
Resend. Hoy el enlace de entrada le llega solo a esa persona. Mientras tanto, un owner puede crear en `/equipo` un enlace de entrada de un
solo uso para cualquier persona de la lista y mandárselo por WhatsApp. Para que
el correo le llegue a todo el equipo hay dos caminos, los dos gratis:

1. Verificar un dominio en Resend (3 registros DNS en GoDaddy) y cambiar
   `SMTP_FROM` a una dirección de ese dominio.
2. Encender "Entrar con Google" (pasos en `/configuracion`).

## Rotar una llave

1. Vercel → proyecto `social-hub` → Settings → Environment Variables → editar.
2. Redeploy.
3. Si fue `CRON_SECRET`, actualizarla también en Supabase (SQL editor):
   `select vault.update_secret((select id from vault.secrets where name = 'social_hub_cron_secret'), '<nuevo valor>');`
4. Si fue la clave de la base: `alter role social_hub_app password '<nueva>';`
   y actualizar `DATABASE_URL`.

Las llaves se generaron al azar el 6-dic-2026 y pasaron una vez por la sesión
de Claude que hizo el montaje. Si eso te incomoda, rótalas con los pasos de
arriba.

## Seguridad: auditoría del 7-dic-2026

Una revisión independiente del código en producción encontró una falla alta
(un aprobador de una marca podía cambiar el perfil de otra) y varias menores.
Se arreglaron el mismo día; las pruebas están en `tests/auditoria-seguridad.test.ts`
y `tests/safe-fetch.test.ts`. Cambios que se notan:

- Quien entra por primera vez y no es owner empieza como **lector**. Un owner
  le da rol y marcas en `/equipo`.
- Un owner no puede crearse un enlace de entrada a sí mismo, y `/equipo`
  muestra quién le creó el último enlace a cada persona.
- Máximo 5 enlaces de entrada por correo por hora.
- Los medios de un post deben ser `https` públicos y de la misma marca.

Pendiente, sin arreglar todavía:

- Un medio alojado fuera puede cambiar después de aprobado (en Instagram y
  Facebook la red lo descarga por su cuenta). La solución es guardar una copia
  propia del archivo; hay que decidir dónde (por ejemplo Supabase Storage).
- Cerrar sesión no invalida una cookie robada: sigue sirviendo hasta 12 horas.
- El ID de cliente de Google Ads ya no está en el código, pero sigue en el
  historial de git del repo público.
- No se ha corrido un escaneo dinámico (HawkScan necesita `HAWK_API_KEY`).

## Revisar que el cron corre

En Supabase (SQL editor):

```sql
select jobname, schedule, active from cron.job;
select status_code, created from net._http_response order by created desc limit 5;
```

`200` = corrió bien. `401` = `CRON_SECRET` no coincide con el de Vercel.

## Lo que falta y solo puede hacer una persona

- Crear la app de Meta (Instagram y Facebook) y pegar `META_APP_ID` y
  `META_APP_SECRET`. Luego conectar las cuentas en `/cuentas`.
- Una llave gratis de Gemini (`GEMINI_API_KEY`) para que el autopiloto redacte
  con IA. Sin ella usa plantillas.
- Dominio en Resend o cliente de Google, para que entre todo el equipo.
- Vercel Hobby es para uso no comercial y su cron es diario (por eso el cron
  vive en Supabase). Si esto crece, mudar la app a Oracle Always Free.
