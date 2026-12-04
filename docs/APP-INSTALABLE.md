# Social Hub como app (teléfono y computadora)

Social Hub es una app web instalable (PWA): se instala desde el navegador,
sin tiendas de apps y sin costo, y abre en su propia ventana con su ícono.
Es la misma app de Vercel: lo que hagas en el teléfono se ve en la
computadora y al revés.

## Instalar

Primero entra a la app y inicia sesión (la instalación usa tu sesión).

| Dónde | Cómo |
|---|---|
| Android (Chrome) | Botón **Instalar app** abajo a la derecha, o menú ⋮ → **Instalar app** |
| iPhone / iPad (Safari) | Botón **Compartir** → **Agregar a pantalla de inicio** → Agregar |
| Computadora (Chrome / Edge) | Botón **Instalar app**, o el ícono de instalar en la barra de direcciones |

En iPhone no aparece el botón "Instalar app" porque Safari no lo permite;
se instala solo desde Compartir. Después del primer ingreso, la sesión dura
12 horas; al vencer, la app te pide la contraseña otra vez.

Atajos (mantén presionado el ícono en Android o clic derecho en
computadora): **Cola**, **Inbox** y **Cuentas**.

## Qué guarda en el teléfono

Muy poco, a propósito (`public/sw.js`):

- Se guardan: el ícono, el manifiesto, la página "Sin conexión" y los
  archivos estáticos con versión de Next.js (`/_next/static/`).
- **Nunca** se guardan: la API (`/api/*`), tus marcas, borradores, inbox,
  métricas ni tokens. Las páginas siempre se piden a internet.
- Sin internet ves la página "Sin conexión". No se guarda ni se envía nada
  mientras tanto.

## Archivos

| Archivo | Para qué |
|---|---|
| `public/manifest.webmanifest` | Nombre, colores, íconos, `display: standalone`, `start_url: /` |
| `public/icons/icon-192.png`, `icon-512.png` | Íconos normales |
| `public/icons/icon-maskable-192.png`, `icon-maskable-512.png` | Íconos para Android (se recortan en círculo o gota) |
| `public/apple-touch-icon.png` | Ícono de iPhone/iPad (180×180) |
| `public/icons/icon.svg` | Fuente vectorial del ícono |
| `public/sw.js` | Service worker (solo cascarón estático) |
| `public/offline.html` | Página sin conexión |
| `components/PwaInstall.tsx` | Registra el service worker y muestra "Instalar app" |
| `app/layout.tsx` | Metadatos: manifiesto, íconos, color del tema, modo app en iOS |

Los PNG se generaron desde el SVG con Chrome sin interfaz (Playwright). Para
cambiar el diseño, edita `icons/icon.svg` y vuelve a exportar los tamaños de
la tabla.

## Requisito pendiente en el middleware

Hoy el middleware pide sesión para todo, incluso para `sw.js`, el
manifiesto y los íconos. Con sesión iniciada funciona (el navegador manda la
cookie), pero:

- en la pantalla de `/login` los íconos no cargan, y
- si la sesión venció, el navegador no puede revisar si hay versión nueva
  del service worker hasta que vuelvas a entrar.

Arreglo (lo hace quien mantiene `middleware.ts`): excluir del `matcher` los
archivos públicos de la PWA, que no tienen datos:

```ts
matcher: [
  "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|apple-touch-icon.png|icons/).*)",
],
```

## Probar

1. `npm run build && npm start`, entra a `http://localhost:3000` e inicia
   sesión.
2. Chrome DevTools → **Application** → Manifest: sin errores; Service
   Workers: `sw.js` activo.
3. Network → Offline y recarga: aparece "Sin conexión".
4. Lighthouse → categoría PWA / instalable.
