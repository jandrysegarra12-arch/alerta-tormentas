// telefonos sin graficos 3D: la app abre igual, dice que no hay mapa y todo lo demas funciona. Con carpeta guarda capturas
import fs from "fs"; import { servir } from "./servidor.mjs"; import { navegador } from "./navegador.mjs";
const S = process.argv[2], b = await navegador("--disable-3d-apis"), { url: U, cerrar } = await servir(); let mal = 0; const ok = (n, c, x) => { mal += !c; console.log(c ? "BIEN" : "MAL ", n, c ? "" : JSON.stringify(x)?.slice(0, 700)); };
const g = await b.newPage(), errores = []; await g.setViewport({ width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); g.on("pageerror", (e) => errores.push(e.message.slice(0, 200)));
await g.evaluateOnNewDocument(() => { for (const [k, v] of Object.entries({ lugares: "machala,santa-rosa", lugar: "santa-rosa", luego: Date.now(), luegoUbi: Date.now() })) localStorage.setItem(k, v); });
await g.goto(U); const abrio = await g.waitForFunction(() => typeof estado !== "undefined" && estado && !document.getElementById("entrada"), { timeout: 15000 }).then(() => true, () => false);
ok("la app abre", abrio, errores);
if (abrio) {
  const r = await g.evaluate(async () => { const q = (i) => document.getElementById(i), ve = (i) => q(i) && getComputedStyle(q(i)).display !== "none", e = (t) => new Promise((s) => setTimeout(s, t));
    const x = { hay: hayMapa, dice: q("mapa").innerText, control: ve("control"), titular: q("titular").textContent, ciudad: q("ciudad").textContent };
    elegir("machala"); await e(300); x.otra = q("ciudad").textContent; aqui = { la: -3.26, lo: -79.96 }; pintarYo(); pintarPanel(); verVista("Pronostico"); await e(200); x.dias = document.querySelectorAll(".dia").length; verVista("Inundaciones"); await e(400); x.inunda = q("vInundaciones").innerText.length; verVista("Ahora"); return x; });
  ok("sin mapa: lo dice y quita sus controles", r.hay === false && /no puede mostrar el mapa/.test(r.dice) && !r.control, r);
  ok("ciudad, pronóstico e inundaciones funcionan", r.titular.length > 5 && r.ciudad === "Santa Rosa" && r.otra === "Machala" && r.dias >= 3 && r.inunda > 100, r); ok("sin errores", !errores.length, errores);
}
if (S) { fs.mkdirSync(S, { recursive: true }); await g.screenshot({ path: `${S}/sinmapa.png` }); }
await b.close(); cerrar(); console.log("total mal", mal); process.exit(mal ? 1 : 0);
