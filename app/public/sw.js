// Recibe los avisos aunque la app este cerrada.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil((async () => {
    // calles inundadas: la comparacion con los lugares guardados se hace aqui, en el dispositivo
    if (d.calles) try {
      const l = await (await (await caches.open("sitios")).match("/sitios")).json(), s = l.map((x) => ({ n: x.n, c: d.calles.filter((q) => x.c.includes(q.id)) })).filter((x) => x.c.length);
      if (s.length) {
        const c = s[0].c[0], n = s.map((x) => x.n), H = { 1: "hasta el tobillo", 2: "hasta la rodilla", 3: "sobre la rodilla" };
        d.titulo = `Calle inundada cerca de ${n.length < 2 ? n[0] : `${n.slice(0, -1).join(", ")} y ${n.at(-1)}`}`;
        d.texto = `${c.n}${c.d ? `, ${c.d}` : ""}. Agua ${H[c.h]}.${d.calles.length > 1 ? ` Hay ${d.calles.length} calles inundadas en total.` : ""}`; d.calle = c.id;
      }
    } catch {}
    if (d.calles) d.calle ||= d.calles.length === 1 ? d.calles[0].id : "";
    await self.registration.showNotification(d.titulo || "Alerta Tormentas", {
      body: d.texto || "Toca para ver el satélite.",
      icon: "/icono-192.png",
      badge: "/insignia.png",
      tag: (d.pregunta ? "pregunta-" : d.calles ? "calles-" : "tormenta-") + (d.lugar || ""),
      renotify: true,
      vibrate: d.nivel >= 3 ? [120, 60, 120, 60, 700, 150, 700] : [250, 120, 250],
      actions: d.pregunta ? [{ action: "1", title: "Sí" }, { action: "0", title: "No" }] : [],
      data: { lugar: d.lugar, pregunta: d.pregunta, yo: d.yo, calle: d.calle, panel: d.panel },
    });
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage(d.pregunta ? { pregunta: d.pregunta } : { aviso: d });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const q = e.notification.data || {};
  // Android y computadora: se responde sin abrir la app
  if (q.pregunta && (e.action === "0" || e.action === "1")) {
    e.waitUntil(fetch("/api/reporte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lugar: q.pregunta, v: +e.action, yo: q.yo, origen: "aviso" }) }).catch(() => {}));
    return;
  }
  const url = `/?lugar=${encodeURIComponent(q.lugar || "")}${q.pregunta ? "&pregunta=1" : ""}${q.calle != null ? `&calle=${encodeURIComponent(q.calle)}` : ""}${q.panel ? "&panel=1" : ""}`;
  e.waitUntil((async () => {
    if (q.pregunta) await caches.open("tocada").then((c) => c.put("/tocada", new Response(JSON.stringify({ k: q.pregunta, t: Date.now() })))).catch(() => {});
    for (const c of await self.clients.matchAll({ type: "window" })) {
      c.postMessage({ abrir: q.lugar, pregunta: q.pregunta, calle: q.calle, panel: q.panel, tocada: true });
      const v = await c.focus().catch(() => c);
      // el iPhone puede tener en memoria una pagina vieja o dormida: para la pregunta se carga de nuevo
      if (q.pregunta) await (v || c).navigate(url).catch(() => {});
      return;
    }
    return self.clients.openWindow(url);
  })());
});
