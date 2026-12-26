"use strict";
const $ = (id) => document.getElementById(id);
const LUGARES = {
  "machala": ["Machala", -3.2581, -79.9554], "santa-rosa": ["Santa Rosa", -3.4488, -79.9595],
  "pasaje": ["Pasaje", -3.3256, -79.8069], "el-guabo": ["El Guabo", -3.2386, -79.83],
  "arenillas": ["Arenillas", -3.556, -80.064], "huaquillas": ["Huaquillas", -3.476, -80.231],
  "pinas": ["Piñas", -3.681, -79.681], "portovelo": ["Portovelo", -3.716, -79.619], "zaruma": ["Zaruma", -3.691, -79.611],
};
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const hayPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const hhmm = (d) => new Date(d).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const dur = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const pedido = new URLSearchParams(location.search).get("lugar");
let lugar = LUGARES[pedido] ? pedido : LUGARES[leer("lugar")] ? leer("lugar") : "santa-rosa";
let estado = null, nivelAntes = null, instalador = null, reloj = null;

/* ---------- mapa ---------- */
const mapa = L.map("mapa", { zoomControl: false, minZoom: 6, maxZoom: 11, maxBounds: [[-9, -87], [2, -73]] }).setView([-3.4, -79.95], 8);
mapa.attributionControl.setPrefix("").addAttribution("GOES-19 NOAA · Natural Earth");
mapa.createPane("tierra").style.zIndex = 250;
mapa.createPane("nubes").style.zIndex = 300;
mapa.createPane("limites").style.zIndex = 350;
fetch("/base.json").then((r) => r.json()).then((g) => {
  L.geoJSON(g, { pane: "tierra", interactive: false, style: { stroke: false, fillColor: "#24303f", fillOpacity: 1 } }).addTo(mapa);
  L.geoJSON(g, { pane: "limites", interactive: false, style: (f) => ({ color: "#dfe8f2", weight: f.properties.n === "El Oro" ? 2 : 0.8, opacity: f.properties.n === "El Oro" ? 0.9 : 0.4, fill: false }) }).addTo(mapa);
}).catch(() => {});
const capaNubes = L.layerGroup().addTo(mapa), capaTormentas = L.layerGroup().addTo(mapa);
const capaRayos = L.layerGroup().addTo(mapa), capaLugares = L.layerGroup().addTo(mapa);
let nubes = [], pasos = [];

function pintarLugares() {
  capaLugares.clearLayers();
  for (const [k, [n, la, lo]] of Object.entries(LUGARES)) {
    if (k !== lugar && !["machala", "santa-rosa", "huaquillas", "zaruma"].includes(k)) continue;
    L.marker([la, lo], { icon: L.divIcon({ className: "", iconSize: [0, 0], iconAnchor: [k === lugar ? 7 : 4, 10], html: `<div class="marca${k === lugar ? " yo" : ""}${["huaquillas", "arenillas"].includes(k) ? " izq" : ""}">${n}</div>` }), zIndexOffset: k === lugar ? 500 : 0 })
      .on("click", () => elegir(k)).addTo(capaLugares);
  }
}

function mover(borde, s, min) {
  const dLa = (s.vn * min) / 60 / 110.6, dLo = (s.ve * min) / 60 / 111.1;
  return borde.map(([a, b]) => [a + dLa, b + dLo]);
}

function prepararMapa() {
  const [s, o, n, e] = estado.zona;
  capaNubes.clearLayers();
  nubes = estado.cuadros.map((c) => L.imageOverlay(`/api/cuadro/${c}.png`, [[s, o], [n, e]], { pane: "nubes", opacity: 0, className: "satelite" }).addTo(capaNubes));
  const h = (c) => Date.UTC(+c.slice(0, 4), +c.slice(4, 6) - 1, +c.slice(6, 8), +c.slice(8, 10), +c.slice(10, 12));
  pasos = estado.cuadros.map((c, i) => ({ i, t: h(c), min: 0 }));
  const ult = pasos.at(-1);
  if (estado.tormentas.some((x) => x.conf >= 0.5)) for (let m = 15; m <= 90; m += 15) pasos.push({ i: ult.i, t: ult.t + m * 60000, min: m });
  $("barra").max = pasos.length - 1;
  $("barra").value = ult.i;
  mostrarPaso(ult.i);
}

function mostrarPaso(k) {
  const p = pasos[k];
  if (!p) return;
  nubes.forEach((c, i) => c.setOpacity(i === p.i ? (p.min ? 0.3 : 0.85) : 0));
  const vivo = p.i === estado.cuadros.length - 1;
  capaTormentas.clearLayers(); capaRayos.clearLayers();
  if (vivo) for (const s of estado.tormentas) {
    if (p.min) L.polygon(mover(s.borde, s, p.min), { color: "#fff", weight: 2, fillColor: "#ff6a4d", fillOpacity: 0.35, interactive: false }).addTo(capaTormentas);
    else if (s.conf >= 0.5 && Math.hypot(s.ve, s.vn) >= 5 && !(s.crece > 2 && s.area < 1500)) {
      const fin = mover([[s.lat, s.lon]], s, 60)[0];
      L.polyline([[s.lat, s.lon], fin], { color: "#fff", weight: 2.5, dashArray: "5 7", interactive: false }).addTo(capaTormentas);
      L.circleMarker(fin, { radius: 5, color: "#fff", weight: 2, fillColor: "#ff6a4d", fillOpacity: 1, interactive: false }).addTo(capaTormentas);
    }
  }
  if (vivo && !p.min) for (const [m, la, lo] of estado.rayos)
    L.circleMarker([la, lo], { radius: 2.6, stroke: true, color: "#5b4300", weight: 0.7, fillColor: "#ffe95c", fillOpacity: 1 - m / 20, interactive: false }).addTo(capaRayos);
  $("horaImg").textContent = hhmm(p.t + 300000); // el barrido pasa por Ecuador unos 5 min despues de empezar
  $("tipoImg").textContent = p.min ? `Estimado a +${p.min} min` : vivo ? "Última imagen" : "Satélite";
}

$("barra").oninput = (e) => { parar(); mostrarPaso(+e.target.value); };
const ICONO = { play: "M8 5v14l11-7z", pausa: "M7 5h4v14H7zM13 5h4v14h-4z" };
function parar() { clearInterval(reloj); reloj = null; $("play").querySelector("path").setAttribute("d", ICONO.play); }
$("play").onclick = () => {
  if (reloj) return parar();
  if (!pasos.length) return;
  $("play").querySelector("path").setAttribute("d", ICONO.pausa);
  reloj = setInterval(() => { const k = (+$("barra").value + 1) % pasos.length; $("barra").value = k; mostrarPaso(k); }, 450);
};

/* ---------- panel ---------- */
const cuanto = (mm) => (mm < 1 ? "Casi nada de lluvia" : mm < 5 ? "Poca lluvia" : mm < 15 ? "Lluvia moderada" : mm < 35 ? "Va a llover harto" : "Lluvia muy fuerte");

function pintarPanel() {
  const e = estado?.lugares?.[lugar];
  if (!e) { $("titular").textContent = "Todavía no hay datos"; $("detalle").textContent = "El vigilante aún no publica la primera lectura. Vuelve a abrir la app en unos minutos."; return; }
  const viejo = (Date.now() - Date.parse(estado.imagen)) / 60000;
  document.body.dataset.nivel = viejo > 60 ? 0 : e.nivel;
  $("titular").textContent = e.titulo; $("detalle").textContent = e.texto;
  const d = [];
  if (e.eta > 0) d.push(["Llegaría a las", hhmm(Date.parse(estado.hora) + e.eta * 60000)]);
  if (e.eta !== null && e.dura && !e.brote) d.push(["Duración estimada", e.dura_min ? "más de 3 h" : e.dura <= 20 ? "menos de 30 min" : dur(e.dura)]);
  if (e.eta === 0 && e.mmh >= 0.5) d.push(["Intensidad orientativa", e.mmh >= 25 ? "Muy fuerte" : e.mmh >= 8 ? "Fuerte" : e.mmh >= 2.5 ? "Moderada" : "Débil"]);
  const s = estado.tormentas[e.tormenta];
  if (s) {
    const v = Math.hypot(s.ve, s.vn);
    if (!e.brote) d.push(["Se mueve a", v < 5 ? "casi quieta" : `${Math.round(v)} km/h`]);
    if (s.crece) d.push(["Tendencia", s.crece > 1.2 ? "Creciendo" : s.crece < 0.8 ? "Debilitándose" : "Estable"]);
  }
  d.push(["Rayos a 30 km", estado.rayos_ok ? e.rayos30 : "sin dato"]);
  const p = estado.pronostico?.[lugar];
  if (p) d.push(["Temperatura", `${Math.round(p.temp)} °C`], ["Sensación", `${Math.round(p.sens)} °C`], ["Humedad", `${p.hum} %`], ["Viento", `${Math.round(p.viento)} km/h`]);
  $("datos").innerHTML = d.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("");
  $("frescura").textContent = `Imagen del satélite: ${hhmm(Date.parse(estado.imagen) + 300000)}` + (viejo > 60 ? ". Atención: los datos están atrasados." : ".");
  if (viejo > 60) $("detalle").textContent = `Datos atrasados: la última imagen es de las ${hhmm(Date.parse(estado.imagen) + 300000)}.`;
  if (p) pintarLluvia(p);
}

function pintarLluvia(p) {
  const tope = Math.max(20, ...p.dias.map((d) => d.max));
  const nombre = (f, i) => (i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(f + "T12:00").toLocaleDateString("es-EC", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase()));
  $("dias").innerHTML = p.dias.map((d, i) => `<div class="dia"><b>${nombre(d.fecha, i)}</b>
    <div class="rango"><i style="left:${(d.min / tope) * 100}%;width:${((d.max - d.min) / tope) * 100}%"></i><u style="left:${(d.med / tope) * 98}%"></u></div>
    <span class="mm">${Math.round(d.min)}–${Math.round(d.max)} mm</span>
    <span class="txt">${cuanto(d.med)} · probabilidad ${d.prob} %</span></div>`).join("");
  const ini = Date.parse(p.desde + ":00-05:00"), ya = Math.max(0, Math.floor((Date.now() - ini) / 3600000));
  const h = p.horas.slice(ya, ya + 12), mx = Math.max(4, ...h);
  $("horas").innerHTML = h.map((v, i) => `<div class="hora"><em>${v >= 0.1 ? v : ""}</em><i style="height:${(v / mx) * 74}%"></i><span>${(ya + i) % 24}h</span></div>`).join("");
  $("horas").setAttribute("aria-label", "Milímetros por hora, próximas 12 horas: " + h.join(", "));
  $("notaLluvia").textContent = "1 mm es 1 litro de agua por metro cuadrado. La barra va del modelo que menos lluvia da al que más; la marca blanca es el valor central de 5 modelos. Abajo, los mm de cada hora.";
}

function elegir(k) {
  lugar = k; guardar("lugar", k); $("lugar").value = k;
  nivelAntes = estado?.lugares?.[k]?.nivel ?? null;
  pintarLugares(); pintarPanel(); mapa.panTo(LUGARES[k].slice(1));
  if (leer("suscrito")) suscribir().catch(() => {});
}
$("lugar").innerHTML = Object.entries(LUGARES).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
$("lugar").value = lugar;
$("lugar").onchange = (e) => elegir(e.target.value);
$("asa").onclick = () => $("panel").classList.toggle("abierto");

async function actualizar() {
  try {
    const r = await fetch("/api/estado");
    const n = await r.json();
    if (n && n.imagen !== estado?.imagen) { parar(); estado = n; prepararMapa(); }
    pintarPanel();
    const niv = estado?.lugares?.[lugar]?.nivel ?? 0;
    if (nivelAntes !== null && niv > nivelAntes && niv >= 2) avisoDentro(estado.lugares[lugar]);
    nivelAntes = niv;
  } catch { if (!estado) { $("titular").textContent = "Sin conexión"; $("detalle").textContent = "Revisa tu internet; lo intento otra vez en un minuto."; } }
}

/* ---------- sonido propio (con la app abierta) ---------- */
let audio = null;
const despertar = () => { try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch {} };
addEventListener("pointerdown", despertar);
function sonar() {
  despertar();
  if (!audio) return;
  const t = audio.currentTime + 0.05, sal = audio.createGain();
  sal.gain.value = 0.8; sal.connect(audio.destination);
  // tres notas que suben, como una gota
  [[659, 0], [880, 0.16], [1319, 0.32]].forEach(([f, d]) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(f * 1.12, t + d); o.frequency.exponentialRampToValueAtTime(f, t + d + 0.05);
    g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.4, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.7);
    o.connect(g).connect(sal); o.start(t + d); o.stop(t + d + 0.75);
  });
  // y un trueno: ruido grave que se apaga
  const n = audio.sampleRate * 2.4, b = audio.createBuffer(1, n, audio.sampleRate), x = b.getChannelData(0);
  let u = 0;
  for (let i = 0; i < n; i++) { u = 0.985 * u + (Math.random() * 2 - 1) * 0.12; x[i] = u * (0.75 + 0.25 * Math.sin(i / 2600)); }
  const r = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  r.buffer = b; f.type = "lowpass"; f.frequency.setValueAtTime(900, t + 0.5); f.frequency.exponentialRampToValueAtTime(110, t + 2.6);
  g.gain.setValueAtTime(0, t + 0.5); g.gain.linearRampToValueAtTime(1.1, t + 0.58); g.gain.exponentialRampToValueAtTime(0.001, t + 2.8);
  r.connect(f).connect(g).connect(sal); r.start(t + 0.5);
}
let quitar = null;
function avisoDentro(a) {
  $("banner").innerHTML = `<b>${esc(a.titulo)}</b>${esc(a.texto)}`;
  $("banner").hidden = false; sonar();
  clearTimeout(quitar); quitar = setTimeout(() => ($("banner").hidden = true), 9000);
}
$("banner").onclick = () => ($("banner").hidden = true);

/* ---------- mensajes superpuestos ---------- */
const hoja = (html) => { $("hojaCuerpo").innerHTML = html; $("velo").hidden = false; };
const cerrar = () => { $("velo").hidden = true; };
$("velo").onclick = (e) => { if (e.target === $("velo")) cerrar(); };
addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
const COMPARTIR = '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2"/></svg>';

function hojaInstalarIOS() {
  hoja(`<h2 id="hojaTitulo">Instala la app para recibir avisos</h2>
    <p>En iPhone los avisos solo funcionan desde el ícono en tu pantalla de inicio. Son unos segundos:</p>
    <ol><li><span>Toca <b>Compartir</b> ${COMPARTIR} en Safari. Si no lo ves, búscalo dentro del botón <b>···</b></span></li>
    <li><span>Baja y elige <b>Agregar a inicio</b></span></li>
    <li><span>Abre <b>Tormentas</b> desde el nuevo ícono</span></li></ol>
    <button class="fuerte" id="hOk">Entendido</button><button class="suave" id="hNo">Solo quiero ver el mapa</button>`);
  $("hOk").onclick = $("hNo").onclick = cerrar;
}

function hojaActivar() {
  const activo = leer("suscrito") && Notification.permission === "granted";
  const op = Object.entries(LUGARES).map(([k, v]) => `<option value="${k}"${k === lugar ? " selected" : ""}>${v[0]}</option>`).join("");
  hoja(`<h2 id="hojaTitulo">${activo ? "Tus avisos" : "¿Te aviso cuando venga una tormenta?"}</h2>
    <p>${activo ? "Están activados en este celular." : "Te llega una notificación aunque tengas la app cerrada. Al activarla te mando la situación de este momento."}</p>
    <div class="campo"><span>Ciudad</span><select id="hLugar">${op}</select></div>
    <div class="campo"><span>Cuándo avisar</span><select id="hMin"><option value="2">Todas</option><option value="3"${leer("minimo") === "3" ? " selected" : ""}>Solo fuertes</option></select></div>
    <label class="campo"><span>Resumen de la mañana<small>Cuánto va a llover ese día</small></span><input type="checkbox" id="hRes"${leer("resumen") === "0" ? "" : " checked"}></label>
    <button class="fuerte" id="hSi">${activo ? "Guardar cambios" : "Activar avisos"}</button>
    ${activo ? '<button class="suave" id="hProbar">Enviarme un aviso de prueba</button><button class="suave" id="hSonido">Escuchar el sonido de la app</button><button class="suave" id="hBaja">Desactivar avisos</button>' : '<button class="suave" id="hNo">Ahora no</button>'}
    <p class="resultado" id="hRes2" aria-live="polite"></p>`);
  const decir = (t) => { if ($("hRes2")) $("hRes2").textContent = t; };
  $("hSi").onclick = async () => {
    // El permiso se pide directo en el toque: iPhone lo exige asi.
    const permiso = Notification.requestPermission();
    lugar = $("hLugar").value; guardar("lugar", lugar); $("lugar").value = lugar;
    guardar("minimo", $("hMin").value); guardar("resumen", $("hRes").checked ? "1" : "0");
    $("hSi").disabled = true; decir("Activando…");
    try {
      if ((await permiso) !== "granted") { decir(esIOS ? "No diste permiso. Actívalo en Ajustes → Notificaciones → Tormentas." : "No diste permiso. Actívalo en los ajustes de notificaciones del navegador."); return; }
      const r = await suscribir();
      pintarLugares(); pintarPanel();
      if (r.envio === "ok" || r.envio === "guardado") { decir(r.envio === "ok" ? "Listo. Te acaba de salir el primer aviso." : "Cambios guardados."); setTimeout(cerrar, 2600); }
      else decir("Quedó registrado, pero el aviso no salió: " + r.envio);
    } catch (e) { decir("No se pudo activar: " + e.message); }
    finally { if ($("hSi")) $("hSi").disabled = false; }
  };
  if ($("hNo")) $("hNo").onclick = () => { guardar("luego", Date.now()); cerrar(); };
  if (!activo) return;
  $("hSonido").onclick = sonar;
  $("hProbar").onclick = async () => {
    decir("Enviando en 5 segundos. Bloquea el celular para verlo llegar.");
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      const r = await mandar("/api/probar", { endpoint: s?.endpoint, lugar });
      decir(r.envio === "ok" ? "Enviado." : "No salió: " + r.envio);
    } catch (e) { decir("No salió: " + e.message); }
  };
  $("hBaja").onclick = async () => {
    try {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (s) { await mandar("/api/baja", { endpoint: s.endpoint }); await s.unsubscribe(); }
      guardar("suscrito", ""); marcarPunto(); cerrar();
    } catch (e) { decir("No se pudo desactivar: " + e.message); }
  };
}

async function mandar(ruta, datos) {
  const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos), keepalive: true });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  return d;
}

async function suscribir() {
  const reg = await navigator.serviceWorker.ready;
  let s = await reg.pushManager.getSubscription();
  if (!s) {
    const { clave } = await (await fetch("/api/clave")).json();
    const bin = Uint8Array.from(atob(clave.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bin });
  }
  const r = await mandar("/api/suscribir", { sub: s.toJSON(), lugar, minimo: +(leer("minimo") || 2), resumen: leer("resumen") !== "0" });
  guardar("suscrito", "1"); marcarPunto();
  return r;
}
const marcarPunto = () => { $("punto").hidden = !!leer("suscrito"); };

function pedirAvisos(manual) {
  if (esIOS && !instalada) return hojaInstalarIOS();
  if (!hayPush) { if (manual) { hoja('<h2 id="hojaTitulo">Este navegador no permite avisos</h2><p>Abre la app en Chrome (Android) o en Safari con iOS 16.4 o superior.</p><button class="fuerte" id="hOk">Entendido</button>'); $("hOk").onclick = cerrar; } return; }
  if (!manual && (leer("suscrito") || Date.now() - (+leer("luego") || 0) < 86400000)) return;
  hojaActivar();
}
$("btnAvisos").onclick = () => pedirAvisos(true);

addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); instalador = e; });
addEventListener("pointerup", () => { if (instalador && leer("suscrito") && $("velo").hidden) { instalador.prompt(); instalador = null; } });

/* ---------- arranque ---------- */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data.aviso) { avisoDentro(e.data.aviso); actualizar(); }
    if (LUGARES[e.data.abrir]) elegir(e.data.abrir);
  });
}
pintarLugares(); marcarPunto(); actualizar();
setInterval(actualizar, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); });
setTimeout(() => pedirAvisos(false), 1200);
