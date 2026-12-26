"use strict";
const $ = (id) => document.getElementById(id);
const LUGARES = {
  "santa-rosa": ["Santa Rosa", -3.4488, -79.9595], "machala": ["Machala", -3.2581, -79.9554],
  "pasaje": ["Pasaje", -3.3256, -79.8069], "el-guabo": ["El Guabo", -3.2386, -79.83],
  "arenillas": ["Arenillas", -3.556, -80.064], "huaquillas": ["Huaquillas", -3.476, -80.231],
  "pinas": ["Piñas", -3.681, -79.681], "portovelo": ["Portovelo", -3.716, -79.619], "zaruma": ["Zaruma", -3.691, -79.611],
};
const REFERENCIA = [["Quito", -0.18, -78.47], ["Guayaquil", -2.19, -79.89], ["Cuenca", -2.9, -79.0], ["Loja", -3.99, -79.2], ["Manta", -0.95, -80.72], ["Esmeraldas", 0.96, -79.65], ["Lago Agrio", 0.09, -76.89]];
const MAX_CIUDADES = 4;
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const hayPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const hhmm = (d) => new Date(d).toLocaleTimeString("es-EC", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let mias = (leer("lugares") || leer("lugar") || "santa-rosa").split(",").filter((k) => LUGARES[k]).slice(0, MAX_CIUDADES);
if (!mias.length) mias = ["santa-rosa"];
const pedido = new URLSearchParams(location.search).get("lugar");
let lugar = LUGARES[pedido] ? pedido : mias.includes(leer("lugar")) ? leer("lugar") : mias[0];
let estado = null, tipoAntes = null, instalador = null, vista = "satelite";

/* ---------- mapa ---------- */
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ECUADOR = [[-81.3, -5.1], [-75.1, 1.5]];
const esquinas = (o, s, e, n) => [[o, n], [e, n], [e, s], [o, s]];
const SATELITE = {
  version: 8,
  sources: {
    fondo: { type: "image", url: "/fondo.webp", coordinates: esquinas(-85.5, -8.2, -72.5, 4) },
    limites: { type: "geojson", data: "/base.json", attribution: "GOES-19 NOAA · NASA" },
  },
  layers: [
    { id: "mar", type: "background", paint: { "background-color": "#0f2c52" } },
    { id: "fondo", type: "raster", source: "fondo" },
    { id: "vecinos", type: "fill", source: "limites", filter: ["in", ["get", "p"], ["literal", ["PER", "COL", "BRA"]]], paint: { "fill-color": "#0a1826", "fill-opacity": 0.5, "fill-antialias": false } },
    { id: "provincias", type: "line", source: "limites", filter: ["==", ["get", "p"], "ECU"], paint: { "line-color": "#0c1a28", "line-width": 0.8, "line-opacity": 0.55 } },
    { id: "pais0", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#0c1a28", "line-width": 3.6, "line-opacity": 0.55 } },
    { id: "pais", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#fff", "line-width": 1.7 } },
  ],
};
const mapa = new maplibregl.Map({
  container: "mapa", style: SATELITE, bounds: ECUADOR, fitBoundsOptions: { padding: { top: 60, bottom: 110, left: 6, right: 6 } },
  minZoom: 4.6, maxZoom: 17.5, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 72,
});
mapa.touchZoomRotate.disableRotation();
let marcas = [], pasos = [], cargados = new Set(), listoEstilo = false, reloj = null;

function marca(html, la, lo, ancla = "left", mover = [-6, 0]) {
  const d = document.createElement("div");
  d.innerHTML = html;
  const m = new maplibregl.Marker({ element: d, anchor: ancla, offset: mover }).setLngLat([lo, la]).addTo(mapa);
  marcas.push(m);
  return d;
}

const RUMBOS = ["al norte", "al noreste", "al este", "al sureste", "al sur", "al suroeste", "al oeste", "al noroeste"];
const angulo = (s) => (Math.atan2(s.ve, s.vn) * 180) / Math.PI;
const confiable = (s) => s && s.conf >= 0.5 && Math.hypot(s.ve, s.vn) >= 8 && !(s.crece > 2 && s.area < 1500);

function pintarMarcas(ahora = true) {
  marcas.forEach((m) => m.remove());
  marcas = [];
  if (vista === "ciudad") return;
  const cerca = mapa.getZoom() >= 7.6;
  for (const [n, la, lo] of REFERENCIA) marca(`<div class="ciudad">${n}</div>`, la, lo);
  for (const [k, [n, la, lo]] of Object.entries(LUGARES)) {
    const mia = mias.includes(k) || k === lugar;
    if (!mia && !cerca) continue;
    const izq = ["huaquillas", "arenillas"].includes(k) || (k === "machala" && !cerca);
    marca(`<div class="ciudad${mia ? " mia" : ""}${izq ? " izq" : ""}">${n}</div>`, la, lo, izq ? "right" : "left", [izq ? 6 : -6, 0]).onclick = () => elegir(k);
  }
  if (!ahora || !estado) return;
  estado.tormentas.filter((s) => confiable(s) && s.area > 300).sort((a, b) => b.area - a.area).slice(0, 5).forEach((s) => {
    const a = angulo(s);
    marca(`<div class="flecha"><svg viewBox="0 0 24 24" style="transform:rotate(${a}deg)"><path d="M12 2 20 21l-8-5-8 5z"/></svg><span>Va ${RUMBOS[((Math.round(a / 45) % 8) + 8) % 8]}</span></div>`, s.lat, s.lon, "center", [0, 0]);
  });
}

function dibujoRayo() {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = c.height = 48;
  g.beginPath();
  [[27, 3], [10, 27], [22, 27], [18, 45], [38, 19], [26, 19], [32, 3]].forEach(([x, y]) => g.lineTo(x, y));
  g.closePath();
  g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = "#3a2500"; g.stroke();
  g.fillStyle = "#ffe23d"; g.fill();
  return g.getImageData(0, 0, 48, 48);
}

function caja(ve = 0, vn = 0, min = 0) {
  const [s, o, n, e] = estado.zona, dx = (ve * min) / 60 / 111.1, dy = (vn * min) / 60 / 110.6;
  return esquinas(o + dx, s + dy, e + dx, n + dy);
}

// temperatura del tope -> color: nubes blancas y color solo en las tormentas
const PALETA = [[-88, 255, 235, 255, 250], [-80, 214, 60, 190, 245], [-72, 214, 20, 40, 242], [-64, 247, 90, 25, 238], [-57, 255, 196, 40, 232], [-51, 255, 246, 214, 226],
  [-46, 255, 255, 255, 222], [-30, 246, 249, 253, 188], [-12, 232, 239, 248, 108], [4, 222, 232, 245, 34], [14, 220, 230, 245, 0]];
const TABLA = Array.from({ length: 256 }, (_, v) => {
  const t = (v / 255) * 105 - 90, k = PALETA.findIndex((p) => p[0] >= t);
  if (k === 0) return PALETA[0].slice(1);
  if (k < 0) return PALETA.at(-1).slice(1);
  const a = PALETA[k - 1], b = PALETA[k], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3, 4].map((q) => a[q] + (b[q] - a[q]) * f);
});
async function colorear(url) {
  const im = new Image();
  im.src = url;
  await im.decode();
  const c = document.createElement("canvas"), w = (c.width = im.naturalWidth), h = (c.height = im.naturalHeight);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let y = 0, i = 0; y < h; y++) {
    const fy = Math.min(1, Math.min(y, h - 1 - y) / 90);
    for (let x = 0; x < w; x++, i += 4) {
      const q = TABLA[p[i + 1]], fx = Math.min(x, w - 1 - x) / 90; // el borde se desvanece
      p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2]; p[i + 3] = q[3] * fy * (fx < 1 ? fx : 1);
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}

function cargarNube(i) {
  const id = "nube" + i, de = estado;
  if (cargados.has(i) || !listoEstilo) return;
  cargados.add(i);
  colorear(`/api/cuadro/${estado.cuadros[i]}.webp`).then((canvas) => {
    if (de !== estado || !listoEstilo || vista !== "satelite" || mapa.getSource(id)) return;
    mapa.addSource(id, { type: "canvas", canvas, animate: false, coordinates: caja() });
    mapa.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-opacity-transition": { duration: QUIETO ? 0 : 260 }, "raster-fade-duration": 0 } }, "provincias");
    mostrarPaso(+$("barra").value);
  }).catch(() => cargados.delete(i));
}

function prepararMapa() {
  if (!estado || !listoEstilo || vista !== "satelite") return;
  for (const i of cargados) if (mapa.getSource("nube" + i)) { mapa.removeLayer("nube" + i); mapa.removeSource("nube" + i); }
  cargados.clear();
  const h = (c) => Date.UTC(+c.slice(0, 4), +c.slice(4, 6) - 1, +c.slice(6, 8), +c.slice(8, 10), +c.slice(10, 12)) + 300000;
  const n = estado.cuadros.length, ini = Math.max(0, n - 7);
  pasos = [];
  for (let i = ini; i < n; i++) pasos.push({ i, t: h(estado.cuadros[i]), min: 0 });
  const ult = pasos.at(-1);
  // la proyeccion sigue a la tormenta que importa a la ciudad elegida; si no, al conjunto
  const suya = estado.tormentas[estado.lugares[lugar]?.tormenta], fiables = estado.tormentas.filter(confiable);
  let v = confiable(suya) ? suya : null;
  if (!v && fiables.length) {
    const a = fiables.reduce((q, s) => q + s.area, 0);
    v = { ve: fiables.reduce((q, s) => q + s.ve * s.area, 0) / a, vn: fiables.reduce((q, s) => q + s.vn * s.area, 0) / a };
  }
  if (v) for (let m = 10; m <= 60; m += 10) pasos.push({ i: ult.i, t: ult.t + m * 60000, min: m, v });
  $("barra").max = pasos.length - 1;
  $("barra").value = n - 1 - ini;
  const rayos = { type: "FeatureCollection", features: estado.rayos.map(([, la, lo]) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lo, la] } })) };
  if (mapa.getSource("rayos")) mapa.getSource("rayos").setData(rayos);
  else {
    if (!mapa.hasImage("rayo")) mapa.addImage("rayo", dibujoRayo(), { pixelRatio: 2 });
    mapa.addSource("rayos", { type: "geojson", data: rayos });
    mapa.addLayer({ id: "rayos", type: "symbol", source: "rayos", layout: { "icon-image": "rayo", "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.45, 9, 0.95], "icon-padding": 0, "icon-allow-overlap": ["step", ["zoom"], false, 8, true] } });
  }
  cargarNube(ult.i);
  mostrarPaso(n - 1 - ini);
}

let enAhora = null;
function mostrarPaso(k) {
  const p = pasos[k];
  if (!p || !listoEstilo || vista !== "satelite") return;
  cargarNube(p.i);
  // mientras una imagen no termina de cargar se deja la anterior
  if (mapa.getLayer("nube" + p.i)) for (const i of cargados) if (mapa.getLayer("nube" + i)) mapa.setPaintProperty("nube" + i, "raster-opacity", i === p.i ? 1 : 0);
  const ult = pasos.findLast((x) => !x.min), ahora = p === ult;
  if (p.i === ult.i) mapa.getSource("nube" + ult.i)?.setCoordinates(caja(p.v?.ve, p.v?.vn, p.min));
  document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  mapa.setLayoutProperty("rayos", "visibility", ahora ? "visible" : "none");
  if (ahora !== enAhora) { enAhora = ahora; pintarMarcas(ahora); }
  $("horaImg").innerHTML = `<b>${hhmm(p.t)}</b>${p.min ? "Estimado" : ahora ? "Lo último" : "Antes"}`;
}

const ICONO = { play: "M8 5v14l11-7z", pausa: "M7 5h4v14H7zM13 5h4v14h-4z" };
const icono = (q) => $("play").querySelector("path").setAttribute("d", ICONO[q]);
function parar() { clearInterval(reloj); reloj = null; icono("play"); }
$("barra").oninput = (e) => { parar(); mostrarPaso(+e.target.value); };
$("play").onclick = () => {
  if (reloj) return parar();
  if (!pasos.length) return;
  pasos.forEach((p) => cargarNube(p.i));
  icono("pausa");
  let k = -1;
  reloj = setInterval(() => { k = (k + 1) % (pasos.length + 2); const q = Math.min(k, pasos.length - 1); $("barra").value = q; mostrarPaso(q); }, 520);
};

// Ciudad ilustrada: calles de OpenStreetMap y contornos de edificios de Microsoft; las alturas estan exageradas
// y variadas a proposito, porque no hay registro de la altura de cada casa.
const deNoche = () => { const h = +new Date().toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Guayaquil" }); return h < 6 || h >= 18; };
function vistaCiudad() {
  const noche = deNoche(), capas = mapa.getStyle().layers;
  for (const l of capas) if (l["source-layer"] === "building" || l.type === "fill-extrusion") mapa.setLayoutProperty(l.id, "visibility", "none");
  const dia = ["#ffb38a", "#ffd27d", "#fbf4e4", "#8ecae6", "#f49097", "#b8e0c2"], luces = ["#ffcf6b", "#6d90cc", "#ff9f5a", "#577ab5", "#ffe3a1", "#8f7bc9"];
  const color = ["match", ["get", "c"]];
  (noche ? luces : dia).forEach((c, i) => (i < 5 ? color.push(i, c) : color.push(c)));
  mapa.addSource("edificios", { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: "Edificios: Microsoft (ODbL)", tolerance: 0.1 });
  mapa.addLayer({ id: "edificios", type: "fill-extrusion", source: "edificios", minzoom: 12.5,
    paint: { "fill-extrusion-color": color, "fill-extrusion-height": ["*", ["get", "h"], 1.9], "fill-extrusion-opacity": 1, "fill-extrusion-vertical-gradient": true } },
    capas.find((l) => l.type === "symbol" && l["source-layer"] !== "transportation_name")?.id);
  ponerEdificios();
  mapa.setLight({ anchor: "viewport", position: [1.3, 215, 38], color: noche ? "#cfdcff" : "#fff6e0", intensity: noche ? 0.45 : 0.5 });
  mapa.setSky(noche
    ? { "sky-color": "#0b1734", "horizon-color": "#3b4f86", "fog-color": "#1d2b50", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75 }
    : { "sky-color": "#5fb4f0", "horizon-color": "#e6f4ff", "fog-color": "#e9f3fa", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.8 });
  girar();
}

async function ponerEdificios() {
  const k = lugar;
  try {
    const d = await (await fetch(`/edificios/${k}.json`)).json();
    if (k !== lugar || vista !== "ciudad") return;
    const [lo, la] = d.c;
    mapa.getSource("edificios")?.setData({ type: "FeatureCollection", features: d.e.map((e) => {
      const r = [];
      for (let i = 2; i < e.length; i += 2) r.push([lo + e[i] / 1e6, la + e[i + 1] / 1e6]);
      r.push(r[0]);
      return { type: "Feature", properties: { h: e[0], c: e[1] }, geometry: { type: "Polygon", coordinates: [r] } };
    }) });
  } catch {}
}

// giro lento de la camara hasta que la persona toque el mapa
let giro = 0;
function girar() {
  cancelAnimationFrame(giro);
  if (QUIETO) return;
  let antes = performance.now();
  const paso = (t) => {
    if (vista !== "ciudad") return;
    if (t - antes > 33) { if (!document.hidden) mapa.setBearing(mapa.getBearing() + Math.min(t - antes, 100) * 0.004); antes = t; }
    giro = requestAnimationFrame(paso);
  };
  giro = requestAnimationFrame(paso);
}
for (const ev of ["mousedown", "touchstart", "wheel"]) mapa.on(ev, () => cancelAnimationFrame(giro));

mapa.on("style.load", () => {
  listoEstilo = true; cargados.clear(); enAhora = null;
  if (vista === "ciudad") { vistaCiudad(); pintarMarcas(); } else { prepararMapa(); if (!estado) pintarMarcas(); }
});
let zoomCerca = false;
mapa.on("zoomend", () => { const c = mapa.getZoom() >= 7.6; if (c !== zoomCerca) { zoomCerca = c; if (vista === "satelite") pintarMarcas(enAhora !== false); } });

const irACiudad = () => { const [, la, lo] = LUGARES[lugar]; mapa.jumpTo({ center: [lo, la], zoom: 16.1, pitch: 66, bearing: -20 }); };
function cambiarVista(v) {
  if (v === vista) return;
  parar(); vista = v; listoEstilo = false; document.body.dataset.vista = v;
  document.querySelectorAll(".vistas button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.vista === v));
  marcas.forEach((m) => m.remove()); marcas = [];
  if (v === "ciudad") {
    mapa.dragRotate.enable(); mapa.touchZoomRotate.enableRotation(); mapa.touchPitch.enable();
    irACiudad(); mapa.setStyle(`https://tiles.openfreemap.org/styles/${deNoche() ? "fiord" : "liberty"}`, { diff: false });
  } else {
    mapa.dragRotate.disable(); mapa.touchZoomRotate.disableRotation();
    mapa.jumpTo({ pitch: 0, bearing: 0 });
    mapa.fitBounds(ECUADOR, { padding: { top: 60, bottom: 110, left: 6, right: 6 }, animate: false });
    mapa.setStyle(SATELITE, { diff: false });
  }
}
document.querySelectorAll(".vistas button").forEach((b) => (b.onclick = () => cambiarVista(b.dataset.vista)));

/* ---------- panel ---------- */
const cuanto = (mm) => (mm < 1 ? "Casi nada de lluvia" : mm < 5 ? "Poca lluvia" : mm < 15 ? "Lluvia moderada" : mm < 35 ? "Va a llover harto" : "Lluvia muy fuerte");
const hora = (h) => (h % 24 === 0 ? "medianoche" : h % 24 === 1 ? "la 1:00" : `las ${h % 24}:00`);
const tramo = (x) => `entre ${hora(x.ini)} y ${hora(x.fin)}`;
const dibujo = (mm, prob, nubes, h) => (mm >= 4 ? "⛈️" : mm >= 0.3 ? "🌧️" : mm >= 0.1 && prob >= 50 ? "🌦️" : nubes >= 65 ? "☁️" : h >= 6 && h < 18 ? (nubes >= 30 ? "⛅" : "☀️") : "🌙");

function pintarCiudades() {
  const ver = mias.includes(lugar) ? mias : [...mias, lugar];
  $("misCiudades").innerHTML = ver.map((k) => `<button data-k="${k}" aria-current="${k === lugar}">${LUGARES[k][0]}</button>`).join("") + '<button id="mas" aria-label="Agregar ciudad">+</button>';
  $("misCiudades").querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => elegir(b.dataset.k)));
  $("mas").onclick = () => hojaCiudades();
}

function pintarPanel() {
  const e = estado?.lugares?.[lugar];
  if (!e) { $("titular").textContent = "Todavía no hay datos"; $("detalle").textContent = "Vuelve a abrir la app en unos minutos."; return; }
  const viejo = (Date.now() - Date.parse(estado.imagen)) / 60000 > 60;
  document.body.dataset.tipo = viejo ? "nada" : e.tipo;
  document.body.dataset.fuerza = !viejo && e.tipo === "aqui" ? e.nivel : 0;
  $("icono").textContent = viejo ? "🛰️" : { aqui: "⛈️", viene: "🌩️", nada: "✅" }[e.tipo];
  $("titular").textContent = viejo ? "Datos atrasados" : e.titulo;
  $("detalle").textContent = viejo ? `La última imagen es de las ${hhmm(Date.parse(estado.imagen) + 300000)}.` : e.texto;
  $("frescura").textContent = `Última imagen: ${hhmm(Date.parse(estado.imagen) + 300000)}.`;
  const p = estado.pronostico?.[lugar];
  for (const s of ["ahora", "secHoras", "secDias"]) $(s).hidden = !p?.ventanas;
  if (!p?.ventanas) return;
  $("ahora").innerHTML = `<div class="grados">${Math.round(p.temp)}°C</div><dl><div><dt>Se siente</dt><dd>${Math.round(p.sens)} °C</dd></div><div><dt>Humedad</dt><dd>${p.hum} %</dd></div><div><dt>Viento</dt><dd>${Math.round(p.viento)} km/h</dd></div></dl>`;
  const ya = Math.max(0, Math.floor((Date.now() - Date.parse(p.desde + ":00-05:00")) / 3600000));
  const prox = p.ventanas.filter((x) => x.fin > ya && x.ini < ya + 14);
  $("fraseHoy").innerHTML = prox.length
    ? "Puede llover " + prox.slice(0, 2).map((x) => `<b>${x.ini <= ya ? `desde ahora hasta ${hora(x.fin)}` : tramo(x)}</b>`).join(" y ") + "."
    : "No se espera lluvia en las próximas horas.";
  let c = "";
  for (let h = ya; h < Math.min(ya + 16, p.horas.length); h++)
    c += `<div class="hora"><small>${h === ya ? "Ahora" : (h % 24) + ":00"}</small><i>${dibujo(p.horas[h], p.prob[h], p.nubes[h], h % 24)}</i><b>${p.temps[h]}°</b><em>${p.horas[h] >= 0.1 ? p.horas[h] + " mm" : ""}</em></div>`;
  $("horas").innerHTML = c;
  const nombre = (f, i) => (i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(f + "T12:00").toLocaleDateString("es-EC", { weekday: "long" }).replace(/^./, (q) => q.toUpperCase()));
  $("dias").innerHTML = p.dias.map((d, i) => {
    const v = p.ventanas.filter((x) => x.ini >= i * 24 && x.ini < i * 24 + 24 && x.fin > ya);
    return `<div class="dia"><i>${d.med >= 15 ? "⛈️" : d.med >= 1 ? "🌧️" : "⛅"}</i><div><b>${nombre(d.fecha, i)}: ${cuanto(d.med).toLowerCase()}</b><span>${d.med >= 1 && v.length ? v.map(tramo).join(" y ").replace(/^./, (q) => q.toUpperCase()) : ""}</span></div><div class="mm">${Math.round(d.med)} mm<span>de ${Math.round(d.min)} a ${Math.round(d.max)}</span></div></div>`;
  }).join("");
}

function elegir(k) {
  lugar = k; guardar("lugar", k); tipoAntes = estado?.lugares?.[k]?.tipo ?? null;
  pintarCiudades(); pintarPanel();
  if (vista === "ciudad") { irACiudad(); if (listoEstilo) { ponerEdificios(); girar(); } }
  else { parar(); prepararMapa(); pintarMarcas(); }
}
$("asa").onclick = () => $("panel").classList.toggle("abierto");

async function actualizar() {
  try {
    const n = await (await fetch("/api/estado")).json();
    if (n && n.imagen !== estado?.imagen) { parar(); estado = n; prepararMapa(); }
    pintarPanel();
    const t = estado?.lugares?.[lugar]?.tipo ?? null;
    if (tipoAntes === "nada" && t && t !== "nada") avisoDentro(estado.lugares[lugar]);
    tipoAntes = t;
  } catch { if (!estado) { $("titular").textContent = "Sin conexión"; $("detalle").textContent = "Revisa tu internet; lo intento otra vez en un minuto."; } }
}

/* ---------- sonido suave (con la app abierta) ---------- */
let audio = null;
const despertar = () => { try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch {} };
addEventListener("pointerdown", despertar);
function sonar() {
  despertar();
  if (!audio) return;
  const t = audio.currentTime + 0.05;
  // dos gotas suaves
  [[784, 0, 0.1], [1047, 0.2, 0.075]].forEach(([f, d, v]) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(v, t + d + 0.03); g.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.6);
    o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.65);
  });
}
let quitar = null;
function avisoDentro(a) {
  $("banner").innerHTML = `<b>${esc(a.titulo)}</b>${esc(a.texto)}`;
  $("banner").hidden = false; sonar();
  clearTimeout(quitar); quitar = setTimeout(() => ($("banner").hidden = true), 8000);
}
$("banner").onclick = () => ($("banner").hidden = true);

/* ---------- mensajes superpuestos ---------- */
const hoja = (html) => { $("hojaCuerpo").innerHTML = html; $("velo").hidden = false; };
const cerrar = () => { $("velo").hidden = true; };
$("velo").onclick = (e) => { if (e.target === $("velo")) cerrar(); };
addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
const COMPARTIR = '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
const activos = () => !!leer("suscrito") && hayPush && Notification.permission === "granted";

const fichas = () => `<div class="fichas" id="fichas">${Object.entries(LUGARES).map(([k, v]) => `<label><input type="checkbox" value="${k}"${mias.includes(k) ? " checked" : ""}><span>${v[0]}</span></label>`).join("")}</div>`;
function cuidarFichas() {
  const todas = [...$("fichas").querySelectorAll("input")];
  $("fichas").onchange = (e) => {
    const n = todas.filter((x) => x.checked).length;
    if (n > MAX_CIUDADES || n === 0) e.target.checked = !e.target.checked;
  };
  return () => {
    const s = todas.filter((x) => x.checked).map((x) => x.value);
    mias = [...mias.filter((k) => s.includes(k)), ...s.filter((k) => !mias.includes(k))];
    guardar("lugares", mias.join(","));
    if (!mias.includes(lugar)) lugar = mias[0];
    elegir(lugar);
  };
}

function hojaCiudades() {
  hoja(`<h2 id="hojaTitulo">Mis ciudades</h2><p>Elige hasta ${MAX_CIUDADES}. Los avisos llegan para todas ellas.</p><h3>Toca para elegir</h3>${fichas()}<button class="principal" id="hOk">Guardar</button>`);
  const aplicar = cuidarFichas();
  $("hOk").onclick = () => { aplicar(); cerrar(); if (activos()) suscribir().catch(() => {}); };
}

function hojaInstalarIOS() {
  hoja(`<h2 id="hojaTitulo">Instala la app para recibir avisos</h2>
    <p>En iPhone los avisos solo funcionan desde el ícono en tu pantalla de inicio:</p>
    <ol><li><span>Toca <b>Compartir</b> ${COMPARTIR} en Safari. Si no lo ves, está dentro del botón <b>···</b></span></li>
    <li><span>Baja y elige <b>Agregar a inicio</b></span></li>
    <li><span>Abre <b>Tormentas</b> desde el nuevo ícono</span></li></ol>
    <button class="principal" id="hOk">Entendido</button>`);
  $("hOk").onclick = cerrar;
}

function hojaActivar() {
  const activo = activos();
  hoja(`<h2 id="hojaTitulo">${activo ? "Tus avisos" : "¿Te aviso cuando venga una tormenta?"}</h2>
    <p>${activo ? "Están activados en este celular." : "Te llega aunque tengas la app cerrada."}</p>
    <h3>¿De qué ciudades? (hasta ${MAX_CIUDADES})</h3>${fichas()}
    <label class="campo"><span>Solo tormentas fuertes<small>Con rayos cerca</small></span><input type="checkbox" id="hMin"${leer("minimo") === "3" ? " checked" : ""}></label>
    <label class="campo"><span>Resumen cada mañana<small>A qué horas puede llover ese día</small></span><input type="checkbox" id="hRes"${leer("resumen") === "0" ? "" : " checked"}></label>
    <button class="principal" id="hSi">${activo ? "Guardar" : "Activar avisos"}</button>
    ${activo ? '<button class="segundo" id="hProbar">Enviarme un aviso de prueba</button><button class="segundo" id="hSonido">Escuchar el sonido</button><button class="segundo" id="hBaja">Desactivar avisos</button>' : '<button class="segundo" id="hNo">Ahora no</button>'}
    <p class="resultado" id="hTxt" aria-live="polite"></p>`);
  const aplicar = cuidarFichas(), decir = (t) => { if ($("hTxt")) $("hTxt").textContent = t; };
  $("hSi").onclick = async () => {
    // El permiso se pide directo en el toque: iPhone lo exige asi.
    const permiso = Notification.requestPermission();
    aplicar(); guardar("minimo", $("hMin").checked ? "3" : "2"); guardar("resumen", $("hRes").checked ? "1" : "0");
    $("hSi").disabled = true; decir("Un momento…");
    try {
      if ((await permiso) !== "granted") { decir(esIOS ? "No diste permiso. Actívalo en Ajustes → Notificaciones → Tormentas." : "No diste permiso. Actívalo en los ajustes de notificaciones del navegador."); return; }
      const r = await suscribir();
      if (r.envio === "ok" || r.envio === "guardado") { decir(r.envio === "ok" ? "Listo. Te acaba de salir el primer aviso." : "Guardado."); setTimeout(cerrar, 1800); }
      else decir("Quedó registrado, pero el aviso no salió: " + r.envio);
    } catch (e) { decir("No se pudo activar: " + e.message); }
    finally { if ($("hSi")) $("hSi").disabled = false; }
  };
  if ($("hNo")) $("hNo").onclick = () => { guardar("luego", Date.now()); cerrar(); };
  if (!activo) return;
  $("hSonido").onclick = sonar;
  $("hProbar").onclick = async () => {
    decir("Sale en 5 segundos. Bloquea el celular para verlo llegar.");
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      const r = await mandar("/api/probar", { endpoint: s?.endpoint });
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
    s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(clave.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
  }
  const r = await mandar("/api/suscribir", { sub: s.toJSON(), lugares: mias, minimo: +(leer("minimo") || 2), resumen: leer("resumen") !== "0" });
  guardar("suscrito", "1"); guardar("version", "2"); marcarPunto();
  return r;
}
const marcarPunto = () => { $("punto").hidden = !!leer("suscrito"); };

function pedirAvisos(manual) {
  if (esIOS && !instalada) return hojaInstalarIOS();
  if (!hayPush) { if (manual) { hoja('<h2 id="hojaTitulo">Este navegador no permite avisos</h2><p>Abre la app en Chrome (Android) o en Safari con iOS 16.4 o superior.</p><button class="principal" id="hOk">Entendido</button>'); $("hOk").onclick = cerrar; } return; }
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
pintarCiudades(); marcarPunto(); actualizar();
if (activos() && leer("version") !== "2") suscribir().catch(() => {}); // pasa a varias ciudades a quien ya tenia avisos
setInterval(actualizar, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); });
setTimeout(() => pedirAvisos(false), 1500);
