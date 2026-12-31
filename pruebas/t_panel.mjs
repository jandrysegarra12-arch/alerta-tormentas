// panel del dueño en un navegador de verdad: se abre al tocar el aviso, no se sale de la pantalla y copia la instruccion para Gemini
// Para guardar capturas: node pruebas/t_panel.mjs carpeta
import fs from "fs"; import { AHORA, servir } from "./servidor.mjs"; import { navegador } from "./navegador.mjs"; import { cargar } from "./worker.mjs";
const S = process.argv[2], b = await navegador(), m = await cargar(); let mal = 0; const ok = (n, c, x) => { mal += !c; console.log(c ? "BIEN" : "MAL ", n, c ? "" : JSON.stringify(x)?.slice(0, 700)); };
if (S) fs.mkdirSync(S, { recursive: true });
const hoy = Math.floor((AHORA - 18e6) / 864e5), ya = new Date(AHORA).toISOString(), dia = (n) => new Date((hoy - n) * 864e5).toISOString().slice(0, 10);
const cifras = (o) => ({ revisiones: 143, revisiones_esperadas: 144, avisos_de_tormenta: 9, avisos_en_total: 12, avisos_que_fallaron: 0, horas_observadas: 60, horas_con_lluvia: 6, horas_con_lluvia_avisadas: 5, horas_con_lluvia_fuerte: 1, horas_con_lluvia_fuerte_avisadas: 1, horas_avisadas_sin_lluvia: 2, pronosticos_comparados: 0, version_con_fallas: 0, fuentes_con_fallas: [], ...o });
const rep = (n, o) => ({ dia: dia(n), ...m.textoRepaso(cifras(o)), comentario: null }), fu = { app: { bien: 20 }, openmeteo: { bien: 18 }, yr: { bien: 17 } };
const PANEL = { marcador: { casos: 24, dias: 2, llovio: 9, fuentes: fu }, repasos: [rep(1, { version_con_fallas: 7 }), rep(2, { fuentes_con_fallas: [{ fuente: "estación de Portovelo", veces: 60 }] }), rep(3)], llovieron: { n: 4, g: 3 }, calibrado: {}, hoy, dias: [{ dia: hoy, n: 6, v: 11 }],
  personas: { hoy: 6, semana: 9, mes: 12, total: 14, nuevasHoy: 1, nuevasSemana: 3, soloMiraron: 2 }, equipos: [{ equipo: "Android", n: 7, inst: 5 }], nota: { p: 4.5, n: 2, por: { 5: 1, 4: 1 }, comentarios: [] }, avisos: { activos: 9, viven: { machala: 5 }, siguen: { machala: 6 } },
  conteo: { "aviso:tormenta": { n: 40, hoy: 9 } }, horas: { 20: 5 }, calles: [], reportes: { n: 8, g: 5, si: 4 }, decisiones: [], sistema: { hora: ya, imagen: ya, rayos: true, inamhi: true, aeropuertos: 6, ajuste: { n: 12, dias: 2 }, guardia: { plazo: 7 } } };
const datos = { "/api/panel": PANEL }, { url: U, cerrar } = await servir(0, datos);
for (const [w, h, nuevo] of [[320, 568, true], [393, 852]]) { // nuevo: el primer dia, sin repasos ni datos del servidor
  datos["/api/panel"] = nuevo ? { ...PANEL, repasos: [], sistema: null, marcador: { ...PANEL.marcador, casos: 0 } } : PANEL;
  const c = await b.createBrowserContext(), g = await c.newPage(); await g.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); g.on("pageerror", (e) => ok(`${w} px: sin errores`, false, e.message));
  await g.evaluateOnNewDocument(() => { for (const [k, v] of Object.entries({ lugares: "santa-rosa", lugar: "santa-rosa", luego: Date.now(), luegoUbi: Date.now(), panel: "x" })) localStorage.setItem(k, v); window.copiado = ""; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.copiado = t; } } }); });
  await g.goto(U + "?lugar=app&panel=1"); await g.waitForFunction(() => document.getElementById("pGemini"), { timeout: 30000 });
  const r = await g.evaluate(async () => { const x = document.getElementById("pGemini"), q = x.getBoundingClientRect(), ini = x.textContent; x.click(); await new Promise((s) => setTimeout(s, 60)); return { ini, t: window.copiado, b: x.textContent, alto: q.height, sale: document.documentElement.scrollWidth > innerWidth + 1 || x.scrollWidth > x.clientWidth + 1, todo: document.getElementById("velo").innerText, url: location.search }; });
  ok(`${w} px: el aviso abre el panel y nada se sale`, !r.sale && r.alto >= 40 && !r.url && !/undefined|NaN|\[object/.test(r.todo), { ...r, todo: r.todo.match(/.{30}(undefined|NaN|\[object).{30}/)?.[0] });
  ok(`${w} px: copia la instrucción completa`, r.ini === "Copiar para Gemini" && r.b === "Copiado" && /^Revisa la app de avisos de tormenta\. Lee primero AGENTS\.md/.test(r.t) && (nuevo ? r.t.includes("Todavía no hay ninguno") && r.t.includes("el servidor no devolvió datos") : r.t.includes("la última versión de la app falló al revisar el cielo") && r.t.includes("estación de Portovelo") && /última revisión hace 0 min.*6 de 6 aeropuertos.*vence en 7 días o menos/.test(r.t)) && r.t.includes("python pruebas/probar.py") && !/undefined|NaN|\[object/.test(r.t), r.t);
  if (S) { await g.evaluate(() => document.getElementById("pGemini").scrollIntoView({ block: "center" })); await new Promise((s) => setTimeout(s, 300)); await g.screenshot({ path: `${S}/panel_${w}.png` }); if (w === 393) fs.writeFileSync(`${S}/instruccion.txt`, r.t); }
  await c.close();
}
await b.close(); cerrar(); console.log("total mal", mal); process.exit(mal ? 1 : 0);
