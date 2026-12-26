// Recibe los avisos aunque la app este cerrada.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil((async () => {
    await self.registration.showNotification(d.titulo || "Alerta Tormentas", {
      body: d.texto || "Toca para ver el satélite.",
      icon: "/icono-192.png",
      badge: "/insignia.png",
      tag: "tormenta-" + (d.lugar || ""),
      renotify: true,
      vibrate: d.nivel >= 3 ? [120, 60, 120, 60, 700, 150, 700] : [250, 120, 250],
      data: { lugar: d.lugar },
    });
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ aviso: d });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = "/?lugar=" + encodeURIComponent(e.notification.data?.lugar || "");
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: "window" })) {
      c.postMessage({ abrir: e.notification.data?.lugar });
      return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
