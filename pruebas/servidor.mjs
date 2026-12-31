// sirve app/public con datos guardados, sin internet: para ver la app sin Cloudflare. Solo: node pruebas/servidor.mjs 8080
import fs from "fs"; import http from "http"; import path from "path"; import { pathToFileURL } from "url";
const TIPO = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", webp: "image/webp", woff2: "font/woff2", webmanifest: "application/manifest+json" };
// La pagina cree que es siempre un minuto despues de la revision guardada: asi se ve igual cualquier dia que se pruebe
const GUARDADO = JSON.parse(fs.readFileSync("pruebas/datos/estado.json", "utf8")); export const AHORA = Date.parse(GUARDADO.hora) + 6e4;
const RELOJ = `<script>{ const D = Date, s = ${AHORA} - D.now(); window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + s); } static now() { return D.now() + s; } }; }</script>`;
// `extra`: respuestas propias de una prueba, por ruta
export function servir(puerto = 0, extra = {}) {
  const base = path.resolve("app/public");
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x"), da = (c, t, b) => { r.writeHead(c, { "Content-Type": t }); r.end(b); };
    if (extra[u.pathname]) return da(200, TIPO.json, JSON.stringify(extra[u.pathname]));
    if (u.pathname === "/api/estado") return da(200, TIPO.json, JSON.stringify(GUARDADO));
    if (u.pathname === "/api/calles" || u.pathname === "/api/historial") return da(200, TIPO.json, "[]");
    if (u.pathname.startsWith("/api/")) return da(q.method === "POST" ? 200 : 404, TIPO.json, "{}");
    const f = path.join(base, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname));
    if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return da(404, "text/plain", "no existe");
    if (f.endsWith("index.html")) return da(200, TIPO.html, fs.readFileSync(f, "utf8").replace("<head>", "<head>" + RELOJ));
    da(200, TIPO[f.split(".").pop()] || "application/octet-stream", fs.readFileSync(f));
  });
  return new Promise((ok) => s.listen(puerto, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${s.address().port}/`, cerrar: () => { s.closeAllConnections(); s.close(); } })));
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log("app en", (await servir(+process.argv[2] || 8080)).url);
