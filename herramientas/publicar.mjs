/* Publica la app en Cloudflare y comprueba que quedo bien. Lo usa GitHub (.github/workflows/publicar.yml) despues de las pruebas.
     node herramientas/publicar.mjs               publica esta version; si la comprobacion falla, vuelve a poner la version estable
     node herramientas/publicar.mjs --comprobar   solo compara lo publicado con esta carpeta y revisa que el servidor responda
     node herramientas/publicar.mjs --avisar bien|pruebas|publicar "que cambio"   notificacion solo para el dueño (necesita CLAVE_VIGIA)
   En GitHub usa los secretos CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID. En una computadora usa la sesion de `wrangler login`. */
import { execFile, execFileSync } from "child_process"; import fs from "fs"; import os from "os"; import path from "path"; import { pathToFileURL } from "url";

export const SERVIDOR = "https://alerta-tormentas.eloro-ec.workers.dev", PAGINAS = { tormentasproyeccion: "https://tormentasproyeccion.pages.dev", tormentaseloro: "https://tormentaseloro.pages.dev" };
const raiz = path.resolve(import.meta.dirname, ".."), ms = (t) => new Promise((r) => setTimeout(r, t));
const wrangler = [process.env.MODULOS, path.join(raiz, ".herramientas"), raiz].filter(Boolean).map((d) => path.resolve(d, "node_modules/wrangler/bin/wrangler.js")).find((f) => fs.existsSync(f)) || "";
const orden = (args, cwd) => new Promise((ok, no) => execFile(process.execPath, [wrangler, ...args], { cwd, timeout: 240000, maxBuffer: 1e7, env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CI: "1" } },
  (e, sale, mal) => (e ? no(new Error(`wrangler ${args.slice(0, 3).join(" ")}: ${(mal + sale).trim().slice(-900)}`)) : ok(sale))));
const archivos = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => path.relative(d, path.join(x.parentPath, x.name)).replaceAll("\\", "/"));

// sube el servidor y las dos paginas desde `carpeta` (la del proyecto o la de otra version)
async function subir(carpeta, tablas) {
  const app = path.join(carpeta, "app"), enlace = path.join(app, "enlace"), dist = fs.mkdtempSync(path.join(os.tmpdir(), "paginas-"));
  if (tablas) { await orden(["d1", "execute", "alerta-reportes", "--remote", "--yes", "--file", "reportes.sql"], app); console.log("tablas al día"); }
  console.log("servidor:", (await orden(["deploy"], app)).match(/Version ID: (\S+)/)?.[1] || "publicado");
  fs.cpSync(path.join(app, "public"), dist, { recursive: true });
  for (const f of ["_worker.js", "_routes.json"]) fs.copyFileSync(path.join(enlace, f), path.join(dist, f));
  await Promise.all(Object.keys(PAGINAS).map(async (p) => { await orden(["pages", "deploy", dist, "--project-name", p, "--branch", "main", "--commit-dirty=true"], enlace); console.log("página:", p); }));
  fs.rmSync(dist, { recursive: true, force: true });
}
// lo publicado debe ser igual a la carpeta y el servidor debe contestar; Cloudflare tarda unos segundos en repartir la version nueva
export async function comprobar(carpeta, intentos = 12) {
  const d = path.join(carpeta, "app/public"), l = archivos(d).filter((f) => !f.startsWith("_")); let mal = [];
  const baja = (u) => fetch(u, { signal: AbortSignal.timeout(20000), headers: { "Cache-Control": "no-cache" } });
  for (let i = 0; i < intentos; i++) {
    if (i) await ms(5000);
    mal = (await Promise.all([SERVIDOR, ...Object.values(PAGINAS)].flatMap((u) => [
      ...l.map(async (f) => { try { const r = await baja(`${u}/${f === "index.html" ? "" : f}?v=${Date.now()}`); return r.ok && Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(path.join(d, f))) ? null : `${u}/${f}`; } catch { return `${u}/${f}`; } }),
      baja(`${u}/api/estado`).then(async (r) => (r.ok && Object.keys((await r.json()).lugares || {}).length ? null : `${u}/api/estado: ${r.status}`)).catch((e) => `${u}/api/estado: ${e.message}`),
    ]))).filter(Boolean);
    if (!mal.length) return [];
  }
  return mal;
}
async function avisar(como, que = "") {
  const c = que.split("\n")[0].trim().slice(0, 160), t = {
    bien: ["Se publicó un cambio en la app", `Pasó todas las pruebas. ${c}`, 0],
    pruebas: ["Un cambio no pasó las pruebas", `No se publicó y la app sigue igual que antes. ${c}`, 2],
    publicar: ["Un cambio no se pudo publicar", `La app sigue con la versión anterior. ${c}`, 2],
  }[como];
  const r = await fetch(SERVIDOR + "/api/vigia/dueno", { method: "POST", signal: AbortSignal.timeout(20000), headers: { Authorization: "Bearer " + process.env.CLAVE_VIGIA, "Content-Type": "application/json" }, body: JSON.stringify({ titulo: t[0], texto: t[1], nivel: t[2] }) });
  console.log("aviso al dueño:", r.status);
}

async function principal() {
  const [que, a, b] = process.argv.slice(2), git = (...x) => execFileSync("git", x, { cwd: raiz, encoding: "utf8" }).trim();
  if (que === "--avisar") return avisar(a, b);
  if (que === "--comprobar") { const mal = await comprobar(raiz, 1); console.log(mal.length ? "DISTINTO:\n  " + mal.slice(0, 20).join("\n  ") : "IGUAL EN LOS TRES"); process.exitCode = mal.length ? 1 : 0; return; }
  if (!wrangler) throw new Error("falta wrangler: npm install --no-save wrangler@4.177.0");
  if (process.env.GITHUB_ACTIONS && !process.env.CLOUDFLARE_API_TOKEN) throw new Error("falta el permiso de Cloudflare: guarda CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID en los secretos de GitHub (mira «Permisos» en AGENTS.md)");
  const distinta = (r) => { try { git("diff", "--quiet", "origin/estable", "HEAD", "--", r); return false; } catch { return true; } };
  let error = "";
  try { await subir(raiz, distinta("app/reportes.sql")); const mal = await comprobar(raiz); if (mal.length) error = "no quedó igual o no responde: " + mal.slice(0, 6).join(", "); } catch (e) { error = e.message; }
  if (!error) return console.log("PUBLICADO");
  console.error("FALLÓ:", error, "\nSe vuelve a poner la versión estable.");
  const vieja = fs.mkdtempSync(path.join(os.tmpdir(), "estable-"));
  git("worktree", "add", "--detach", vieja, "origin/estable");
  try { await subir(vieja); const mal = await comprobar(vieja); console.error(mal.length ? "La versión estable tampoco quedó bien: " + mal.slice(0, 6).join(", ") : "Quedó otra vez la versión estable."); } finally { git("worktree", "remove", "--force", vieja); }
  process.exitCode = 1;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) principal().catch((e) => { console.error("FALLÓ:", e.message); process.exitCode = 1; });
