"use strict";
const $ = (id) => document.getElementById(id);
const LUGARES = {
  "santa-rosa": ["Santa Rosa", -3.4488, -79.9595], "machala": ["Machala", -3.2581, -79.9554],
  "pasaje": ["Pasaje", -3.3256, -79.8069], "el-guabo": ["El Guabo", -3.2386, -79.83],
  "arenillas": ["Arenillas", -3.556, -80.064], "huaquillas": ["Huaquillas", -3.476, -80.231],
  "pinas": ["Piñas", -3.681, -79.681], "portovelo": ["Portovelo", -3.716, -79.619], "zaruma": ["Zaruma", -3.691, -79.611],
};
const REFERENCIA = [["Quito", -0.18, -78.47], ["Guayaquil", -2.19, -79.89], ["Cuenca", -2.9, -79.0], ["Loja", -3.99, -79.2], ["Manta", -0.95, -80.72], ["Esmeraldas", 0.96, -79.65], ["Lago Agrio", 0.09, -76.89]];
const LIMITES = { fondo: [-85.5, -8.2, -72.5, 4], eloro: [-80.859375, -4.390228926463391, -78.92578125, -2.6357885741666056] };
const MAX_CIUDADES = 4, MIN = 60000;
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const hayPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const hhmm = (d) => new Date(d).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let mias = (leer("lugares") || leer("lugar") || "santa-rosa").split(",").filter((k) => LUGARES[k]).slice(0, MAX_CIUDADES);
if (!mias.length) mias = ["santa-rosa"];
const pedido = new URLSearchParams(location.search).get("lugar");
let lugar = LUGARES[pedido] ? pedido : mias.includes(leer("lugar")) ? leer("lugar") : mias[0];
let estado = null, tipoAntes = null, instalador = null, vista = "satelite";
const cielo = new Cielo();

/* ---------- mapa ---------- */
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ECUADOR = [[-81.3, -5.1], [-75.1, 1.5]], HOLGURA = { top: 62, bottom: 84, left: 6, right: 6 };
const esquinas = ([o, s, e, n]) => [[o, n], [e, n], [e, s], [o, s]];
const VACIO = { type: "FeatureCollection", features: [] };
const limites = fetch("/base.json").then((r) => r.json());
const mapa = new maplibregl.Map({
  container: "mapa", bounds: ECUADOR, fitBoundsOptions: { padding: HOLGURA }, minZoom: 4.6, maxZoom: 13, maxPitch: 75,
  pixelRatio: Math.min(devicePixelRatio || 1, 2), attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: true, fadeDuration: 0,
  style: {
    version: 8,
    sources: {
      fondo: { type: "image", url: "/fondo.webp", coordinates: esquinas(LIMITES.fondo) },
      eloro: { type: "image", url: "/fondo-eloro.webp", coordinates: esquinas(LIMITES.eloro) },
      limites: { type: "geojson", data: "/base.json", attribution: "GOES-19 NOAA · NASA · Natural Earth · Sentinel-2 cloudless por EOX (Copernicus 2016) · Pronóstico: Open-Meteo · Edificios: Microsoft (ODbL)" },
      edificios: { type: "geojson", data: VACIO, tolerance: 0.05 }, rayos: { type: "geojson", data: VACIO },
    },
    layers: [
      { id: "mar", type: "background", paint: { "background-color": "#0f2c52" } },
      { id: "fondo", type: "raster", source: "fondo" },
      { id: "vecinos", type: "fill", source: "limites", filter: ["in", ["get", "p"], ["literal", ["PER", "COL", "BRA"]]], paint: { "fill-color": "#0a1420", "fill-opacity": 0.42, "fill-antialias": false } },
      { id: "eloro", type: "raster", source: "eloro", minzoom: 6.6, paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 6.6, 0, 7.6, 1] } },
      { id: "provincias", type: "line", source: "limites", filter: ["==", ["get", "p"], "ECU"], paint: { "line-color": "#0a121a", "line-width": 0.8, "line-opacity": 0.5 } },
      { id: "pais0", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#0a121a", "line-width": 3, "line-opacity": 0.5 } },
      { id: "pais", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#fff", "line-width": 1.4 } },
      // maqueta de toda la ciudad, ampliada para que se vea debajo de la tormenta
      { id: "edificios", type: "fill-extrusion", source: "edificios", layout: { visibility: "none" }, paint: { "fill-extrusion-color": ["get", "c"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-opacity": 1 } },
    ],
  },
});
mapa.touchZoomRotate.disableRotation(); mapa.touchPitch.disable();
let listo = false, marcas = [];

/* ---------- tiempo ---------- */
let ahoraT = 0, t0 = 0, t1 = 0, andando = false, marcaReloj = 0;
const esProyeccion = () => ahoraT > cielo.ultimo + 30000;
function ponerTiempo(t, deBarra) {
  ahoraT = Math.max(t0, Math.min(t1, t));
  if (!deBarra) $("barra").value = (ahoraT - t0) / MIN;
  const hora = hhmm(ahoraT);
  if ($("horaImg").textContent !== hora) $("horaImg").textContent = hora;
  const tipo = esProyeccion() ? "Proyección" : cielo.ultimo - ahoraT < 30000 ? "Última imagen" : "Observado";
  if ($("tipoImg").textContent !== tipo) $("tipoImg").textContent = tipo;
  const enVivo = Math.abs(ahoraT - cielo.ultimo) < 6 * MIN;
  if (enVivo !== ponerTiempo.vivo && listo) { ponerTiempo.vivo = enVivo; verRayos(enVivo); }
  if (vista === "volumen") nubeSucia = true; else mapa.triggerRepaint();
}
const verRayos = (v) => { for (const c of ["rayos", "rayosHalo"]) mapa.setLayoutProperty(c, "visibility", v && vista === "satelite" ? "visible" : "none"); marcas.forEach((m) => m.flecha && (m.getElement().style.display = v ? "" : "none")); };
const ICONO = { play: "M8 5v14l11-7z", pausa: "M7 5h4v14H7zM13 5h4v14h-4z" };
function parar() { andando = false; $("play").querySelector("path").setAttribute("d", ICONO.play); $("play").setAttribute("aria-label", "Reproducir"); }
function avanzar(ahora) {
  if (!andando) return;
  const dt = Math.min(ahora - marcaReloj, 60); marcaReloj = ahora;
  let t = ahoraT + dt * 13 * 60; // 13 minutos reales por segundo
  if (ahoraT >= t1) { avanzar.pausa = (avanzar.pausa || 0) + dt; t = avanzar.pausa > 900 ? ((avanzar.pausa = 0), t0) : t1; }
  ponerTiempo(t); if (vista === "satelite") medir(dt);
  requestAnimationFrame(avanzar);
}
$("barra").oninput = (e) => { parar(); cielo.cargar(t0, t1).catch(() => {}); ponerTiempo(t0 + e.target.value * MIN, true); };
$("play").onclick = async () => {
  if (andando) return parar();
  if (!estado) return;
  $("play").querySelector("path").setAttribute("d", ICONO.pausa); $("play").setAttribute("aria-label", "Pausar");
  andando = true;
  try { await cielo.cargar(t0, t1); } catch {}
  if (!andando) return;
  if (ahoraT >= t1 - MIN || Math.abs(ahoraT - cielo.ultimo) < MIN) ponerTiempo(t0);
  marcaReloj = performance.now(); requestAnimationFrame(avanzar);
};
// si el celular no alcanza a dibujar fluido, se baja el detalle solo
let capas3D = innerWidth < 900 ? 22 : 34, escala3D = innerWidth < 900 ? 0.65 : 1, lentos = 0, lentosMapa = 0;
function medir(dt) {
  if (dt > 250) return; // la app estuvo en pausa
  if (vista === "volumen" && mapa.isMoving()) { if (dt > 34) lentosMapa++; return; }
  lentos = dt > 34 ? lentos + 1 : Math.max(0, lentos - 0.5);
  if (lentos < 10) return;
  lentos = 0;
  if (vista === "satelite") bajarMapa();
  else if (escala3D > 0.45) escala3D = Math.max(0.45, escala3D * 0.75);
  else if (capas3D > 12) capas3D -= 7;
}
const bajarMapa = () => { if (mapa.getPixelRatio() > 1) mapa.setPixelRatio(Math.max(1, mapa.getPixelRatio() - 0.5)); };
mapa.on("moveend", () => { if (lentosMapa > 8) bajarMapa(); lentosMapa = 0; });

/* ---------- capas de nubes ---------- */
const merc = (lo, la) => maplibregl.MercatorCoordinate.fromLngLat([lo, la]);
function cajaZona() { const [s, o, n, e] = cielo.zona, a = merc(o, n), b = merc(e, s); return [a.x, a.y, b.x, b.y]; }
let pintor = null, destello = { x: 0, y: 0, f: 0, sig: 0 };
const matriz = (a) => a?.defaultProjectionData?.mainMatrix || a;
const capaPlana = { id: "nubes", type: "custom", renderingMode: "2d",
  onAdd: (_, gl) => { pintor = new Pintor(gl, cielo); },
  render: (gl, a) => { if (vista === "satelite" && estado) pintor.plano(matriz(a), cajaZona(), ahoraT); } };
/* La nube 3D va en un lienzo propio, encima del mapa y con menos resolucion: al animarla no se vuelven a dibujar
   ni el mapa ni los edificios. Esta capa solo entrega la camara y, si se mueve, dibuja la nube en el mismo cuadro. */
let camara = null, nubeSucia = false, pintor3D = null, ultima3D = 0, girando = false, antes3D = 0;
const lienzo3D = document.createElement("canvas"), OP3D = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
lienzo3D.id = "nube3D";
mapa.getCanvas().after(lienzo3D);
lienzo3D.addEventListener("webglcontextlost", (e) => { e.preventDefault(); pintor3D = null; });
lienzo3D.addEventListener("webglcontextrestored", () => { nubeSucia = true; });
const capaVolumen = { id: "volumen", type: "custom", renderingMode: "2d",
  render: (_, a) => { if (vista === "volumen") { camara = Array.from(matriz(a)); dibujar3D(performance.now()); } } };
function dibujar3D(ya) {
  if (!estado || !camara) return;
  const gl = lienzo3D.getContext("webgl2", OP3D) || lienzo3D.getContext("webgl", OP3D);
  if (!gl || gl.isContextLost()) return;
  pintor3D ||= new Pintor(gl, cielo);
  const w = Math.round(lienzo3D.clientWidth * escala3D), h = Math.round(lienzo3D.clientHeight * escala3D);
  if (lienzo3D.width !== w || lienzo3D.height !== h) { lienzo3D.width = w; lienzo3D.height = h; }
  const c = cajaZona(), [, la, lo] = LUGARES[lugar], m = merc(lo, la), b = (mapa.getBearing() * Math.PI) / 180;
  const cam = mapa.transform.getCameraLngLat();
  relampago(ya);
  pintor3D.tresD(camara, c, ahoraT, { ancho: w, alto: h, centro: [(m.x - c[0]) / (c[2] - c[0]), (m.y - c[1]) / (c[3] - c[1])], haciaCamara: [-Math.sin(b), Math.cos(b)], camara: [(cam.lng - lo) * 111.2, (la - cam.lat) * 110.8, mapa.transform.getCameraAltitude() / 1000],
    tiempo: andando || !QUIETO ? (ya / 1000) % 36000 : 0, capas: capas3D, escalaZ: 0.55 / (40075 * Math.cos((la * Math.PI) / 180)), rayo: [destello.x, destello.y, destello.f] });
  nubeSucia = false; ultima3D = ya;
}
// en reposo basta con 30 cuadros por segundo; al reproducir, todos los que de la pantalla
function girar(ya) {
  if (vista !== "volumen") { girando = false; return; }
  requestAnimationFrame(girar);
  const dt = ya - antes3D; antes3D = ya;
  if (document.hidden || !$("velo").hidden) return;
  medir(dt);
  if (mapa.isMoving()) return; // lo dibuja el mapa
  if (nubeSucia || (!QUIETO && ya - ultima3D > 30)) dibujar3D(ya);
}
// los relampagos aparecen donde el satelite registro rayos de verdad
function relampago(ya) {
  const [s, o, n, e] = cielo.zona, [, la0, lo0] = LUGARES[lugar];
  if (ya > destello.sig) {
    const l = QUIETO || Math.abs(ahoraT - cielo.ultimo) > 15 * MIN ? [] : estado.rayos.filter(([, la, lo]) => Math.hypot(la - la0, lo - lo0) < 0.65);
    destello.sig = ya + 900 + Math.random() * 60000 / (l.length + 8);
    if (l.length) { const r = l[(Math.random() * l.length) | 0], a = merc(o, n), b = merc(e, s), m = merc(r[2], r[1]); destello.x = (m.x - a.x) / (b.x - a.x); destello.y = (m.y - a.y) / (b.y - a.y); destello.ini = ya; }
  }
  const d = ya - (destello.ini || -1e9);
  destello.f = d < 420 ? 1.5 * Math.exp(-d / 110) * (d > 90 && d < 140 ? 0.25 : 1) : 0;
}
mapa.on("load", () => {
  mapa.addLayer(capaPlana, "provincias");
  // cada rayo es un destello: blanco si acaba de caer, ambar y mas tenue segun pasan los minutos
  const edad = (...v) => ["interpolate", ["linear"], ["get", "m"], ...v], tam = (a, b) => ["interpolate", ["linear"], ["zoom"], 5, a, 9, b];
  mapa.addLayer({ id: "rayosHalo", type: "circle", source: "rayos", paint: { "circle-radius": tam(5, 15), "circle-blur": 1, "circle-color": edad(0, "#fff3b0", 6, "#ffc53d", 12, "#ff8a2b"), "circle-opacity": edad(0, 0.75, 12, 0.22) } });
  mapa.addLayer({ id: "rayos", type: "circle", source: "rayos", paint: { "circle-radius": tam(1.1, 2.6), "circle-color": edad(0, "#ffffff", 6, "#ffe27a", 12, "#ffb45c"), "circle-opacity": edad(0, 1, 12, 0.55) } });
  mapa.addLayer(capaVolumen);
  mapa.setLight({ anchor: "map", position: [1.4, 315, 42], color: "#fff", intensity: 0.42 });
  listo = true;
  document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  prepararMapa();
  if (vistaPedida) cambiarVista(vistaPedida);
});

/* ---------- marcas ---------- */
const PUNTOS = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"];
const angulo = (s) => (Math.atan2(s.ve, s.vn) * 180) / Math.PI;
const confiable = (s) => s && s.conf >= 0.5 && Math.hypot(s.ve, s.vn) >= 8 && !(s.crece > 2 && s.area < 1500);
function marca(html, la, lo, ancla, mover = [0, 0], alTocar) {
  const d = document.createElement("div");
  d.innerHTML = html;
  if (alTocar) d.onclick = alTocar;
  const m = new maplibregl.Marker({ element: d, anchor: ancla, offset: mover }).setLngLat([lo, la]).addTo(mapa);
  marcas.push(m);
  return m;
}
function pintarMarcas() {
  marcas.forEach((m) => m.remove()); marcas = [];
  if (vista === "volumen") {
    for (const k of enMaqueta()) {
      const e = estado?.lugares?.[k], f = e && e.tipo !== "nada";
      const txt = !e ? "" : e.tipo === "aqui" ? "Tormenta en curso" : e.tipo === "viene" ? `Llegada ${hhmm(Date.parse(estado.hora) + e.eta * MIN)}` : condicion(k);
      marca(`<div class="asta${f ? " aviso" : ""}"><div>${LUGARES[k][0]}<small>${txt}</small></div></div>`, LUGARES[k][1], LUGARES[k][2], "bottom", [0, -6]);
    }
    return;
  }
  const cerca = mapa.getZoom() >= 7.6;
  for (const [n, la, lo] of REFERENCIA) marca(`<div class="ciudadM">${n}</div>`, la, lo, "left", [-4, 0]);
  for (const [k, [n, la, lo]] of Object.entries(LUGARES)) {
    const mia = mias.includes(k) || k === lugar;
    if (!mia && !cerca) continue;
    const izq = ["huaquillas", "arenillas", "machala", "pinas"].includes(k), baja = cerca ? { zaruma: -5, portovelo: 7 }[k] || 0 : 0;
    marca(`<div class="ciudadM${mia ? " mia" : ""}${k === lugar ? " activa" : ""}${izq ? " izq" : ""}">${n}</div>`, la, lo, izq ? "right" : "left", [izq ? 5 : -5, baja], () => elegir(k));
  }
  if (!estado) return;
  estado.tormentas.filter((s) => confiable(s) && s.area > 600 && s.lat > -5).sort((a, b) => b.area - a.area).slice(0, 4).forEach((s) => {
    marca(`<div class="rumbo"><svg viewBox="0 0 24 24" style="transform:rotate(${angulo(s)}deg)"><path d="M12 2 20 21l-8-5-8 5z"/></svg><span>${Math.round(Math.hypot(s.ve, s.vn))} km/h</span></div>`, s.lat, s.lon, "center").flecha = true;
  });
}

function prepararMapa() {
  if (!estado || !listo) return;
  cielo.poner(estado);
  t0 = Math.max(cielo.inicio, cielo.ultimo - 60 * MIN); t1 = cielo.ultimo + (estado.proyeccion?.length || 0) * 10 * MIN;
  $("barra").max = Math.max(1, (t1 - t0) / MIN);
  $("barra").style.setProperty("--corte", ((cielo.ultimo - t0) / (t1 - t0)) * 100 + "%");
  mapa.getSource("rayos").setData({ type: "FeatureCollection", features: estado.rayos.map(([m, la, lo]) => ({ type: "Feature", properties: { m }, geometry: { type: "Point", coordinates: [lo, la] } })) });
  pintarMarcas(); ponerTiempo.vivo = null;
  cielo.cargar(cielo.ultimo, cielo.ultimo).then(() => ponerTiempo(cielo.ultimo)).catch(() => {});
}

/* ---------- vista 3D ---------- */
const RADIO3D = 6600, km = (a, b) => Math.hypot((a[1] - b[1]) * 110.6, (a[2] - b[2]) * 111);
function enMaqueta() {
  const l = [lugar];
  for (const k of mias) if (!l.includes(k) && l.every((q) => km(LUGARES[k], LUGARES[q]) > 10.5)) l.push(k);
  return l;
}
let maquetaDe = "";
async function ponerMaqueta() {
  const l = enMaqueta(), id = l.join();
  if (id === maquetaDe) return;
  maquetaDe = id;
  const claros = ["#fffaf0", "#f6eddd", "#e9dfcc", "#fff3df", "#e2dacb", "#f7e6cb"], grises = ["#c9c8c4", "#bdbcb8", "#b1b1ae", "#c4c2bc", "#a9a9a6", "#bfbbb2"], f = [];
  await Promise.all(l.map(async (k) => {
    const d = await (await fetch(`/edificios/${k}.json`)).json(), [lo, la] = d.c, tono = k === lugar ? claros : grises, AMPLIA = RADIO3D / d.r;
    for (const e of d.e) {
      const r = [];
      for (let i = 2; i < e.length; i += 2) r.push([lo + (e[i] * AMPLIA) / 1e6, la + (e[i + 1] * AMPLIA) / 1e6]);
      r.push(r[0]);
      f.push({ type: "Feature", properties: { h: e[0] * 11, c: tono[e[1]] }, geometry: { type: "Polygon", coordinates: [r] } });
    }
  })).catch(() => { maquetaDe = ""; });
  if (maquetaDe === id) mapa.getSource("edificios").setData({ type: "FeatureCollection", features: f });
}
function camara3D(animar) {
  const [, la, lo] = LUGARES[lugar], e = estado?.lugares?.[lugar], s = e && estado.tormentas[e.tormenta];
  // se mira hacia la tormenta
  const rumbo = s ? (Math.atan2(s.lon - lo, s.lat - la) * 180) / Math.PI : 0;
  mapa.flyTo({ center: [lo, la], zoom: innerWidth < 900 ? 10.9 : 11.3, pitch: 63, bearing: rumbo, padding: { top: 120, bottom: 0, left: 0, right: 0 }, duration: animar && !QUIETO ? 1800 : 0, essential: true });
}
let vistaPedida = null;
function cambiarVista(v) {
  if (!listo) { vistaPedida = v; return; } // el mapa aun carga: se cambia apenas este listo
  if (v === vista) return;
  vista = v; document.body.dataset.vista = v;
  document.querySelectorAll(".vistas button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.vista === v));
  const tres = v === "volumen";
  mapa.setLayoutProperty("edificios", "visibility", tres ? "visible" : "none");
  for (const c of ["provincias"]) mapa.setLayoutProperty(c, "visibility", tres ? "none" : "visible");
  if (tres && !girando) { girando = true; antes3D = performance.now(); requestAnimationFrame(girar); }
  if (tres) { mapa.dragRotate.enable(); mapa.touchZoomRotate.enableRotation(); mapa.touchPitch.enable(); ponerMaqueta().then(() => vista === "volumen" && camara3D(true)); }
  else {
    mapa.dragRotate.disable(); mapa.touchZoomRotate.disableRotation(); mapa.touchPitch.disable();
    mapa.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    mapa.fitBounds(ECUADOR, { padding: HOLGURA, pitch: 0, bearing: 0, duration: QUIETO ? 0 : 1200, essential: true });
  }
  pintarMarcas(); ponerTiempo.vivo = null; ponerTiempo(ahoraT);
}
document.querySelectorAll(".vistas button").forEach((b) => (b.onclick = () => cambiarVista(b.dataset.vista)));
let zoomCerca = false;
mapa.on("zoomend", () => { const c = mapa.getZoom() >= 7.6; if (c !== zoomCerca) { zoomCerca = c; if (vista === "satelite") { pintarMarcas(); ponerTiempo.vivo = null; ponerTiempo(ahoraT); } } });

/* ---------- iconos del tiempo ---------- */
const NUBE = "M9 23a5.5 5.5 0 0 1-.6-10.97A7.5 7.5 0 0 1 22.7 11 6 6 0 0 1 23 23Z";
const gotas = (n) => [10, 15.5, 21].slice(0, n).map((x, i) => `<path d="M${x + (n === 1 ? 5 : 0)} ${25 + (i % 2)}l-1.6 4" stroke="#62a8dc" stroke-width="2" stroke-linecap="round"/>`).join("");
function icono(q) {
  const sol = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f5b83d"/>`, luna = (x, y) => `<path d="M${x} ${y}a7 7 0 1 0 7.5 9.6A6 6 0 0 1 ${x} ${y}Z" fill="#d5dae0"/>`;
  const nube = (c) => `<path d="${NUBE}" fill="${c}"/>`;
  return `<svg viewBox="0 0 32 32" fill="none" aria-hidden="true">${{
    sol: sol(16, 16, 8), luna: luna(14, 8), solnube: sol(21, 10, 6) + nube("#dfe3e6"), lunanube: luna(20, 3) + nube("#aab2b8"), nube: nube("#aab2b8"),
    llovizna: nube("#b9c1c7") + gotas(1), lluvia: nube("#98a2a9") + gotas(3), tormenta: nube("#7c868e") + '<path d="m17 19-4.5 6.5h3.6L14.5 31l6-7.5h-3.8L18.5 19Z" fill="#ffd84a"/>',
  }[q]}</svg>`;
}
const cual = (mm, prob, nubes, h) => { const dia = h >= 6 && h < 18; return mm >= 4 && prob >= 30 ? "tormenta" : mm >= 0.3 && prob >= 20 ? "lluvia" : mm >= 0.1 && prob >= 13 ? "llovizna" : nubes >= 70 ? "nube" : nubes >= 25 ? (dia ? "solnube" : "lunanube") : dia ? "sol" : "luna"; };
const NOMBRE = { sol: "Despejado", luna: "Despejado", solnube: "Parcialmente nublado", lunanube: "Parcialmente nublado", nube: "Nublado", llovizna: "Llovizna", lluvia: "Lluvia", tormenta: "Lluvia fuerte" };

/* ---------- panel ---------- */
const dosCifras = (h) => String(h % 24).padStart(2, "0") + ":00";
const tramo = (x) => `${dosCifras(x.ini)} a ${x.fin % 24 === 0 ? "24:00" : dosCifras(x.fin)}`;
const fuerza = (m) => (m >= 25 ? "Muy fuerte" : m >= 8 ? "Fuerte" : m >= 2.5 ? "Moderada" : "Débil");
const ABREV = { norte: "N", noreste: "NE", este: "E", sureste: "SE", sur: "S", suroeste: "SO", oeste: "O", noroeste: "NO" };
const minutos = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
const horaPron = (p) => Math.max(0, Math.floor((Date.now() - Date.parse(p.desde + ":00-05:00")) / 3600000));
function proximaLluvia(p) {
  if (!p?.ventanas) return null;
  const ya = horaPron(p), x = p.ventanas.find((q) => q.fin > ya);
  if (!x) return null;
  const d = Math.floor(x.ini / 24), dia = d === 0 ? "" : d === 1 ? "mañana " : new Date(p.dias[d].fecha + "T12:00").toLocaleDateString("es-EC", { weekday: "short" }) + " ";
  if (x.ini <= ya) {
    let fin = x.fin;
    for (const q of p.ventanas) if (q.ini === fin) fin = q.fin; // la lluvia sigue pasada la medianoche
    return `Desde ahora hasta las ${fin % 24 === 0 ? "24:00" : dosCifras(fin)}${fin > 24 ? " de mañana" : ""}`;
  }
  return `${dia}${tramo(x)}`.replace(/^./, (c) => c.toUpperCase());
}

// clima actual para la etiqueta de la vista 3D
function condicion(k) {
  const p = estado?.pronostico?.[k];
  if (!(p?.temps?.length >= 168)) return "Sin tormenta";
  const h = horaPron(p);
  return `${Math.round(p.temp)} °C · ${NOMBRE[cual(p.horas[h], p.prob[h], p.nubes[h], h % 24)]}`;
}

// los mismos datos sirven para el panel y para el informe en video
function resumen(k) {
  const e = estado.lugares[k], p = estado.pronostico?.[k], base = Date.parse(estado.hora), f = [], alerta = e.tipo !== "nada";
  const mov = e.vel == null ? null : e.vel < 5 ? "Estacionaria" : `${e.vel} km/h ${ABREV[e.rumbo]}`;
  const inten = e.mmh >= 0.5 ? fuerza(e.mmh) : null;
  if (e.tipo === "aqui") {
    if (e.eta === 0) f.push(["Fin estimado", e.brote || !e.dura ? "Sin definir" : e.dura_min ? `> ${hhmm(base + 120 * MIN)}` : hhmm(base + Math.max(e.dura, 20) * MIN)]);
    if (e.eta === 0 && e.dura && !e.brote) f.push(["Duración restante", e.dura_min ? "Más de 2 h" : e.dura <= 20 ? "Menos de 30 min" : minutos(e.dura)]);
    if (inten) f.push(["Intensidad", inten]);
  } else if (e.tipo === "viene") {
    f.push(["Llegada estimada", hhmm(base + e.eta * MIN)], ["Tiempo de llegada", minutos(Math.max(5, Math.round((base + e.eta * MIN - Date.now()) / MIN / 5) * 5))]);
    if (e.dura && !e.brote) f.push(["Duración", e.dura_min ? "Más de 2 h" : minutos(e.dura)]);
    f.push(["Distancia", `${e.dist} km ${ABREV[e.donde] || ""}`]);
    if (inten) f.push(["Intensidad", inten]);
  } else {
    const l = proximaLluvia(p), en = l?.startsWith("Desde ahora");
    f.push(en ? ["Lluvia prevista", l.replace("Desde ahora hasta las", "Hasta")] : ["Próxima lluvia", l || "Sin lluvia en 7 días"]);
    if (e.dist != null && !e.resto) f.push(["Tormenta cercana", `${e.dist} km ${ABREV[e.donde] || ""}`]);
  }
  if (alerta && mov) f.push(["Movimiento", mov]);
  if (alerta && e.tend != null) f.push(["Tendencia", e.tend > 0 ? "En aumento" : e.tend < 0 ? "Debilitándose" : "Estable"]);
  const a = estado.aeropuerto;
  if (k === "santa-rosa" && a && Date.now() - Date.parse(a.hora) < 90 * MIN) f.push([`Aeropuerto, ${hhmm(a.hora)}`, a.texto]);
  return { titulo: e.titulo, texto: e.texto, alerta, filas: f };
}

// rayos a menos de 30 km de la ciudad, contados cada 10 minutos
function pintarRayos() {
  const h = estado.rayos_hist?.[lugar], b = Math.floor(Date.parse(estado.hora) / 600000), e = estado.lugares[lugar];
  $("secRayos").hidden = !h;
  if (!h) return;
  const suma = (n) => Object.entries(h).reduce((s, [q, v]) => s + (+q > b - n ? v : 0), 0), total = suma(144), ini = Date.parse(estado.rayos_inicio);
  const dato = (a, v) => `<div><dt>${a}</dt><dd>${v}</dd></div>`, num = (v) => v.toLocaleString("es-EC");
  $("numRayos").innerHTML = dato("Últimos 10 min", estado.rayos_ok ? num(e.rayos30) : "Sin dato") + dato("Última hora", num(suma(6))) + dato(Date.now() - ini > 23.5 * 3600000 ? "Últimas 24 h" : `Desde las ${hhmm(ini)}`, num(total));
  const l = Array.from({ length: 36 }, (_, i) => h[b - 35 + i] || 0), mx = Math.max(...l);
  $("barRayos").hidden = !mx;
  $("barRayos").innerHTML = mx ? `<div class="barras">${l.map((v) => `<i style="height:${v ? Math.max(6, (v / mx) * 100) : 0}%"></i>`).join("")}</div><div class="eje"><span>${hhmm((b - 35) * 600000)}</span><span>Máximo ${num(mx)} en 10 min</span><span>${hhmm(estado.hora)}</span></div>` : "";
  $("frRayos").textContent = !total ? "Sin rayos a menos de 30 km." : e.rayo_km != null && e.rayos30 ? `A menos de 30 km. El más cercano, a ${Math.round(e.rayo_km)} km.` : "A menos de 30 km.";
}

function pintarInamhi() {
  const a = estado.inamhi?.[lugar], c = $("inamhi");
  if (!a || Date.parse(a.fin) < Date.now()) { c.className = ""; c.innerHTML = `<p>INAMHI: ${estado.inamhi_ok === false ? "sin conexión con el canal oficial" : "sin advertencias vigentes"}</p>`; return; }
  const f = (q) => new Date(q).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
  c.className = "vigente n" + a.nivel;
  c.innerHTML = `<h3>INAMHI: advertencia ${esc(a.grado.toLowerCase())}</h3><p>${esc(a.evento)}. ${Date.parse(a.ini) > Date.now() ? `Desde ${f(a.ini)} hasta` : "Vigente hasta"} ${f(a.fin)}.</p><a href="https://www.inamhi.gob.ec/pronostico/advertencia.pdf" target="_blank" rel="noopener">Documento oficial</a>`;
}

function pintarCiudades() {
  const ver = mias.includes(lugar) ? mias : [...mias, lugar];
  $("misCiudades").innerHTML = ver.map((k) => `<button data-k="${k}" aria-current="${k === lugar}">${LUGARES[k][0]}</button>`).join("") + '<button id="mas" aria-label="Elegir ciudades">+</button>';
  $("misCiudades").querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => elegir(b.dataset.k)));
  $("mas").onclick = () => hojaCiudades();
}

function pintarPanel() {
  $("ciudad").textContent = LUGARES[lugar][0];
  const e = estado?.lugares?.[lugar];
  if (!e) { $("titular").textContent = "Sin datos todavía"; $("detalle").textContent = "La primera lectura llega en unos minutos."; return; }
  const viejo = Date.now() - cielo.ultimo > 60 * MIN && cielo.ultimo;
  if (viejo) { $("titular").textContent = "Datos atrasados"; $("detalle").textContent = `Última imagen recibida: ${hhmm(cielo.ultimo)}.`; $("datos").innerHTML = ""; $("alerta").className = ""; }
  else {
    const r = resumen(lugar);
    $("alerta").className = r.alerta ? "activa" : "";
    $("titular").textContent = r.titulo;
    $("detalle").textContent = r.alerta ? `Lectura de las ${hhmm(estado.hora)}` : r.texto;
    $("datos").innerHTML = r.filas.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("");
  }
  pintarRayos(); pintarInamhi();
  const p = estado.pronostico?.[lugar], hay = p?.temps?.length >= 168;
  $("secModelos").hidden = $("secHoras").hidden = $("secDias").hidden = $("medidas").hidden = !hay;
  if (!hay) { $("cielo").textContent = "Pronóstico no disponible por ahora"; $("grados").textContent = ""; return; }
  const ya = horaPron(p);
  $("grados").innerHTML = `${Math.round(p.temp)}<sup>°C</sup>`;
  $("cielo").textContent = `${e.tipo === "aqui" && e.eta === 0 && !viejo ? "Tormenta" : NOMBRE[cual(p.horas[ya], p.prob[ya], p.nubes[ya], ya % 24)]} · Máx. ${p.dias[0].tmax}° Mín. ${p.dias[0].tmin}°`;
  $("medidas").innerHTML = [["Sensación", `${Math.round(p.sens)} °C`], ["Humedad", `${p.hum} %`], ["Viento", `${Math.round(p.viento)} km/h`], ["Lluvia hoy", `${p.dias[0].prob} %`]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("");
  const l = proximaLluvia(p), v = p.ventanas.find((q) => q.fin > ya), finV = v && p.ventanas.reduce((a, q) => (q.ini === a ? q.fin : a), v.fin), falta = v ? p.horas.slice(Math.max(ya, v.ini), v.ini <= ya ? finV : v.fin).reduce((a, b) => a + b, 0) : 0;
  $("fraseHoy").textContent = l ? `Lluvia prevista: ${l.charAt(0).toLowerCase() + l.slice(1)}, ${falta < 1 ? "menos de 1" : Math.round(falta)} mm` : "Sin lluvia prevista";
  const mx = Math.max(3, ...p.horas.slice(ya, ya + 24));
  let c = "";
  for (let h = ya; h < Math.min(ya + 24, p.horas.length); h++) {
    const m = p.horas[h];
    c += `<div class="hora"><span>${h === ya ? "Ahora" : dosCifras(h)}</span>${icono(h === ya && e.tipo === "aqui" && e.eta === 0 && !viejo ? "tormenta" : cual(m, p.prob[h], p.nubes[h], h % 24))}<b>${p.temps[h]}°</b><div class="col"><i style="height:${(m / mx) * 100}%"></i></div><span class="mm">${m >= 0.1 ? m.toLocaleString("es-EC") : ""}</span><span class="pr">${p.prob[h]}%</span></div>`;
  }
  $("horas").innerHTML = c;
  const mo = Object.entries(p.modelos || {}).map(([n, d]) => [n, d[0]]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]), mm = Math.max(1, ...mo.map((x) => x[1]));
  $("secModelos").hidden = !mo.length;
  $("titModelos").textContent = `Hoy según ${mo.length} modelos`;
  $("modelos").innerHTML = mo.map(([n, v]) => `<div><span>${n}</span><i><b style="width:${(v / mm) * 100}%"></b></i><span>${v < 10 ? v.toLocaleString("es-EC") : Math.round(v)} mm</span></div>`).join("");
  $("dias").innerHTML = p.dias.map((d, i) => {
    const w = p.ventanas.filter((x) => x.ini >= i * 24 && x.ini < i * 24 + 24 && x.fin > ya), nu = p.nubes.slice(i * 24 + 7, i * 24 + 18).reduce((a, b) => a + b, 0) / 11;
    const q = d.med >= 15 ? "tormenta" : d.med >= 2 ? "lluvia" : d.med >= 0.5 ? "llovizna" : nu >= 70 ? "nube" : nu >= 25 ? "solnube" : "sol";
    const n = i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(d.fecha + "T12:00").toLocaleDateString("es-EC", { weekday: "long" }).replace(/^./, (x) => x.toUpperCase());
    return `<div class="dia"><b>${n}</b>${icono(q)}<div><span class="ll">${d.med < 0.5 ? "Sin lluvia" : `${d.med < 10 ? d.med.toLocaleString("es-EC") : Math.round(d.med)} mm`} · ${d.prob}%</span><small>${d.med >= 0.5 && w.length ? w.map(tramo).join(", ") + "<br>" : ""}${d.si} de ${d.de} modelos</small></div><div class="te"><span>${d.tmin}°</span>${d.tmax}°</div></div>`;
  }).join("");
}

function elegir(k) {
  lugar = k; guardar("lugar", k); tipoAntes = estado?.lugares?.[k]?.tipo ?? null;
  pintarCiudades(); pintarPanel();
  if (!listo) return;
  if (vista === "volumen") ponerMaqueta().then(() => vista === "volumen" && camara3D(true));
  pintarMarcas(); ponerTiempo.vivo = null; ponerTiempo(ahoraT);
}
$("asa").onclick = () => $("panel").classList.toggle("abierto");

async function actualizar() {
  try {
    const n = await (await fetch("/api/estado")).json();
    if (n && n.flujos && n.imagen !== estado?.imagen) { parar(); estado = n; if (listo) prepararMapa(); else cielo.poner(n); }
    pintarPanel();
    const t = estado?.lugares?.[lugar]?.tipo ?? null;
    if (tipoAntes === "nada" && t && t !== "nada") avisoDentro(estado.lugares[lugar]);
    tipoAntes = t;
  } catch (e) { if (!estado) { $("titular").textContent = "Sin conexión"; $("detalle").textContent = "Se reintentará en un minuto."; } else console.error(e); }
}

/* ---------- informe en video ---------- */
const guion = (u) => new Promise((ok, mal) => { const s = document.createElement("script"); s.src = u; s.onload = ok; s.onerror = () => mal(new Error("sin conexión")); document.head.append(s); });
$("btnInforme").onclick = () => {
  if (!estado) return;
  parar();
  const paso = 10 * MIN, fin = cielo.ultimo + 60 * MIN, ops = [];
  for (let t = fin; t >= cielo.inicio; t -= paso) ops.unshift(t);
  const op = (sel) => ops.map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${hhmm(t)}${t > cielo.ultimo ? " (proy.)" : ""}</option>`).join("");
  hoja(`<h2 id="hojaTitulo">Informe en video</h2><p>${LUGARES[lugar][0]}. Satélite y datos de la tormenta, listo para WhatsApp.</p>
    <div class="rango"><label>Desde<select id="vDesde">${op(ops.find((t) => t >= cielo.ultimo - 60 * MIN) ?? ops[0])}</select></label><label>Hasta<select id="vHasta">${op(fin)}</select></label></div>
    <div id="vZona"><button class="principal" id="vCrear">Crear video</button><button class="segundo" id="vNo">Cancelar</button></div><p class="resultado" id="vTxt" aria-live="polite"></p>`);
  let vivo = true;
  const salir = () => { vivo = false; cerrar(); };
  $("vNo").onclick = salir;
  $("vCrear").onclick = async () => {
    const desde = +$("vDesde").value, hasta = +$("vHasta").value;
    if (hasta - desde < paso) { $("vTxt").textContent = "La hora final debe ser posterior a la inicial."; return; }
    $("vTxt").textContent = "";
    $("vDesde").disabled = $("vHasta").disabled = true;
    $("vZona").innerHTML = '<progress id="vBarra" max="1" value="0"></progress><button class="segundo" id="vNo">Cancelar</button>';
    $("vNo").onclick = salir;
    try {
      if (!window.Mp4Muxer) await guion("/mp4/mp4-muxer.js");
      if (!window.crearInforme) await guion("/video.js");
      const datos = resumen(lugar), pr = estado.pronostico?.[lugar];
      if (pr?.temp != null) datos.filas.splice(5, datos.filas.length, ["Temperatura", `${Math.round(pr.temp)} °C, sensación ${Math.round(pr.sens)}`]);
      const f = await crearInforme({ cielo, estado, lugar, lugares: LUGARES, mias, limites: await limites, desde, hasta, datos, avance: (v) => $("vBarra") && ($("vBarra").value = v), cancelado: () => !vivo || $("velo").hidden });
      if (!f || !vivo) return;
      const url = URL.createObjectURL(f), texto = `${datos.titulo}. ${estado.lugares[lugar].texto} ${location.origin}`;
      const puede = navigator.canShare?.({ files: [f] });
      $("vZona").innerHTML = `<video src="${url}" controls playsinline muted autoplay loop></video>${puede ? '<button class="principal" id="vEnviar">Compartir por WhatsApp</button>' : ""}<a class="${puede ? "segundo" : "principal"}" id="vGuardar" href="${url}" download="${f.name}" style="display:grid;place-items:center;text-decoration:none">Guardar video</a>`;
      if (puede) $("vEnviar").onclick = () => navigator.share({ files: [f], text: texto }).catch((e) => { if (e.name !== "AbortError") $("vTxt").textContent = "No se pudo compartir. Guarda el video y envíalo desde WhatsApp."; });
    } catch (e) { console.error(e); if ($("vTxt")) $("vTxt").textContent = "No se pudo crear: " + e.message; }
  };
};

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
  hoja(`<h2 id="hojaTitulo">Mis ciudades</h2><p>Elige hasta ${MAX_CIUDADES}. Los avisos llegan para todas ellas.</p><h3>Ciudades</h3>${fichas()}<button class="principal" id="hOk">Guardar</button>`);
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
  hoja(`<h2 id="hojaTitulo">${activo ? "Tus avisos" : "Recibir avisos de tormenta"}</h2>
    <p>${activo ? "Activados en este dispositivo." : "La notificación llega aunque la app esté cerrada."}</p>
    <h3>Ciudades (hasta ${MAX_CIUDADES})</h3>${fichas()}
    <label class="campo"><span>Solo tormentas fuertes<small>Con rayos cerca</small></span><input type="checkbox" id="hMin"${leer("minimo") === "3" ? " checked" : ""}></label>
    <label class="campo"><span>Resumen cada mañana<small>A qué horas puede llover ese día</small></span><input type="checkbox" id="hRes"${leer("resumen") === "0" ? "" : " checked"}></label>
    <button class="principal" id="hSi">${activo ? "Guardar" : "Activar avisos"}</button>
    ${activo ? '<button class="segundo" id="hProbar">Enviarme un aviso de prueba</button><button class="segundo" id="hSonido">Escuchar el sonido</button><button class="segundo" id="hBaja">Desactivar avisos</button>' : '<button class="segundo" id="hNo">Ahora no</button>'}
    <p class="fino">Estimación automática por satélite. No reemplaza los avisos del INAMHI.</p>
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
  const hacePoco = Date.now() - (+leer("luego") || 0) < 86400000;
  if (esIOS && !instalada) { if (manual || !hacePoco) { if (!manual) guardar("luego", Date.now()); hojaInstalarIOS(); } return; }
  if (!hayPush) { if (manual) { hoja('<h2 id="hojaTitulo">Este navegador no permite avisos</h2><p>Abre la app en Chrome (Android) o en Safari con iOS 16.4 o superior.</p><button class="principal" id="hOk">Entendido</button>'); $("hOk").onclick = cerrar; } return; }
  if (!manual && (leer("suscrito") || hacePoco)) return;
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
pintarCiudades(); marcarPunto(); $("ciudad").textContent = LUGARES[lugar][0]; actualizar();
if (activos() && leer("version") !== "2") suscribir().catch(() => {}); // pasa a varias ciudades a quien ya tenia avisos
setInterval(actualizar, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); else parar(); });
setTimeout(() => pedirAvisos(false), 1500);
