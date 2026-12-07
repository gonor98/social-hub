// Service worker de Social Hub: guarda el "cascarón" estático para que la app
// instalada abra rápido y muestre una página clara sin conexión, y muestra los
// avisos push de borradores esperando aprobación.
//
// Nunca guarda /api/* (datos, tokens, borradores), ni páginas con datos, ni
// nada de otro dominio. Las páginas siempre se piden a la red; solo si no hay
// red se muestra /offline.html.

const VERSION = "social-hub-v1";
const SHELL = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/offline.html"
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // nada de otros dominios
  if (url.pathname.startsWith("/api/")) return; // nunca la API

  // Páginas: siempre a la red; sin red, la página de "sin conexión".
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html").then((r) => r || Response.error()))
    );
    return;
  }

  // Archivos estáticos con nombre versionado: primero la caché.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
  // Todo lo demás pasa directo a la red, sin caché.
});

// --- Avisos push -----------------------------------------------------------
// El servidor manda un JSON corto { title, body, url, tag } sin datos
// sensibles (marca y cuántos borradores). Siempre se muestra una notificación:
// los navegadores (iPhone sobre todo) exigen que cada push se vea.

/** Solo rutas internas ("/cola"): nunca "//otro-sitio" ni URLs completas. */
function safeTarget(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/cola";
  }
  return value;
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Social Hub";
  const options = {
    body: typeof data.body === "string" && data.body ? data.body : "Hay borradores esperando tu visto bueno.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: typeof data.tag === "string" && data.tag ? data.tag : "borradores",
    renotify: true,
    data: { url: safeTarget(data.url) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = safeTarget(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        // Ya hay una ventana de la app: se enfoca y se lleva a la cola.
        const focused = "focus" in client ? await client.focus() : client;
        if (focused && "navigate" in focused) {
          try {
            await focused.navigate(target);
            return undefined;
          } catch (e) {
            // cae a abrir una ventana nueva
          }
        }
        return self.clients.openWindow(target);
      }
      return self.clients.openWindow(target);
    })
  );
});
