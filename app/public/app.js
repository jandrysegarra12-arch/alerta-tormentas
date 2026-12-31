"use strict";
const $ = (id) => document.getElementById(id);
const LUGARES = {
  "santa-rosa": ["Santa Rosa", -3.4488, -79.9595], "machala": ["Machala", -3.2581, -79.9554],
  "pasaje": ["Pasaje", -3.3256, -79.8069], "el-guabo": ["El Guabo", -3.2386, -79.83],
  "arenillas": ["Arenillas", -3.556, -80.064], "huaquillas": ["Huaquillas", -3.476, -80.231],
  "pinas": ["Piñas", -3.681, -79.681], "portovelo": ["Portovelo", -3.716, -79.619], "zaruma": ["Zaruma", -3.691, -79.611],
  "ponce-enriquez": ["Ponce Enríquez", -3.0619, -79.7462], "cuenca": ["Cuenca", -2.8974, -79.0045],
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
let estado = null, tipoAntes = null, instalador = null;
const cielo = new Cielo();

/* ---------- mapa ---------- */
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
const CERCA = 8.2; // unos 110 km a lo ancho en un celular
const esquinas = ([o, s, e, n]) => [[o, n], [e, n], [e, s], [o, s]];
const VACIO = { type: "FeatureCollection", features: [] };
const limites = fetch("/base.json").then((r) => r.json());
// sin graficos 3D (telefonos muy viejos o con WebGL apagado) la app abre igual, sin mapa: `nada` acepta cualquier orden y no hace nada
const nada = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : nada), apply: () => nada, set: () => true });
let hayMapa = true;
const crearMapa = (o) => { try { return new maplibregl.Map(o); } catch (e) { console.error("sin mapa", e); hayMapa = false; return nada; } };
const mapa = crearMapa({
  container: "mapa", center: [LUGARES[lugar][2], LUGARES[lugar][1]], zoom: CERCA, minZoom: 4.6, maxZoom: 16, maxPitch: 0,
  pixelRatio: Math.min(devicePixelRatio || 1, 2), attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, fadeDuration: 0,
  style: {
    version: 8,
    sources: {
      fondo: { type: "image", url: "/fondo.webp", coordinates: esquinas(LIMITES.fondo) },
      eloro: { type: "image", url: "/fondo-eloro.webp", coordinates: esquinas(LIMITES.eloro) },
      limites: { type: "geojson", data: "/base.json", attribution: "GOES-19 NOAA · NASA · INEC (cantones, 2019) · Natural Earth · Sentinel-2 cloudless por EOX (Copernicus 2016) · Pronóstico: Open-Meteo · Mareas: INOCAR · Calles: OpenStreetMap" },
      rayos: { type: "geojson", data: VACIO },
    },
    layers: [
      { id: "mar", type: "background", paint: { "background-color": "#0f2c52" } },
      { id: "fondo", type: "raster", source: "fondo" },
      { id: "vecinos", type: "fill", source: "limites", filter: ["in", ["get", "p"], ["literal", ["PER", "COL", "BRA"]]], paint: { "fill-color": "#0a1420", "fill-opacity": 0.42, "fill-antialias": false } },
      { id: "eloro", type: "raster", source: "eloro", minzoom: 6.6, paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 6.6, 0, 7.6, 1] } },
      { id: "provincias", type: "line", source: "limites", filter: ["==", ["get", "p"], "ECU"], paint: { "line-color": "#0a121a", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 8, 3], "line-opacity": 0.45 } },
      // cantones: linea clara y fina sobre una sombra, para que se note igual sobre nube blanca o azul
      { id: "cantones0", type: "line", source: "limites", minzoom: 7, filter: ["==", ["get", "p"], "CANTON"], paint: { "line-color": "#0a121a", "line-width": 2.2, "line-opacity": 0.28 } },
      { id: "cantones", type: "line", source: "limites", minzoom: 7, filter: ["==", ["get", "p"], "CANTON"], paint: { "line-color": "#fff", "line-width": 1, "line-opacity": 0.62 } },
      { id: "provincias2", type: "line", source: "limites", minzoom: 7, filter: ["==", ["get", "p"], "ECU"], paint: { "line-color": "#fff", "line-width": 1.3, "line-opacity": 0.8 } },
      { id: "pais0", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#0a121a", "line-width": 3, "line-opacity": 0.5 } },
      { id: "pais", type: "line", source: "limites", filter: ["==", ["get", "p"], "PAIS"], paint: { "line-color": "#fff", "line-width": 1.4 } },
    ],
  },
});
mapa.touchZoomRotate.disableRotation(); mapa.touchPitch.disable();
if (!hayMapa) { document.documentElement.classList.add("sinMapa"); $("mapa").innerHTML = "<p>Este equipo no puede mostrar el mapa de nubes. El pronóstico y los avisos funcionan igual.</p>"; }
let listo = false, marcas = [];

/* ---------- tiempo ---------- */
let ahoraT = 0, t0 = 0, t1 = 0, andando = false, marcaReloj = 0, meta = 0;
// primera hora que se puede ver: el inicio de la tormenta si esta sobre la ciudad, o la ultima hora
function inicioTormenta() {
  const de = estado?.lugares?.[lugar]?.tipo === "aqui" && Date.parse(estado.avisos?.[lugar]?.desde || "");
  return de && de < cielo.ultimo ? Math.max(cielo.inicio, de) : null;
}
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
  $("btnProy").hidden = andando || t1 <= cielo.ultimo || ahoraT < cielo.ultimo - 30000 || ahoraT >= t1 - 30000;
  if (simple) refrescarSimple(); else mapa.triggerRepaint();
}
const verRayos = (v) => { if (enCalles) v = false; for (const c of ["rayos", "rayosHalo"]) mapa.setLayoutProperty(c, "visibility", v ? "visible" : "none"); marcas.forEach((m) => m.flecha && (m.getElement().style.display = v ? "" : "none")); };
const ICONO = { play: "M8 5v14l11-7z", pausa: "M7 5h4v14H7zM13 5h4v14h-4z" };
function parar() { andando = false; $("play").querySelector("path").setAttribute("d", ICONO.play); $("play").setAttribute("aria-label", "Reproducir"); if (estado) ponerTiempo(ahoraT, true); }
function avanzar(ahora) {
  if (!andando) return;
  const dt = Math.min(ahora - marcaReloj, 60); marcaReloj = ahora;
  // 13 minutos reales por segundo; una tormenta larga va mas rapido para no pasar de 20 segundos
  const t = Math.min(meta, ahoraT + dt * Math.max(13, (cielo.ultimo - t0) / MIN / 20) * 60);
  ponerTiempo(t); medir(dt);
  if (t >= meta) return parar();
  requestAnimationFrame(avanzar);
}
$("barra").oninput = (e) => { parar(); cielo.cargar(t0, t1).catch(() => {}); ponerTiempo(t0 + e.target.value * MIN, true); };
// reproduce lo observado y se detiene en la ultima imagen; la proyeccion se ve solo si se pide
async function reproducir(desde, hasta) {
  if (!estado) return;
  $("play").querySelector("path").setAttribute("d", ICONO.pausa); $("play").setAttribute("aria-label", "Pausar");
  andando = true; meta = hasta; ponerTiempo(ahoraT, true);
  try { await cielo.cargar(desde, hasta); } catch {}
  if (!andando) return;
  ponerTiempo(desde);
  marcaReloj = performance.now(); requestAnimationFrame(avanzar);
}
$("play").onclick = () => {
  if (andando) return parar();
  const u = cielo.ultimo;
  if (ahoraT > u + MIN && ahoraT < t1 - MIN) reproducir(ahoraT, t1); // quedo a medias de la proyeccion
  else reproducir(ahoraT < u - MIN ? ahoraT : t0, u);
};
$("btnProy").onclick = () => reproducir(Math.max(ahoraT, cielo.ultimo), t1);
// si el celular no alcanza a dibujar fluido, se baja el detalle solo
let lentos = 0;
function medir(dt) {
  if (dt > 250) return; // la app estuvo en pausa
  lentos = dt > 34 ? lentos + 1 : Math.max(0, lentos - 0.5);
  if (lentos < 10) return;
  lentos = 0;
  if (mapa.getPixelRatio() > 1) mapa.setPixelRatio(Math.max(1, mapa.getPixelRatio() - 0.5));
}

/* ---------- capas de nubes ---------- */
const merc = (lo, la) => maplibregl.MercatorCoordinate.fromLngLat([lo, la]);
function cajaZona() { const [s, o, n, e] = cielo.zona, a = merc(o, n), b = merc(e, s); return [a.x, a.y, b.x, b.y]; }
let pintor = null;
const matriz = (a) => a?.defaultProjectionData?.mainMatrix || a;
const capaPlana = { id: "nubes", type: "custom", renderingMode: "2d",
  onAdd: (_, gl) => { pintor = new Pintor(gl, cielo); },
  render: (gl, a) => {
    if (!estado || simple) return;
    try {
      const antes = revisado ? null : muestra(gl);
      pintor.plano(matriz(a), cajaZona(), ahoraT);
      if (antes) revisar(gl, antes);
    } catch (e) { setTimeout(pasarASimple, 0, "error " + e.message); }
  } };
// la primera vez que se dibuja se compara la pantalla antes y despues: si las nubes no aparecen, se usa el dibujo de respaldo
let revisado = false, simple = null;
function muestra(gl) {
  const q = cielo.en(ahoraT); if (!q) return null;
  const { w, h, d } = q.a.imagen, [s, o, n, e] = cielo.zona, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, cv = mapa.getCanvas(), l = [];
  for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
    const p = mapa.unproject([(cv.clientWidth * i) / 8, (cv.clientHeight * j) / 8]), u = (p.lng - o) / (e - o), v = (n - p.lat) / (n - s);
    if (u < 0.1 || u > 0.9 || v < 0.1 || v > 0.9) continue;
    if (TABLA[d[Math.floor(v * h) * w + Math.floor(u * w)] * 4 + 3] >= 200) l.push([Math.floor((W * i) / 8), Math.floor(H - (H * j) / 8)]);
  }
  return l.length >= 6 ? { l, c: leerPuntos(gl, l) } : null; // con cielo despejado no hay nada que comparar
}
const leerPuntos = (gl, l) => l.map(([x, y]) => { const p = new Uint8Array(4); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; });
function revisar(gl, { l, c }) {
  revisado = true;
  const d = leerPuntos(gl, l), dif = d.reduce((s, p, i) => s + Math.abs(p[0] - c[i][0]) + Math.abs(p[1] - c[i][1]) + Math.abs(p[2] - c[i][2]), 0) / l.length;
  if (dif < 12) setTimeout(pasarASimple, 0, "sin nubes en pantalla"); else informarNubes("bien");
}
function pasarASimple(motivo) {
  if (simple) return;
  const [s, o, n, e] = cielo.zona;
  simple = new PintorSimple(cielo); simple.pintar(ahoraT);
  mapa.addSource("nubesSimple", { type: "canvas", canvas: simple.lienzo, animate: false, coordinates: esquinas([o, s, e, n]) });
  mapa.addLayer({ id: "nubesSimple", type: "raster", source: "nubesSimple", paint: { "raster-fade-duration": 0 } }, "provincias");
  refrescarSimple(true); informarNubes(motivo);
}
function refrescarSimple(forzar) {
  if (!simple || !(simple.pintar(ahoraT) || forzar)) return;
  const f = mapa.getSource("nubesSimple"); f.play(); mapa.once("render", () => f.pause()); mapa.triggerRepaint();
}
// se anota si el mapa se dibuja bien en este modelo de telefono; no lleva datos de la persona
function informarNubes(r) {
  let g = ""; try { const gl = mapa.painter.context.gl, x = gl.getExtension("WEBGL_debug_renderer_info"); g = gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER); } catch {}
  const t = `${r} · ${g}`.slice(0, 150);
  if (leer("nubes") !== t) { guardar("nubes", t); registrar({ cambio: true, nubes: t }); }
}
mapa.on("load", () => {
  mapa.addLayer(capaPlana, "provincias");
  // cada rayo es un destello: blanco si acaba de caer, ambar y mas tenue segun pasan los minutos
  const edad = (...v) => ["interpolate", ["linear"], ["get", "m"], ...v], tam = (a, b) => ["interpolate", ["linear"], ["zoom"], 5, a, 9, b];
  mapa.addLayer({ id: "rayosHalo", type: "circle", source: "rayos", paint: { "circle-radius": tam(5, 15), "circle-blur": 1, "circle-color": edad(0, "#fff3b0", 6, "#ffc53d", 12, "#ff8a2b"), "circle-opacity": edad(0, 0.75, 12, 0.22) } });
  mapa.addLayer({ id: "rayos", type: "circle", source: "rayos", paint: { "circle-radius": tam(1.1, 2.6), "circle-color": edad(0, "#ffffff", 6, "#ffe27a", 12, "#ffb45c"), "circle-opacity": edad(0, 1, 12, 0.55) } });
  listo = true;
  document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  prepararMapa();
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
// cuanto subir o bajar cada nombre para que dos ciudades cercanas no se encimen: l = [{ k, y, izq }]
function separar(l, alto) {
  const mover = {};
  for (const lado of [true, false]) {
    const g = l.filter((q) => q.izq === lado).sort((a, b) => a.y - b.y);
    let antes = -1e9;
    const p = g.map((q) => (antes = Math.max(q.y, antes + alto))), medio = g.reduce((s, q, i) => s + p[i] - q.y, 0) / (g.length || 1);
    g.forEach((q, i) => (mover[q.k] = Math.round(p[i] - q.y - medio)));
  }
  return mover;
}
const A_LA_IZQUIERDA = ["huaquillas", "arenillas", "machala", "pinas"];
function pintarMarcas() {
  marcas.forEach((m) => m.remove()); marcas = [];
  if (!hayMapa) return;
  const cerca = mapa.getZoom() >= 7.6;
  for (const [n, la, lo] of REFERENCIA) if (n !== "Cuenca" || !(cerca || mias.includes("cuenca") || lugar === "cuenca")) marca(`<div class="ciudadM">${n}</div>`, la, lo, "left", [-4, 0]);
  const juntas = cerca ? {} : separar([...new Set([...mias, lugar])].map((k) => ({ k, y: mapa.project([LUGARES[k][2], LUGARES[k][1]]).y, izq: A_LA_IZQUIERDA.includes(k) })), 19);
  for (const [k, [n, la, lo]] of Object.entries(LUGARES)) {
    const mia = mias.includes(k) || k === lugar;
    if (!mia && !cerca) continue;
    const izq = A_LA_IZQUIERDA.includes(k), baja = cerca ? { zaruma: -5, portovelo: 7 }[k] || 0 : 0;
    marca(`<div class="ciudadM${mia ? " mia" : ""}${k === lugar ? " activa" : ""}${izq ? " izq" : ""}"><span style="transform:translateY(${juntas[k] || 0}px)">${n}</span></div>`, la, lo, izq ? "right" : "left", [izq ? 5 : -5, baja], () => elegir(k));
  }
  if (!estado) return;
  estado.tormentas.filter((s) => confiable(s) && s.area > 600 && s.lat > -5).sort((a, b) => b.area - a.area).slice(0, 4).forEach((s) => {
    marca(`<div class="rumbo"><svg viewBox="0 0 24 24" style="transform:rotate(${angulo(s)}deg)"><path d="M12 2 20 21l-8-5-8 5z"/></svg><span>${Math.round(Math.hypot(s.ve, s.vn))} km/h</span></div>`, s.lat, s.lon, "center").flecha = true;
  });
}

function prepararMapa() {
  if (!estado || !listo) return;
  cielo.poner(estado);
  ponerRango();
  mapa.getSource("rayos").setData({ type: "FeatureCollection", features: estado.rayos.map(([m, la, lo]) => ({ type: "Feature", properties: { m }, geometry: { type: "Point", coordinates: [lo, la] } })) });
  pintarMarcas(); pintarYo(); ponerTiempo.vivo = null;
  traerUltima(0, (prepararMapa.t = (prepararMapa.t || 0) + 1));
}
function traerUltima(vez, vuelta) {
  cielo.cargar(cielo.ultimo, cielo.ultimo).then(() => ponerTiempo(cielo.ultimo)).catch((e) => {
    // la imagen puede tardar unos segundos en estar lista: se intenta otras dos veces
    if (vez < 2) setTimeout(() => prepararMapa.t === vuelta && traerUltima(vez + 1, vuelta), 4000); else informarNubes("sin imagen: " + e.message);
  });
}
function ponerRango() {
  t0 = Math.max(cielo.inicio, Math.min(cielo.ultimo - 60 * MIN, (inicioTormenta() ?? Infinity) - 10 * MIN)); t1 = cielo.ultimo + (estado.proyeccion?.length || 0) * 10 * MIN;
  $("barra").max = Math.max(1, (t1 - t0) / MIN);
  $("barra").style.setProperty("--corte", ((cielo.ultimo - t0) / (t1 - t0)) * 100 + "%");
}

let zoomCerca = true;
mapa.on("zoomend", () => { const c = mapa.getZoom() >= 7.6; if (c !== zoomCerca) { zoomCerca = c; pintarMarcas(); ponerTiempo.vivo = null; ponerTiempo(ahoraT); } });

/* ---------- mi ubicacion ---------- */
// se lee una sola vez al abrir la app o al tocar el boton; no se sigue a la persona ni se envia al servidor
let aqui = null, marcaYo = null;
const kmEntre = (la, lo, a, o) => Math.hypot((a - la) * 110.6, (o - lo) * 111.32 * Math.cos((la * Math.PI) / 180));
const hacia = (la, lo, a, o) => PUNTOS[Math.round(((Math.atan2((o - lo) * Math.cos((la * Math.PI) / 180), a - la) * 180) / Math.PI + 360) / 45) % 8];
function rayoDeMi() {
  if (!aqui || !estado?.rayos_ok) return null;
  let m = null;
  for (const [min, la, lo] of estado.rayos) { const km = kmEntre(aqui.la, aqui.lo, la, lo); if (!m || km < m.km) m = { km, la, lo, t: Date.parse(estado.hora) - min * MIN }; }
  return m && m.km <= 150 ? { ...m, donde: hacia(aqui.la, aqui.lo, m.la, m.lo) } : null;
}
const enKm = (km) => (km < 1 ? "menos de 1 km" : `${Math.round(km)} km`);
function pintarYo() {
  if (!aqui || !listo) return;
  if (!marcaYo) { const d = document.createElement("div"); d.className = "yo"; d.setAttribute("aria-label", "Tu ubicación"); marcaYo = new maplibregl.Marker({ element: d }); }
  marcaYo.setLngLat([aqui.lo, aqui.la]).addTo(mapa);
}
function ubicar(manual, alListo, alFallar) {
  ubicar.t = Date.now();
  if (!navigator.geolocation) { if (manual) avisoBreve("Este navegador no da la ubicación."); return; }
  if (manual) $("btnYo").setAttribute("aria-busy", "true");
  navigator.geolocation.getCurrentPosition((p) => {
    $("btnYo").removeAttribute("aria-busy"); $("btnYo").setAttribute("aria-pressed", "true");
    aqui = { la: p.coords.latitude, lo: p.coords.longitude }; guardar("ubicacion", "1");
    if (estado) { pintarYo(); pintarPanel(); }
    alListo?.();
    if (manual) mapa.easeTo({ center: [aqui.lo, aqui.la], zoom: Math.max(mapa.getZoom(), 9), duration: QUIETO ? 0 : 700 });
  }, (e) => {
    $("btnYo").removeAttribute("aria-busy");
    if (e.code === 1) guardar("ubicacion", "");
    const decir = alFallar || (manual && avisoBreve);
    if (decir) decir(e.code === 1 ? (esIOS ? "La ubicación está bloqueada. Se permite en Ajustes, Privacidad y seguridad, Localización, Sitios web de Safari." : "La ubicación está bloqueada. Permítela en los permisos de esta página.") : "No se pudo obtener la ubicación. Inténtalo otra vez.");
  }, { enableHighAccuracy: false, maximumAge: 5 * MIN, timeout: 12000 });
}
$("btnYo").onclick = () => ubicar(true);
// se ofrece al entrar, despues de los avisos; si la persona no quiere, se vuelve a ofrecer a la semana
function pedirUbicacion() {
  if (!navigator.geolocation || leer("ubicacion") || Date.now() - (+leer("luegoUbi") || 0) < 7 * 86400000 || !$("velo").hidden || document.hidden || (esIOS && !instalada) || !leer("lugares")) return;
  guardar("luegoUbi", Date.now());
  hoja(`<h2 id="hojaTitulo">Activar tu ubicación</h2><p>Para decirte a qué distancia de ti cayó el rayo más cercano y mostrarte en el mapa.</p>
    <p>Se usa solo mientras la app está abierta y no sale de tu teléfono.${esIOS ? " Cuando el iPhone pregunte, elige <b>Permitir al usar la app</b>." : esMovil ? " Cuando pregunte, elige <b>Mientras se usa la app</b>." : ""}</p>
    <button class="principal" id="hOk">Activar ubicación</button><button class="segundo" id="hNo">Ahora no</button><p class="resultado" id="hTxt" aria-live="polite"></p>`);
  const decir = (t) => { if ($("hTxt")) $("hTxt").textContent = t; };
  $("hNo").onclick = cerrar;
  $("hOk").onclick = () => { decir("Un momento…"); ubicar(false, () => { decir("Listo."); setTimeout(cerrar, 900); }, decir); };
}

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

// nivel de la tormenta sobre la ciudad, con los colores de la nube en el mapa, y que puede dejar. VECES es lo que se midio: cuantas veces
// llovio con cada nivel en 5 940 observaciones de ocho aeropuertos, entre diciembre de 2025 y diciembre de 2026
const GRADOS = ["Sin tormenta", "Débil", "Moderada", "Fuerte", "Extrema"];
const SIGNIFICA = ["", "Nube que empieza o se deshace. Puede dejar lluvia débil.", "Tormenta formada. Puede dejar lluvia fuerte y algunos rayos.",
  "Nube muy alta o con muchos rayos. A menudo deja lluvia fuerte.", "La más intensa. Casi siempre llueve, por lo general fuerte y con rayos."];
const VECES = ["", "1 de cada 3 veces", "1 de cada 3 veces", "6 de cada 10 veces", "9 de cada 10 veces"];
function pintarGrado(g) {
  $("grado").hidden = !g;
  if (g) $("grado").innerHTML = `<p>Nivel de tormenta: <b>${GRADOS[g].toLowerCase()}</b>, ${g} de 4</p><ol aria-hidden="true">${[1, 2, 3, 4].map((n) => `<li${n === g ? ' class="ya"' : ""}><i${n <= g ? ` style="background:var(--n${n})"` : ""}></i>${GRADOS[n]}</li>`).join("")}</ol><p class="suave">${SIGNIFICA[g]}</p>`;
}
// probabilidad de cinco en cinco: mas detalle seria aparentar una precision que no existe
const de5 = (p) => Math.round(p / 5) * 5;
const de10 = (t) => Math.round(t / (10 * MIN)) * 10 * MIN; // las horas estimadas van de diez en diez minutos, igual que en los avisos
// las cifras que responden lo principal: cuando llega o termina, si va a llover y donde estan los rayos
function clavesDe(e, p) {
  const base = Date.parse(estado.hora), l = [], mx = e.h60 ? de5(Math.max(...e.h60)) : null, o = estado.aeropuertos?.[lugar];
  if (e.tipo === "viene" || (e.tipo === "aqui" && e.activa)) { const t = base + (e.tipo === "viene" ? e.eta : e.activa) * MIN; l.push(["Llega en", minutos(Math.max(5, Math.round((t - Date.now()) / MIN / 5) * 5)), `a las ${hhmm(de10(t))}`]); }
  else if (e.tipo === "aqui" && e.eta === 0) { const sin = e.brote || !e.dura; l.push(["Termina", sin ? "Sin definir" : hhmm(de10(base + (e.dura_min ? 120 : Math.max(e.dura, 20)) * MIN)), sin ? "todavía crece" : e.dura_min ? "o más tarde" : "aproximado"]); }
  if (o?.mm > 0 && !o.de && Date.now() - Date.parse(o.hora) < 40 * MIN) l.push(["Cae ahora", `${o.mm < 10 ? o.mm.toLocaleString("es-EC") : Math.round(o.mm)} mm`, `por hora, ${hhmm(o.hora)}`]);
  // si ya llueve, un porcentaje se leeria como si faltara empezar
  if (e.llueve) { if (l.at(-1)?.[0] !== "Cae ahora") l.push(["Lluvia", "Ahora", e.llueve.de === "gente" ? `según ${e.llueve.n} persona${e.llueve.n > 1 ? "s" : ""}` : e.llueve.de === "INAMHI" ? "según la estación" : "según el aeropuerto"]); }
  else if (mx != null) l.push(["Lluvia", `${mx} %`, "próxima hora"]);
  if (e.tipo !== "nada" && e.rayos30) l.push(["Rayo", `${Math.max(1, Math.round(e.rayo_km))} km`, "más cercano"]);
  else if (e.tipo === "nada" && p?.ventanas) {
    const ya = horaPron(p), x = p.ventanas.find((q) => q.fin > ya), en = x && x.ini <= ya, fin = x && (x.fin % 24 ? dosCifras(x.fin) : "24:00");
    l.push(!x ? ["Próxima lluvia", "Ninguna", "en 7 días"] : en && mx >= 40 ? ["Fin previsto", fin, "según los modelos"] : en ? ["Próxima lluvia", "Hoy", `hasta las ${fin}`]
      : ["Próxima lluvia", dosCifras(x.ini), x.ini < 24 ? "hoy" : x.ini < 48 ? "mañana" : new Date(p.dias[Math.floor(x.ini / 24)].fecha + "T12:00").toLocaleDateString("es-EC", { weekday: "long" })]);
  }
  return l.slice(0, 3);
}

// los mismos datos sirven para el panel y para el informe en video
function resumen(k) {
  const e = estado.lugares[k], p = estado.pronostico?.[k], base = Date.parse(estado.hora), f = [], alerta = e.tipo !== "nada";
  const mov = e.vel == null ? null : e.vel < 5 ? "Estacionaria" : `${e.vel} km/h ${ABREV[e.rumbo]}`;
  const inten = e.mmh >= 0.5 ? fuerza(e.mmh) : null;
  const ext = e.clase === "exterior";
  if (e.tipo === "aqui") {
    if (ext && e.activa) f.push(["Llegada de la tormenta", hhmm(base + e.activa * MIN)]);
    const de = Date.parse(estado.avisos?.[k]?.desde || "");
    if (e.eta === 0 && de) f.push([ext ? "Bajo la nube desde" : "Inicio", hhmm(Math.round(de / (10 * MIN)) * 10 * MIN)]);
    if (e.eta === 0) f.push(["Fin estimado", e.brote || !e.dura ? "Sin definir" : e.dura_min ? `> ${hhmm(base + 120 * MIN)}` : hhmm(base + Math.max(e.dura, 20) * MIN)]);
    if (e.eta === 0 && e.dura && !e.brote) f.push(["Duración restante", e.dura_min ? "Más de 2 h" : e.dura <= 20 ? "Menos de 30 min" : minutos(e.dura)]);
    if (inten) f.push(["Lluvia estimada", inten]);
  } else if (e.tipo === "viene") {
    f.push(["Llegada estimada", hhmm(base + e.eta * MIN)], ["Tiempo de llegada", minutos(Math.max(5, Math.round((base + e.eta * MIN - Date.now()) / MIN / 5) * 5))]);
    if (e.dura && !e.brote) f.push(["Duración", e.dura_min ? "Más de 2 h" : minutos(e.dura)]);
    f.push(["Distancia", `${e.dist} km ${ABREV[e.donde] || ""}`]);
    if (inten) f.push(["Lluvia estimada", inten]);
  } else {
    const l = proximaLluvia(p), en = l?.startsWith("Desde ahora");
    f.push(en ? ["Lluvia prevista", l.replace("Desde ahora hasta las", "Hasta")] : ["Próxima lluvia", l || "Sin lluvia en 7 días"]);
    if (e.dist != null && !e.resto) f.push(["Tormenta cercana", `${e.dist} km ${ABREV[e.donde] || ""}`]);
  }
  if (alerta && e.rayos30) f.push(["Rayo más cercano", `${Math.max(1, Math.round(e.rayo_km))} km`]);
  if (alerta && mov) f.push(["Movimiento", mov]);
  if (alerta && e.tend != null) f.push(["Tendencia", e.tend > 0 ? "En aumento" : e.tend < 0 ? "Debilitándose" : "Estable"]);
  const a = estado.aeropuertos?.[k];
  if (a && Date.now() - Date.parse(a.hora) < 90 * MIN) f.push([`${a.de ? `Estación de ${LUGARES[a.de][0]}, a ${a.km} km` : a.fuente ? "Estación del INAMHI" : "Aeropuerto"}, ${hhmm(a.hora)}`, a.texto]);
  return { titulo: e.titulo, texto: e.texto, alerta, grado: e.grado, ext, filas: f };
}

// rayos a menos de 30 km de la ciudad, contados cada 10 minutos
function pintarRayos() {
  const h = estado.rayos_hist?.[lugar], b = Math.floor(Date.parse(estado.hora) / 600000), e = estado.lugares[lugar];
  $("secRayos").hidden = !h;
  if (!h) return;
  const y = rayoDeMi();
  $("rayoYo").hidden = !aqui || !estado.rayos_ok;
  $("rayoYo").textContent = y ? `El más cercano a tu ubicación cayó a ${enKm(y.km)} al ${y.donde}, a las ${hhmm(y.t)}.` : "Sin rayos a menos de 150 km de tu ubicación en los últimos 12 minutos.";
  const suma = (n) => Object.entries(h).reduce((s, [q, v]) => s + (+q > b - n ? v : 0), 0), total = suma(144), ini = Date.parse(estado.rayos_desde?.[lugar] || estado.rayos_inicio);
  const dato = (a, v) => `<div><dt>${a}</dt><dd>${v}</dd></div>`, num = (v) => v.toLocaleString("es-EC");
  $("numRayos").innerHTML = dato("Últimos 10 min", estado.rayos_ok ? num(e.rayos30) : "Sin dato") + dato("Última hora", num(suma(6))) + dato(Date.now() - ini > 23.5 * 3600000 ? "Últimas 24 h" : `Desde las ${hhmm(ini)}`, num(total));
  const l = Array.from({ length: 36 }, (_, i) => h[b - 35 + i] || 0), mx = Math.max(...l);
  $("barRayos").hidden = !mx;
  $("barRayos").innerHTML = mx ? `<div class="barras">${l.map((v) => `<i style="height:${v ? Math.max(6, (v / mx) * 100) : 0}%"></i>`).join("")}</div><div class="eje"><span>${hhmm((b - 35) * 600000)}</span><span>Máximo ${num(mx)} en 10 min</span><span>${hhmm(estado.hora)}</span></div>` : "";
  $("frRayos").textContent = !total ? "Sin rayos a menos de 30 km." : e.rayo_km != null && e.rayos30 ? `A menos de 30 km. El más cercano, a ${Math.round(e.rayo_km)} km.` : "A menos de 30 km.";
}

/* ---------- proxima hora ---------- */
function pintarHora() {
  const e = estado.lugares[lugar], h = e.h60;
  $("secHora").hidden = !h;
  if (!h) return;
  const base = Date.parse(estado.hora);
  $("frHora").textContent = e.frase60;
  // llueve segun alguien en la ciudad, pero el satelite no lo ve claro: esos porcentajes contradirian la lluvia
  const sin = $("barHora").hidden = $("barHora").nextElementSibling.hidden = !!e.llueve && Math.max(...h) < 40;
  if (sin) return;
  $("barHora").innerHTML = h.map(de5).map((p, i) => { const m = e.mm60[i]; return `<span class="${m >= 8 ? "f" : m >= 2.5 ? "m" : ""}"><div><i style="height:${e.llueve && !i ? 100 : p}%"></i></div><b>${e.llueve && !i ? "Sí" : `${p}%`}</b>${i ? hhmm(base + i * 10 * MIN) : "Ahora"}</span>`; }).join("");
}

/* ---------- reportes de lluvia ---------- */
let gente = {}, mio = {}, vista = "Ahora";
const yo = () => { let q = leer("yo"); if (!q) { q = (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, "").slice(0, 24); guardar("yo", q); } return q; };
// siempre a la vista, en el mismo lugar y con el mismo titulo
// un reporte cada quince minutos: durante el primer minuto se puede cambiar, despues se dice cuanto falta
const ESPERA = 15 * MIN; // el mismo plazo que en el servidor
function pintarGente() {
  const g = gente[lugar];
  const [k, t] = Object.entries(mio).sort((a, b) => b[1] - a[1])[0] || [], pasa = Date.now() - (t || 0), hace = pasa < ESPERA, cambia = pasa < MIN && k === lugar;
  const [rk, rv] = (leer("reporte") || "").split("|");
  $("prGente").textContent = `Reportar lluvia en ${LUGARES[lugar][0]}`;
  for (const b of $("respuestas").children) { b.disabled = hace && !cambia; b.setAttribute("aria-pressed", hace && k === lugar && rk === lugar && rv === b.dataset.v); }
  const cuenta = g?.n ? `${g.si} de ${g.n} ${g.n === 1 ? "persona reporta" : "personas reportan"} lluvia en los últimos 40 minutos.` : "";
  $("txGente").textContent = cambia ? "Registrado. Gracias. Puedes cambiarlo durante un minuto."
    : hace ? `${k === lugar ? "Reporte registrado" : `Reportaste en ${LUGARES[k]?.[0]}`} a las ${hhmm(t)}. Podrás reportar otra vez en ${Math.ceil((ESPERA - pasa) / MIN)} min.`
    : cuenta || "Responde solo si estás en la ciudad. Ayuda a corregir el pronóstico.";
}
async function reportar(k, v, origen = "app") {
  const r = await mandar("/api/reporte", { lugar: k, v, yo: yo(), origen });
  if (r.gente) gente[k] = r.gente;
  mio[k] = r.t ? r.t * 1000 : Date.now(); guardar("reporte", `${k}|${v}`); pintarGente();
}
$("respuestas").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  for (const x of $("respuestas").children) x.disabled = true;
  try { await reportar(lugar, +b.dataset.v); } catch (x) { pintarGente(); $("txGente").textContent = "No se registró: " + x.message; }
};
// ¿Llovio hoy?: de noche, en las ciudades sin aeropuerto ni estacion que lo observe. Una respuesta por dia, sin notificacion
const CON_ESTACION = ["santa-rosa", "cuenca", "huaquillas", "portovelo"];
function pintarLlovio() {
  const l = new Date(Date.now() - 5 * 3600000), clave = `${l.toISOString().slice(0, 10)}|${lugar}`;
  $("secLlovio").hidden = l.getUTCHours() < 18 || CON_ESTACION.includes(lugar) || !mias.includes(lugar) || (leer("llovio") || "").split(",").includes(clave);
  $("prLlovio").textContent = `¿Llovió hoy en ${LUGARES[lugar][0]}?`;
}
$("llovio").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const l = [...$("llovio").children], k = lugar, dia = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10); l.forEach((x) => (x.disabled = true)); b.setAttribute("aria-pressed", "true");
  try {
    await mandar("/api/llovio", { lugar: k, v: +b.dataset.v, yo: yo() });
    $("txLlovio").textContent = "Gracias. Queda anotado para comprobar el pronóstico de hoy.";
    guardar("llovio", [...(leer("llovio") || "").split(",").filter((x) => x.startsWith(dia)), `${dia}|${k}`].join(","));
    setTimeout(() => { $("secLlovio").hidden = true; l.forEach((x) => { x.disabled = false; x.removeAttribute("aria-pressed"); }); $("txLlovio").textContent = "Un toque al día. Sirve para comprobar si el pronóstico acertó."; pintarLlovio(); }, 2500);
  } catch (x) { $("txLlovio").textContent = "No se registró: " + x.message; l.forEach((y) => { y.disabled = false; y.removeAttribute("aria-pressed"); }); }
};
const leerGente = () => Promise.all([fetch("/api/gente").then((r) => r.json()), fetch(`/api/mio?yo=${yo()}`).then((r) => r.json())]).then(([g, m]) => {
  const { _: p, ...l } = m;
  gente = g; for (const k in l) mio[k] = Math.max(mio[k] || 0, l[k] * 1000);
  pintarGente();
  // si se le pregunto hace poco y no ha respondido, la pregunta sale al abrir la app, entre por donde entre
  if (p && p.t * 1000 > (+leer("pregVista") || 0) && !preguntando() && !$("cTomar")?.offsetParent) hojaPregunta(p.lugar); // sin tapar un reporte a medias
  leerGente.fallas = 0;
}).catch(() => {
  // al despertar el telefono la red puede tardar: se reintenta dos veces
  if ((leerGente.fallas = (leerGente.fallas || 0) + 1) <= 2) setTimeout(leerGente, 2500);
});
// se abre al tocar la notificacion que pregunta
const preguntando = () => !$("velo").hidden && !!$("hResp");
function hojaPregunta(k) {
  if (!LUGARES[k]) return;
  if (!$("velo").hidden && $("hojaTitulo")?.textContent === "Activar tu ubicación") guardar("luegoUbi", ""); // se ofrece despues
  hoja(`<h2 id="hojaTitulo">¿Está lloviendo justo ahora en ${LUGARES[k][0]}?</h2><p>Tu respuesta nos ayuda a mejorar el pronóstico.</p><div class="opciones" id="hResp"><button data-v="2">Sí, llueve fuerte</button><button data-v="1">Sí, llueve poco</button><button data-v="0">No está lloviendo</button></div><button class="segundo" id="hOmitir">Omitir</button><button class="segundo" id="hNo">No estoy en ${LUGARES[k][0]}</button><p class="resultado" id="hEst" aria-live="polite"></p>`, true);
  $("hResp").onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const l = $("hResp").querySelectorAll("button"); l.forEach((x) => (x.disabled = true)); b.setAttribute("aria-pressed", "true");
    try { await reportar(k, +b.dataset.v, "aviso"); $("hEst").textContent = "Gracias. Respuesta registrada."; setTimeout(cerrar, 1400); }
    catch (x) { $("hEst").textContent = "No se registró: " + x.message; l.forEach((x) => (x.disabled = false)); b.removeAttribute("aria-pressed"); }
  };
  $("hOmitir").onclick = cerrar;
  $("hNo").onclick = () => (activos() ? hojaActivar() : cerrar()); // ahi se cambia la ciudad donde vive
}

// la notificacion tocada queda anotada: si el telefono abre la app sin pasarle el mensaje, la pregunta sale igual
async function preguntaTocada() {
  try {
    const c = await caches.open("tocada"), r = await c.match("/tocada"); if (!r) return;
    await c.delete("/tocada");
    const { k, t } = await r.json();
    if (Date.now() - t < 10 * MIN && !preguntando()) hojaPregunta(k);
  } catch {}
}

/* ---------- mi viaje ---------- */
const EN_RUTA = { uzhcurrumi: "Uzhcurrumi", "santa-isabel": "Santa Isabel", giron: "Girón", saracay: "Saracay", chaucha: "Chaucha", soldados: "Soldados", guanazan: "Guanazán" };
let rutas = null;
async function pintarViaje() {
  const p0 = estado.pronostico?.[lugar];
  $("secViaje").hidden = !p0 || !estado.ruta;
  if ($("secViaje").hidden) return;
  const op = (l, v) => l.map(([a, b]) => `<option value="${a}"${a === v ? " selected" : ""}>${b}</option>`).join(""), ciudades = Object.entries(LUGARES).map(([k, v]) => [k, v[0]]);
  if (!$("vjDe").options.length) {
    const [a, b] = (leer("viaje") || "").split(","), de = LUGARES[a] ? a : mias[0];
    $("vjDe").innerHTML = op(ciudades, de); $("vjA").innerHTML = op(ciudades, LUGARES[b] && b !== de ? b : mias.find((k) => k !== de) || (de === "machala" ? "santa-rosa" : "machala"));
    $("vjDe").onchange = $("vjA").onchange = $("vjHora").onchange = pintarViaje;
  }
  // salidas cada media hora, hasta 24 horas adelante
  const media = 30 * MIN, prim = Math.ceil(Date.now() / media) * media, antes = +$("vjHora").value, hoy = new Date().toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
  $("vjHora").innerHTML = op([[0, "Ahora"], ...Array.from({ length: 48 }, (_, i) => { const t = prim + i * media; return [t, hhmm(t) + (new Date(t).toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" }) === hoy ? "" : " mañana")]; })], antes >= prim ? antes : 0);
  const de = $("vjDe").value, a = $("vjA").value;
  if (de === a) { $("frViaje").textContent = "Elige dos ciudades distintas."; $("paradas").innerHTML = ""; return; }
  guardar("viaje", `${de},${a}`);
  try { rutas ||= await (await fetch("/rutas.json")).json(); } catch { $("frViaje").textContent = "Sin conexión."; return; }
  let l = rutas[`${de}|${a}`], total;
  if (l) total = l.at(-1)[1]; else { l = rutas[`${a}|${de}`]; total = l.at(-1)[1]; l = l.map(([k, m]) => [k, total - m]).reverse(); }
  l = l.filter(([k, m], i) => i === 0 || i === l.length - 1 || (m >= 8 && total - m >= 8));
  const sale = +$("vjHora").value || Date.now(), base = Date.parse(estado.hora), ini = Date.parse(p0.desde + ":00-05:00");
  const filas = l.map(([k, m]) => {
    const t = sale + m * MIN, cerca = (t - base) / (10 * MIN), s = estado.lugares[k]?.h60 || estado.ruta[k]?.h60, q = estado.ruta[k] || estado.pronostico[k];
    // dentro de la hora manda el satelite; despues va pasando a los modelos
    const w = !s ? 0 : cerca <= 6 ? 1 : Math.exp((6 - cerca) / 6), pm = q.prob?.[Math.floor((t - ini) / 3600000)];
    const p = w === 1 ? s[Math.max(0, Math.round(cerca))] : pm == null ? null : Math.round(w * (s?.[6] || 0) + (1 - w) * pm);
    return { n: LUGARES[k]?.[0] || EN_RUTA[k], t, p };
  }).filter((f) => f.p != null);
  const moja = filas.filter((f) => f.p >= 30), dura = total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${total % 60 ? (total % 60) + " min" : ""}`.trim();
  $("frViaje").textContent = `${moja.length ? `Lluvia probable en ${moja.map((f) => `${f.n} (${hhmm(f.t)})`).join(", ")}` : "Sin lluvia probable en el trayecto"}. Unos ${dura} sin tráfico.`;
  $("paradas").innerHTML = filas.map((f) => `<li><span>${hhmm(f.t)}</span><b>${f.n}</b><span class="${f.p >= 30 ? "si" : ""}">${f.p}%</span></li>`).join("");
}

function pintarInamhi() {
  const a = estado.inamhi?.[lugar], c = $("inamhi");
  if (!a || Date.parse(a.fin) < Date.now()) { c.className = ""; c.innerHTML = `<p>INAMHI: ${estado.inamhi_ok === false ? "sin conexión con el canal oficial" : "sin advertencias vigentes"}</p>`; return; }
  const f = (q) => new Date(q).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
  c.className = "vigente n" + a.nivel;
  c.innerHTML = `<h3>INAMHI: advertencia ${esc(a.grado.toLowerCase())}</h3><p>${esc(a.evento)}. ${Date.parse(a.ini) > Date.now() ? `Desde ${f(a.ini)} hasta` : "Vigente hasta"} ${f(a.fin)}.</p><a href="https://www.inamhi.gob.ec/pronostico/advertencia.pdf" target="_blank" rel="noopener">Documento oficial</a>`;
}

/* ---------- inundaciones en Machala ---------- */
const RIESGO = ["Bajo", "Medio", "Alto", "Muy alto"], hora = (t) => t.slice(11, 16), coma = (v, d = 0) => v.toLocaleString("es-EC", { minimumFractionDigits: d, maximumFractionDigits: d });
let enCalles = false, calles = null, nombresCalles = [], globo = null;
// lo publicado en la prensa y en redes en las ultimas 12 horas: { lugar: { n, t, por } }, con la publicacion mas reciente de cada uno
const recientes = () => {
  const m = new Map(), q = estado?.inundacion || {}, pon = (id, n, x, por) => { const t = Date.parse(x.t); if (n && Date.now() - t < 12 * 60 * MIN && !(m.get(id)?.t >= t)) m.set(id, { n, t, por }); };
  for (const x of q.redes || []) for (const y of x.lugares) pon(y.id, y.n, x, `Según una publicación en ${x.red}, sin confirmar`);
  for (const x of q.noticias || []) for (const k of x.lugares) pon(k, calles?.lugares.find((y) => y.id === k)?.n || x.nombres?.[k], x, `Según ${x.medio}`);
  return m;
};
const ALTURAS = { 1: "Hasta el tobillo", 2: "Hasta la rodilla", 3: "Sobre la rodilla" };
let deGente = []; // reportes con foto que ya paso la revision
const reporteDe = (id) => deGente.find((x) => x.calle === id), haceMin = (t) => { const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
const cargarCalles = async () => (calles ||= await fetch("/inundables.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
const diaDe = (f) => { const h = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), n = Math.round((Date.parse(f) - Date.parse(h)) / 86400000); return n === 0 ? "Hoy" : n === 1 ? "Mañana" : new Date(f + "T12:00").toLocaleDateString("es-EC", { weekday: "long" }).replace(/^./, (x) => x.toUpperCase()); };
// clases suspendidas y cortes de luz: solo de Machala
function pintarAvisos() {
  const q = estado.comunicados, vieja = (t) => !t || Date.now() - Date.parse(t) > 6 * 60 * MIN;
  $("secAvisos").hidden = lugar !== "machala" || !q || (vieja(q.h_clases) && vieja(q.h_luz));
  if ($("secAvisos").hidden) return;
  const de = (l) => l.filter((x) => /^https:\/\//.test(x.url)).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.de)}${x.t.length > 10 ? `, ${hora(x.t)}` : ""}</a>`).join(" · "), fila = (t, d, p) => `<li><b>${esc(t)}</b>${d ? `${esc(d)} ` : ""}${p ? `<small>${p}</small>` : ""}</li>`;
  $("avClases").innerHTML = (q.ver || []).map((x) => fila(x.titulo, x.texto, `${x.confirmado ? "" : "Sin confirmar. "}${de(x.fuentes)}`)).join("") || fila("Sin avisos de suspensión", "", "");
  $("avClases").innerHTML += '<li><a href="https://www.facebook.com/utmach1969" target="_blank" rel="noopener">Cuenta oficial de la UTMACH</a></li>';
  // de cada lugar sin luz, la publicacion mas reciente
  const l = (q.luz || []).filter((x) => x.tipo === "programado" ? Date.parse(x.fecha + "T23:59:00-05:00") > Date.now() : Date.now() - Date.parse(x.t) < 6 * 60 * MIN), sin = new Map(), cortes = l.filter((x) => x.tipo === "corte");
  for (const x of cortes) for (const y of x.lugares.length ? x.lugares : [{ id: "", n: "Machala, sin precisar sector" }]) if (!sin.has(y.id)) sin.set(y.id, y.n);
  if (sin.size > 1) sin.delete("");
  $("avLuz").innerHTML = l.filter((x) => x.tipo === "programado").map((x) => fila("Corte programado", `${may(diaDe(x.fecha))}${x.desde ? `, ${x.hasta ? `de ${x.desde} a ${x.hasta}` : `desde las ${x.desde}`}` : ""}: ${x.lugares.map((y) => y.n).join("; ") || "sin precisar sector"}.`, `${x.seria ? "" : "Sin confirmar. "}${de([x])}`)).join("")
    + (sin.size ? fila("Sin luz, según publicaciones", `${[...sin.values()].join("; ")}.`, `Sin confirmar. ${de(cortes.slice(0, 4))}`) : "")
    + l.filter((x) => x.tipo === "repuesto").slice(0, 1).map((x) => fila("La luz volvió, según publicaciones", `${x.lugares.map((y) => y.n).join("; ") || "Sin precisar sector"}.`, de([x]))).join("") || fila("Sin cortes publicados", "", "");
  const h = [q.h_clases, q.h_luz].filter(Boolean).sort()[0];
  $("avHora").textContent = `Prensa y redes, leídas por una IA. Los cortes se muestran 6 horas. Revisado a las ${hhmm(h)}.`;
}
/* ---------- preguntar a la app: responde una IA del servidor, solo con los datos de la ciudad ---------- */
const EJEMPLOS = () => (lugar === "machala" ? ["¿Va a llover en la tarde?", "¿Hay clases mañana?", "¿Dónde hay agua?", "¿A qué hora es la marea alta?"] : ["¿Va a llover en la tarde?", "¿Qué día llueve menos?", "¿Hay tormenta cerca?"]);
function hojaPreguntar() {
  let espera = false;
  hoja(`<h2 id="hojaTitulo">Preguntar a la app</h2><p>Sobre ${LUGARES[lugar][0]}: lluvia, tormentas y temperatura${lugar === "machala" ? ", inundaciones, mareas, clases y luz" : ""}.</p>
    <form id="pForma"><label class="comentario">Tu pregunta<input type="text" id="pTexto" maxlength="160" enterkeyhint="send" autocomplete="off" placeholder="¿Va a llover a las 5?"></label></form>
    <div class="ejemplos" id="pEj">${EJEMPLOS().map((x) => `<button type="button">${x}</button>`).join("")}</div>
    <p id="pResp" aria-live="polite" hidden></p><p class="notaFoto" id="pNota">Responde una IA con los datos de la app y puede equivocarse. Tu pregunta no se guarda. Hasta 10 al día.</p>
    <button class="principal" id="hOk" disabled>Preguntar</button><button class="segundo" id="hNo">Cerrar</button>`);
  const campo = $("pTexto"), resp = $("pResp"), aqui = () => $("pTexto") === campo, listo = () => { $("hOk").disabled = espera || campo.value.trim().length < 3; };
  const enviar = async () => {
    const q = campo.value.trim(); if (espera || q.length < 3) return;
    espera = true; listo(); campo.blur(); resp.hidden = false; resp.className = "suave"; resp.textContent = "Buscando en los datos…";
    try {
      const r = await mandar("/api/preguntar", { lugar, q, yo: yo() }, false); if (!aqui()) return;
      resp.className = "respuesta"; resp.textContent = r.respuesta;
      $("pNota").textContent = `Datos de ${LUGARES[r.lugar][0]} de las ${hhmm(r.hora)}. ${r.quedan ? `Te ${r.quedan === 1 ? "queda 1 pregunta" : `quedan ${r.quedan} preguntas`} hoy.` : "Era tu última pregunta de hoy."} La IA puede equivocarse.`;
    } catch (e) { if (aqui()) { resp.className = "suave"; resp.textContent = may(/fetch|network|load/i.test(e.message) ? "sin conexión. Inténtalo otra vez" : e.message) + "."; } }
    finally { espera = false; if (aqui()) { listo(); resp.scrollIntoView({ block: "nearest" }); } }
  };
  campo.oninput = listo; $("pForma").onsubmit = (e) => { e.preventDefault(); enviar(); }; $("hOk").onclick = enviar; $("hNo").onclick = cerrar;
  $("pEj").onclick = (e) => { const b = e.target.closest("button"); if (b) { campo.value = b.textContent; enviar(); } };
}
$("btnPreguntar").onclick = hojaPreguntar;
// resumen del dia, solo de Machala: lo escribe el vigia con los mismos datos de la app
function pintarHoy() {
  const q = estado.hoy, hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  $("secHoy").hidden = lugar !== "machala" || !q || q.fecha !== hoy || Date.now() - Date.parse(q.t) > 180 * MIN;
  if (!$("secHoy").hidden) { $("txHoy").textContent = q.texto; $("hoyHora").textContent = `Actualizado a las ${hhmm(q.t)}.`; }
}
async function pintarInunda() {
  const q = estado.inundacion, dias = (q?.dias || []).filter((d) => Date.parse(d.fin) > Date.now() || d.fecha >= new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10));
  // todo lo de inundaciones es solo de Machala: con otra ciudad elegida no aparece
  $("pInundaciones").hidden = lugar !== "machala" || !dias.length || Date.now() - Date.parse(q.h_riesgo) > 12 * 3600000;
  if ($("pInundaciones").hidden) { if (vista === "Inundaciones") verVista("Ahora"); return; }
  // el encabezado resume las proximas 24 horas: la lluvia de esta noche puede contar para el dia siguiente
  const d = dias.filter((x) => Date.parse(x.ini) - Date.now() < 24 * 60 * MIN).sort((a, b) => b.nivel - a.nivel)[0] || dias[0], m = d.marea;
  $("inNivel").textContent = "Riesgo " + RIESGO[d.nivel].toLowerCase(); $("inNivel").className = "grado r" + d.nivel; $("puntoInunda").hidden = d.nivel < 2 && !deGente.length;
  $("inFrase").textContent = d.mm < 1 ? "Sin lluvia importante en las próximas 24 horas." : `Hasta ${coma(d.mm)} mm de lluvia, sobre todo de ${hora(d.ini)} a ${hora(d.fin)}.${d.coincide ? ` Coincide con marea alta de ${coma(m.m, 1)} m a las ${hora(m.t)}, que dificulta el desagüe.` : ""}`;
  const altas = (f) => (q.mareas || []).filter((x) => x.alta && x.t.startsWith(f)).map((x) => `${hora(x.t)} (${coma(x.m, 1)} m)`).join(" y ");
  $("inDias").innerHTML = dias.map((x) => `<div><b>${diaDe(x.fecha)}</b><span class="grado r${x.nivel}">${RIESGO[x.nivel]}</span><span>${x.mm < 1 ? "Sin lluvia importante" : `${coma(x.mm)} mm`}</span><small>${altas(x.fecha) ? `Marea alta: ${altas(x.fecha)}` : ""}</small></div>`).join("");
  let c; try { c = await cargarCalles(); } catch { $("inPrensa").textContent = ""; $("btnCalles").hidden = true; return; }
  const vale = (h) => (n) => Date.now() - Date.parse(n.t) < h * 60 * MIN && /^https:\/\//.test(n.url), nt = (q.noticias || []).filter(vale(24)), rd = (q.redes || []).filter(vale(12));
  const l = [...new Set(nt.flatMap((n) => n.lugares.map((k) => c.lugares.find((x) => x.id === k)?.n || n.nombres?.[k])).filter(Boolean))], lr = [...new Set(rd.flatMap((n) => n.lugares.map((x) => x.n)))];
  const mas = [...c.lugares].sort((a, b) => b.f.length - a.f.length).slice(0, 6).map((x) => x.n);
  $("btnCalles").hidden = false;
  $("inPrensa").textContent = `${l.length ? `Reportadas en la prensa en las últimas 24 horas: ${l.join(", ")}.` : nt.length ? "La prensa reporta inundaciones en Machala, sin precisar calles." : "Sin reportes en la prensa en las últimas 24 horas."} ${lr.length ? `En redes sociales, últimas 12 horas, sin confirmar: ${lr.join("; ")}.` : "Sin publicaciones en redes sociales en las últimas 12 horas."} Las que más se inundan: ${mas.join(", ")}.`;
  $("inFuentes").innerHTML = [...nt.slice(0, 4).map((n) => [n, n.titulo, n.medio]), ...rd.slice(0, 5).map((n) => [n, n.lugares.map((x) => x.n).join("; "), `Publicación en ${n.red}`])].map(([n, t, de]) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(t)}</a><small>${esc(de)}, ${hora(n.t)}</small></li>`).join("");
  pintarReportes();
  if (enCalles) datosCalles();
}
function pintarReportes() {
  const l = deGente, t = +leer("calleT") || 0, falta = t + ESPERA - Date.now();
  $("inGente").textContent = l.length ? "Últimas 3 horas. Fotos enviadas por la gente y revisadas por una IA." : "Sin calles reportadas en las últimas 3 horas.";
  const h = l.map((x) => `<button data-id="${x.calle}">${x.fotos.length ? `<img src="/api/foto/${x.fotos[0]}.jpg" alt="" loading="lazy">` : "<i></i>"}<span><b>${esc(x.calleN)}</b>${x.d ? `<small>${esc(may(x.d))}</small>` : ""}${ALTURAS[x.h]}<small>${haceMin(x.t)} · ${x.n === 1 ? "1 persona" : `Confirmada por ${x.n} personas`}</small></span></button>`).join("");
  if ($("inReportes").dataset.h !== h) { $("inReportes").innerHTML = h; $("inReportes").dataset.h = h; }
  $("btnReportar").disabled = falta > 0;
  if (falta > 0) $("txCalle").textContent = `Podrás reportar otra vez en ${Math.ceil(falta / MIN)} min.`;
  else if (/^Podrás/.test($("txCalle").textContent) || !$("txCalle").textContent) $("txCalle").textContent = "Hay que estar cerca de la calle y tomar una foto en el momento.";
  pintarSitios();
}
const may = (t) => t.replace(/^./, (x) => x.toUpperCase());
const leerCalles = () => fetch("/api/calles").then((r) => r.json()).then((l) => { if (!Array.isArray(l)) return; deGente = l.filter((x) => x.calleN); if (estado) pintarInunda(); }).catch(() => {});
// las hojas de reportar, mis lugares, compartir e historial estan en otro archivo, que se descarga la primera vez que se usan
const conCalles = async (hacer) => { try { if (typeof cargarTramos !== "function") await guion("/calles.js"); } catch { return avisoBreve("Sin conexión. Inténtalo otra vez."); } return hacer(); };
$("inReportes").onclick = (e) => { const b = e.target.closest("button"); if (b) hojaReporte(b.dataset.id); };
function hojaReporte(id) {
  const x = reporteDe(id); if (!x) return;
  const [bi, bt] = (leer("bajo") || "").split("|"), dije = bi === id && +bt > x.t * 1000;
  hoja(`<h2 id="hojaTitulo">${esc(x.calleN)}</h2><p>${x.d ? `${esc(may(x.d))}. ` : ""}${ALTURAS[x.h]}, ${haceMin(x.t)}. ${x.n === 1 ? "Reportada por 1 persona, sin confirmar por otras." : `Confirmada por ${x.n} personas.`}</p>${x.bajo ? `<p>${x.bajo} de ${BAJARON} personas dicen que ya bajó el agua.</p>` : ""}${x.fotos.map((f) => `<img class="foto" src="/api/foto/${f}.jpg" alt="Foto de la calle inundada">`).join("") || "<p>La foto no se muestra para proteger a las personas que aparecen.</p>"}
    <p class="resultado" id="hTxt" aria-live="polite"></p><button class="principal" id="hCom">Compartir</button>${esMovil && !dije ? '<button class="medio" id="hBajo">Ya bajó el agua</button>' : ""}<button class="segundo" id="hOk">Cerrar</button>`);
  $("hOk").onclick = cerrar;
  // la foto se prepara antes: el telefono solo deja compartir justo despues del toque
  const foto = conCalles(() => (x.fotos.length ? tarjeta(x) : null)).catch(() => null); let lista = null; foto.then?.((f) => (lista = f));
  $("hCom").onclick = () => conCalles(() => compartirCalle(x, lista));
  if ($("hBajo")) $("hBajo").onclick = async () => {
    const b = $("hBajo"), decir = (t) => { if ($("hBajo") === b) $("hTxt").textContent = t; }; b.disabled = true;
    try { const t = await conCalles(() => decirBajo(id, decir)); if (t) decir(t); b.hidden = true; } catch (e) { decir(may(e.message).replace(/\.?$/, ".")); b.disabled = false; }
  };
}
// se llega desde un enlace compartido o desde el aviso
async function abrirCalle(id) {
  if (!LUGARES[lugar] || lugar !== "machala") elegir("machala");
  await leerCalles(); if (!estado) await actualizar(true);
  if (!$("pInundaciones").hidden && vista !== "Inundaciones") verVista("Inundaciones");
  if (reporteDe(id)) hojaReporte(id); else if (id) avisoBreve("Esa calle ya no tiene reportes recientes.");
}

/* ---------- mis lugares: se guardan solo en este dispositivo ---------- */
const TRAMOS_V = "1", BAJARON = 3; // TRAMOS_V cambia cuando se vuelve a armar la lista de calles
let sitios = []; try { sitios = JSON.parse(leer("sitios") || "[]").filter((x) => x.n && x.c); } catch {}
function guardarSitios() {
  guardar("sitios", JSON.stringify(sitios));
  // copia para la notificacion: asi puede decir "cerca de Casa" sin que el servidor sepa donde queda
  if ("caches" in window) caches.open("sitios").then((c) => c.put("/sitios", new Response(JSON.stringify(sitios.map((x) => ({ n: x.n, c: Object.keys(x.c) })))))).catch(() => {});
}
function pintarSitios() {
  const pub = [...recientes()];
  $("inSitios").innerHTML = sitios.map((s, i) => {
    const g = deGente.filter((x) => s.c[x.calle] != null).sort((a, b) => s.c[a.calle] - s.c[b.calle]), z = pub.filter(([k]) => s.c[k] != null).map(([, x]) => x.n.split(", entre ")[0]);
    const m = (id) => { const v = s.c[id]; return v < 20 ? "ahí mismo" : `a ${Math.round(v / 10) * 10} m`; };
    const t = g.length ? g.slice(0, 2).map((x) => `${x.calleN} ${m(x.calle)}: ${ALTURAS[x.h].toLowerCase()}`).join(". ") + (g.length > 2 ? ` y ${g.length - 2} más` : "") : z.length ? `Inundación publicada en ${z.slice(0, 2).join(" y ")}, sin confirmar` : "Sin calles inundadas cerca";
    return `<button data-i="${i}" class="${g.length || z.length ? "mal" : ""}"><b>${esc(s.n)}</b><small>${esc(t)}</small></button>`;
  }).join("");
  $("btnSitio").hidden = sitios.length >= 5; $("txSitio").hidden = sitios.length > 0;
}
$("inSitios").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const i = +b.dataset.i, g = deGente.find((x) => sitios[i].c[x.calle] != null);
  if (!g) return conCalles(() => hojaSitio(i));
  const l = deGente.filter((x) => sitios[i].c[x.calle] != null);
  hoja(`<h2 id="hojaTitulo">Calles inundadas cerca de ${esc(sitios[i].n)}</h2><div class="opciones" id="hCer">${l.map((x) => `<button data-id="${x.calle}">${esc(x.calleN)}<small>${esc(may(x.d || ""))}</small></button>`).join("")}</div><button class="segundo" id="hCam">Cambiar este lugar</button><button class="segundo" id="hOk">Cerrar</button>`);
  $("hOk").onclick = cerrar; $("hCam").onclick = () => conCalles(() => hojaSitio(i));
  $("hCer").onclick = (q) => { const x = q.target.closest("button"); if (x) hojaReporte(x.dataset.id); };
};
$("btnSitio").onclick = () => conCalles(() => hojaSitio(-1));
$("btnHistorial").onclick = () => conCalles(() => hojaHistorial());
// distancia en km a la calle o al centro del barrio
function kmCalle(c, la, lo) {
  if (c.p) return kmEntre(la, lo, c.p[1], c.p[0]);
  if (!c.l) return null;
  const kx = 111.32 * Math.cos((la * Math.PI) / 180); let m = Infinity;
  for (const t of c.l) for (let i = 1; i < t.length; i++) {
    const ax = (t[i - 1][0] - lo) * kx, ay = (t[i - 1][1] - la) * 110.6, dx = (t[i][0] - t[i - 1][0]) * kx, dy = (t[i][1] - t[i - 1][1]) * 110.6;
    const k = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    m = Math.min(m, Math.hypot(ax + k * dx, ay + k * dy));
  }
  return m;
}
$("btnReportar").onclick = () => conCalles(() => hojaCalle());
const tramoDe = (id) => (typeof porId === "undefined" ? null : porId.get(id)) || calles?.lugares.find((x) => x.id === id && (x.l || x.p));
function datosCalles() {
  const r = recientes(), f = [];
  for (const x of calles.lugares) {
    if (!usuales && !r.has(x.id)) continue;
    const p = { id: x.id, v: x.f.length, r: r.has(x.id) ? 1 : 0 };
    if (x.l) f.push({ type: "Feature", properties: p, geometry: { type: "MultiLineString", coordinates: x.l } });
    else if (x.p) f.push({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: x.p } });
  }
  for (const id of r.keys()) {
    const t = calles.lugares.some((x) => x.id === id) ? null : tramoDe(id); if (!t) continue;
    f.push({ type: "Feature", properties: { id, v: 1, r: 1 }, geometry: t.l ? { type: "MultiLineString", coordinates: t.l } : { type: "Point", coordinates: t.p } });
  }
  for (const x of deGente) {
    const t = tramoDe(x.calle); if (!t) continue;
    f.push({ type: "Feature", properties: { id: x.calle, v: 1, r: 1, g: 1 }, geometry: t.l ? { type: "MultiLineString", coordinates: t.l } : { type: "Point", coordinates: t.p } });
  }
  mapa.getSource("inundables").setData({ type: "FeatureCollection", features: f });
  const n = new Set([...r.keys(), ...deGente.map((x) => x.calle)]).size;
  $("lyAhora").innerHTML = n ? `<i class="r3"></i>Inundadas, últimas 12 horas: ${n}` : "Sin calles inundadas en las últimas 12 horas.";
  $("btnUsuales").setAttribute("aria-pressed", usuales); $("lyVeces").hidden = !usuales;
  // los botones del mapa quedan siempre encima del cuadro, tenga el alto que tenga
  $("zonaMapa").style.setProperty("--ly", `${$("leyenda").offsetHeight}px`);
  rotularCalles();
}
let usuales = false; // las que se inundaron otras veces se ven solo si se piden
$("btnUsuales").onclick = () => { usuales = !usuales; globo?.remove(); datosCalles(); };
// se rotulan primero las reportadas y las que mas se repiten; al acercar el mapa caben mas
function rotularCalles() {
  nombresCalles.forEach((m) => m.remove()); nombresCalles = [];
  if (!enCalles) return;
  const pub = recientes(), r = new Set([...pub.keys(), ...deGente.map((x) => x.calle)]), g = [...deGente.map((x) => ({ ...tramoDe(x.calle), id: x.calle, n: x.calleN, f: [] })), ...[...pub].filter(([id]) => !reporteDe(id) && !calles.lugares.some((x) => x.id === id)).map(([id, x]) => ({ ...tramoDe(id), id, n: x.n.split(", entre ")[0], f: [] }))], deG = new Set(g.map((x) => x.id)), puestos = [], cerca = mapa.getZoom(), minimo = cerca >= 14 ? 1 : cerca >= 13 ? 2 : 4;
  const l = [...g, ...calles.lugares.filter((x) => !deG.has(x.id))].filter((x) => (x.l || x.p) && (r.has(x.id) || (usuales && x.f.length >= minimo))).sort((a, b) => r.has(b.id) - r.has(a.id) || b.f.length - a.f.length);
  for (const x of l) {
    const t = x.l && x.l.reduce((a, b) => (b.length > a.length ? b : a)), p = x.p || t[Math.floor(t.length / 2)], q = mapa.project(p), w = x.n.length * 3.8 + 6;
    if (puestos.some((o) => Math.abs(o.x - q.x) < o.w + w && Math.abs(o.y - q.y) < 18)) continue;
    puestos.push({ x: q.x, y: q.y, w });
    const e = document.createElement("div");
    e.className = "rotulo" + (r.has(x.id) ? " ya" : ""); e.textContent = x.n;
    nombresCalles.push(new maplibregl.Marker({ element: e, anchor: "bottom", offset: [0, x.p ? -9 : -4] }).setLngLat(p).addTo(mapa));
  }
}
function capasCalles() {
  const linea = (ls) => ({ type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: ls } } }), por = (...v) => ["interpolate", ["linear"], ["zoom"], ...v];
  const color = ["case", ["==", ["get", "r"], 1], "#ea3a50", ["step", ["get", "v"], "#e8c987", 2, "#f0ae3c", 4, "#f08a24"]];
  mapa.addSource("redC", linea(calles.red.c)); mapa.addSource("redG", linea(calles.red.g)); mapa.addSource("inundables", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  mapa.addLayer({ id: "calle1", type: "line", source: "redC", paint: { "line-color": "#c3ccd6", "line-opacity": 0.35, "line-width": por(11, 0.4, 16, 3) } });
  mapa.addLayer({ id: "calle2", type: "line", source: "redG", paint: { "line-color": "#d5dce4", "line-opacity": 0.6, "line-width": por(11, 0.8, 16, 5) } });
  mapa.addLayer({ id: "calle3", type: "line", source: "inundables", filter: ["!=", ["geometry-type"], "Point"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": por(11, 2.5, 16, 9) } });
  mapa.addLayer({ id: "calle4", type: "circle", source: "inundables", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": color, "circle-opacity": 0.85, "circle-radius": por(11, 5, 16, 26), "circle-stroke-width": 1.5, "circle-stroke-color": "#10151c" } });
  mapa.on("moveend", () => enCalles && rotularCalles());
  mapa.on("click", (e) => {
    if (!enCalles) return;
    const { x, y } = e.point, fs = mapa.queryRenderedFeatures([[x - 9, y - 9], [x + 9, y + 9]], { layers: ["calle4", "calle3"] }).map((q) => q.properties), { lng, lat } = e.lngLat; globo?.remove();
    // primero lo que reporta la gente, luego las zonas de la prensa y, si no hay nada ahi, la calle que se toco
    const g = reporteDe(fs.find((q) => reporteDe(q.id))?.id), c = calles.lugares.find((q) => fs.some((z) => z.id === q.id)), px = (78.27 * Math.cos((lat * Math.PI) / 180)) / 2 ** mapa.getZoom();
    const t = typeof tramos !== "undefined" && tramos ? tramos.filter((q) => q.l).map((q) => ({ q, km: kmCalle(q, lat, lng) })).sort((a, b) => a.km - b.km)[0] : null, tr = t && t.km < px * 14 ? t.q : null;
    // si se toca una calle que no esta pintada, igual se dice cuando se inundo antes
    const rs = recientes(), id = fs.find((q) => rs.has(q.id))?.id, n = rs.get(id), z = n ? calles.lugares.find((q) => q.id === id) : c || (tr && calles.lugares.find((q) => q.id === tr.de));
    if (!g && !c && !tr && !n) return;
    const fe = (z?.f || []).map((q) => new Date(q + "T12:00").toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" })), d = g ? g.d : !n && tr && (!c || tr.de === c.id) ? tr.d : "";
    globo = new maplibregl.Popup({ closeButton: false, maxWidth: "240px", anchor: "bottom" }).setLngLat(e.lngLat).setHTML(`<b>${esc(g ? g.calleN : n ? n.n : c ? c.n : tr.n)}</b>${d ? `<p>${esc(may(d))}.</p>` : ""}${g?.fotos.length ? `<img src="/api/foto/${g.fotos[0]}.jpg" alt="Foto de la calle inundada">` : ""}<p>${g ? `${ALTURAS[g.h]}, ${haceMin(g.t)}, según ${g.n === 1 ? "1 persona" : `${g.n} personas`}. ` : ""}${n ? `${esc(n.por)}, a las ${hhmm(n.t)}. ` : ""}${fe.length ? `Inundaciones publicadas: ${fe.join(", ")}.` : g || n ? "" : "Sin inundaciones publicadas."}</p>${g ? '<button class="enGlobo" id="gVer">Ver reporte</button>' : tr && esMovil ? '<button class="enGlobo" id="gRep">Reportar esta calle</button>' : ""}`).addTo(mapa);
    if ($("gVer")) $("gVer").onclick = () => { globo?.remove(); hojaReporte(g.calle); };
    if ($("gRep")) $("gRep").onclick = () => { globo?.remove(); if ($("btnReportar").disabled) avisoBreve($("txCalle").textContent); else hojaCalle(tr.id); };
    // el globo tapa los botones en pantallas pequeñas: se esconden mientras esta abierto, y el punto baja para que quepa
    const este = globo; document.body.classList.add("conGlobo"); globo.on("close", () => globo === este && document.body.classList.remove("conGlobo"));
    const alto = globo.getElement().offsetHeight; mapa.easeTo({ center: e.lngLat, offset: [0, Math.min(alto / 2, mapa.getContainer().offsetHeight / 2 - 40) + 10], duration: QUIETO ? 0 : 400 });
  });
}
async function verCalles(si) {
  // si el mapa aun esta cargando, se abre en cuanto este listo
  if (si && !listo) { $("btnCalles").textContent = "Cargando el mapa…"; for (let i = 0; i < 75 && !listo; i++) await new Promise((r) => setTimeout(r, 200)); $("btnCalles").textContent = "Ver calles en el mapa"; if (vista !== "Inundaciones") return; }
  if (si) { try { await cargarCalles(); } catch { return; } if (!listo) return avisoBreve("El mapa no terminó de cargar. Inténtalo otra vez."); if (!mapa.getSource("inundables")) capasCalles(); parar(); conCalles(() => cargarTramos()).then(() => enCalles && datosCalles()).catch(() => {}); }
  enCalles = si; usuales = false; document.body.classList.toggle("calles", si); globo?.remove();
  for (const c of ["calle1", "calle2", "calle3", "calle4"]) if (mapa.getLayer(c)) mapa.setLayoutProperty(c, "visibility", si ? "visible" : "none");
  for (const c of ["nubes", "nubesSimple"]) if (mapa.getLayer(c)) mapa.setLayoutProperty(c, "visibility", si ? "none" : "visible");
  if (si) { verRayos(false); datosCalles(); $("panel").classList.remove("abierto"); $("panel").scrollTo?.(0, 0); scrollTo({ top: 0, behavior: QUIETO ? "auto" : "smooth" }); mapa.fitBounds([[-79.984, -3.286], [-79.922, -3.238]], { padding: { top: 72, left: 20, right: 20, bottom: Math.min($("leyenda").offsetHeight + 88, mapa.getContainer().offsetHeight / 2) }, duration: QUIETO ? 0 : 900 }); }
  else { nombresCalles.forEach((m) => m.remove()); nombresCalles = []; ponerTiempo.vivo = null; ponerTiempo(ahoraT); mapa[QUIETO ? "jumpTo" : "easeTo"]({ center: [LUGARES[lugar][2], LUGARES[lugar][1]], zoom: CERCA, duration: 700 }); }
}
$("btnCalles").onclick = () => verCalles(true);
$("btnNubes").onclick = () => verCalles(false);

function pintarCiudades() {
  const ver = mias.includes(lugar) ? mias : [...mias, lugar];
  $("misCiudades").innerHTML = ver.map((k) => `<button data-k="${k}" aria-current="${k === lugar}">${LUGARES[k][0]}</button>`).join("") + '<button id="mas" aria-label="Elegir ciudades">+</button>';
  $("misCiudades").querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => elegir(b.dataset.k)));
  $("mas").onclick = () => hojaCiudades();
}

function pintarPanel() {
  pintarGente(); pintarLlovio();
  $("ciudad").textContent = LUGARES[lugar][0];
  const e = estado?.lugares?.[lugar];
  if (!e) { $("titular").textContent = "Sin datos todavía"; $("detalle").textContent = "La primera lectura llega en unos minutos.";
    for (const x of ["datos", "medidas", "cielo", "grados", "claves"]) $(x).innerHTML = "";
    pintarGrado(0);
    $("revision").hidden = true;
    for (const x of ["secHora", "secViaje", "secRayos", "secModelos", "secHoras", "secDias", "masDatos", "secAciertos"]) $(x).hidden = true;
    $("alerta").className = ""; return; }
  const viejo = Date.now() - cielo.ultimo > 60 * MIN && cielo.ultimo, rv = e.revision;
  $("revision").hidden = viejo || !rv;
  if (rv) $("revision").innerHTML = `<b>Revisión con IA, ${hhmm(rv.hora)}</b>${esc(rv.texto)}`;
  if (viejo) { $("titular").textContent = "Datos atrasados"; $("detalle").textContent = `Última imagen recibida: ${hhmm(cielo.ultimo)}.`; $("datos").innerHTML = $("claves").innerHTML = ""; $("alerta").className = ""; pintarGrado(0); }
  else {
    const r = resumen(lugar);
    $("alerta").className = r.alerta || e.llueve?.fuerte ? "activa" : ""; pintarGrado(r.grado);
    const n = LUGARES[lugar][0];
    $("titular").textContent = r.titulo.endsWith(" " + n) ? r.titulo.slice(0, -n.length - 1).replace(/ (en|a|de)$/, "").replace(/ sobre$/, " sobre la ciudad") : r.titulo;
    $("detalle").textContent = r.texto.replace(/ ?Rayo más cercano: (a )?\d+ km\./, "");
    const cl = clavesDe(e, estado.pronostico?.[lugar]);
    $("claves").innerHTML = cl.map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}<small>${c}</small></dd></div>`).join("");
    // lo que ya dicen las cifras no se repite en los detalles
    const dicho = { "Llega en": /^(Llegada estimada|Tiempo de llegada|Llegada de la tormenta)$/, Termina: /^Fin estimado$/, "Cae ahora": /^Estación del INAMHI/, Rayo: aqui ? null : /^Rayo más cercano$/, "Próxima lluvia": /^Próxima lluvia$|^Lluvia prevista$/, "Fin previsto": /^Lluvia prevista$/ };
    r.filas = r.filas.filter(([q]) => !cl.some(([k]) => dicho[k]?.test(q)));
    if (r.grado) r.filas.push(["Con este nivel llueve", VECES[r.grado]]);
    r.filas.push(["Lectura", hhmm(estado.hora)]);
    // con la ubicacion activa tambien se dice a que distancia de la persona cayo
    const y = rayoDeMi(), i = r.filas.findIndex(([a]) => a === "Rayo más cercano");
    if (i >= 0) r.filas[i][0] = `Rayo más cercano a ${LUGARES[lugar][0]}`;
    if (y) r.filas.splice(i >= 0 ? i + 1 : r.filas.length, 0, ["Rayo más cercano a tu ubicación", `${enKm(y.km)} ${ABREV[y.donde]}`.replace(/^m/, "M")]);
    $("datos").innerHTML = r.filas.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("");
  }
  $("masDatos").hidden = !$("datos").innerHTML;
  pintarAciertos(); pintarHora(); pintarRayos(); pintarInamhi(); pintarHoy(); $("txPreguntar").textContent = EJEMPLOS().slice(0, 3).join(" "); pintarAvisos(); pintarInunda(); pintarViaje();
  const p = estado.pronostico?.[lugar], hay = p?.temps?.length >= 168;
  $("secModelos").hidden = $("secHoras").hidden = $("secDias").hidden = $("medidas").hidden = !hay;
  if (!hay) { $("cielo").textContent = "Pronóstico no disponible por ahora"; $("grados").textContent = ""; return; }
  const ya = horaPron(p);
  $("grados").innerHTML = [["Temperatura", p.temp], ["Sensación", p.sens]].map(([a, b]) => `<div><dt>${a}</dt><dd>${Math.round(b)}<sup>°C</sup></dd></div>`).join("");
  $("cielo").textContent = `${e.tipo === "aqui" && e.eta === 0 && !viejo && e.clase !== "exterior" ? "Tormenta" : NOMBRE[cual(p.horas[ya], p.prob[ya], p.nubes[ya], ya % 24)]}. Máx.\u00a0${p.dias[0].tmax}°, mín.\u00a0${p.dias[0].tmin}°`;
  $("medidas").innerHTML = [...(ya < 20 && p.dias[0].prob != null ? [["Lluvia día", `${p.dias[0].prob} %`]] : []), ...(p.dias[0].noche != null ? [["Lluvia noche", `${p.dias[0].noche} %`]] : []), ["Humedad", `${p.hum} %`], ["Viento", `${Math.round(p.viento)} km/h`]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("");
  const l = proximaLluvia(p), v = p.ventanas.find((q) => q.fin > ya), finV = v && p.ventanas.reduce((a, q) => (q.ini === a ? q.fin : a), v.fin), falta = v ? p.horas.slice(Math.max(ya, v.ini), v.ini <= ya ? finV : v.fin).reduce((a, b) => a + b, 0) : 0;
  $("fraseHoy").textContent = l ? `Lluvia prevista: ${l.charAt(0).toLowerCase() + l.slice(1)}, ${falta < 1 ? "menos de 1" : Math.round(falta)} mm` : "Sin lluvia prevista";
  const mx = Math.max(3, ...p.horas.slice(ya, ya + 24));
  let c = "";
  for (let h = ya; h < Math.min(ya + 24, p.horas.length); h++) {
    const m = p.horas[h];
    c += `<div class="hora"><span>${h === ya ? "Ahora" : dosCifras(h)}</span>${icono(h === ya && e.tipo === "aqui" && e.eta === 0 && !viejo && e.clase !== "exterior" ? "tormenta" : cual(m, p.prob[h], p.nubes[h], h % 24))}<b>${p.temps[h]}°</b><div class="col"><i style="height:${(m / mx) * 100}%"></i></div><span class="mm">${m >= 0.1 ? m.toLocaleString("es-EC") : ""}</span><span class="pr">${p.prob[h]}%</span></div>`;
  }
  $("horas").innerHTML = c;
  const mo = Object.entries(p.modelos || {}).map(([n, d]) => [n, d[0]]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]), mm = Math.max(1, ...mo.map((x) => x[1]));
  $("secModelos").hidden = !mo.length;
  $("titModelos").textContent = `Hoy según ${mo.length} modelos`;
  $("modelos").innerHTML = mo.map(([n, v]) => `<div><span>${n}</span><i><b style="width:${(v / mm) * 100}%"></b></i><span>${v < 10 ? v.toLocaleString("es-EC") : Math.round(v)} mm</span></div>`).join("");
  const pc = (v) => `<span class="ll">${v == null ? "–" : `${v} %`}</span>`;
  $("dias").innerHTML = `<div class="dia cab" aria-hidden="true"><i></i><i></i><span>Día</span><span>Noche</span></div>` + p.dias.map((d, i) => {
    const w = p.ventanas.filter((x) => x.ini >= i * 24 && x.ini < i * 24 + 24 && x.fin > ya), nu = p.nubes.slice(i * 24 + 7, i * 24 + 18).reduce((a, b) => a + b, 0) / 11;
    const q = d.med >= 15 ? "tormenta" : d.med >= 2 ? "lluvia" : d.med >= 0.5 ? "llovizna" : nu >= 70 ? "nube" : nu >= 25 ? "solnube" : "sol";
    const n = i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(d.fecha + "T12:00").toLocaleDateString("es-EC", { weekday: "long" }).replace(/^./, (x) => x.toUpperCase());
    return `<div class="dia"><b>${n}</b>${icono(q)}${pc(i || ya < 20 ? d.prob : null)}${pc(d.noche)}<div class="te"><span>${d.tmin}°</span>${d.tmax}°</div><small>${d.med < 0.5 ? "Menos de 1 mm" : `${d.med < 10 ? d.med.toLocaleString("es-EC") : Math.round(d.med)} mm${w.length ? `, más probable de ${w.map(tramo).join(" y de ")}` : ""}`}</small></div>`;
  }).join("");
}

function elegir(k) {
  if (enCalles) verCalles(false);
  lugar = k; guardar("lugar", k); tipoAntes = estado?.lugares?.[k]?.avisa ?? null;
  pintarCiudades(); pintarPanel();
  parar();
  mapa[QUIETO ? "jumpTo" : "easeTo"]({ center: [LUGARES[k][2], LUGARES[k][1]], zoom: Math.max(CERCA, Math.min(mapa.getZoom(), 10)), duration: 700 });
  if (!listo || !estado) return;
  // cada ciudad tiene su propio inicio de tormenta
  ponerRango(); pintarMarcas(); ponerTiempo.vivo = null; ponerTiempo(cielo.ultimo);
}
$("asa").onclick = () => $("panel").classList.toggle("abierto");

/* ---------- invitar ---------- */
$("btnInvitar").onclick = async () => {
  const t = `Alerta Tormentas El Oro avisa al celular cuando viene una tormenta o hay riesgo de inundación. Es gratis.\n\nhttps://tormentaseloro.pages.dev\n\niPhone: ábrelo en Safari, toca Compartir y luego Agregar a inicio.\nAndroid: ábrelo en Chrome, toca el menú y luego Instalar app.\nDespués ábrela, elige tu ciudad y activa los avisos.`;
  // en el celular sale el menu de compartir del telefono; en la computadora, WhatsApp o copiar
  if (esMovil && navigator.share) { try { return await navigator.share({ text: t }); } catch (e) { if (e.name === "AbortError") return; } }
  hoja(`<h2 id="hojaTitulo">Invitar a la app</h2><p class="invita">${esc(t)}</p><a class="principal" id="hWa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(t)}">Enviar por WhatsApp</a><button class="segundo" id="hCop">Copiar mensaje</button><button class="segundo" id="hCer">Cerrar</button>`);
  $("hCop").onclick = async () => { try { await navigator.clipboard.writeText(t); $("hCop").textContent = "Copiado"; } catch { $("hCop").textContent = "No se pudo copiar. Selecciona el texto."; } };
  $("hWa").onclick = $("hCer").onclick = cerrar;
};

/* ---------- aciertos ---------- */
function pintarAciertos() {
  const a = estado.aciertos;
  $("secAciertos").hidden = !a?.casos && $("marcador").hidden;
  $("aciertos").hidden = $("frAciertos").hidden = !a?.casos;
  if (!a?.casos) return;
  const de = (n, t) => (t ? `${n} de ${t}` : "Sin casos");
  $("aciertos").innerHTML = [["Llovió y la app ya avisaba", de(a.ambas, a.llovio)], ["La app avisaba y llovió", de(a.ambas, a.avisaba)]].map(([x, y]) => `<div><dt>${x}</dt><dd>${y}</dd></div>`).join("");
  $("frAciertos").textContent = `Desde el ${new Date(a.desde * 1000).toLocaleDateString("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" })}, según los aeropuertos de Santa Rosa y Cuenca, las estaciones del INAMHI en Huaquillas y Portovelo y los reportes de la gente. Cada caso es una hora en una ciudad.${a.llovio < 30 ? " Todavía son pocos casos." : ""}`;
}

// quien anuncia mejor si va a llover: se muestra cuando hay dos semanas de comparacion, gane quien gane
async function leerMarcador() {
  if (leerMarcador.ya) return; leerMarcador.ya = true;
  const m = await fetch("/api/marcador").then((r) => r.json()).catch(() => null);
  if (!(m?.dias >= 14) || m.casos < 40) return;
  $("marcador").hidden = false;
  $("marcador").innerHTML = `<p>Pronóstico de lluvia comparado con otras fuentes</p><dl class="datos">${[["Esta app", "app"], ["Open-Meteo", "openmeteo"], ["yr.no", "yr"]].map(([n, k]) => `<div><dt>${n}</dt><dd>${m.fuentes[k].bien} de ${m.casos}</dd></div>`).join("")}</dl><p class="suave">Aciertos en ${m.dias} días, de día y de noche, comprobados con aeropuertos, estaciones y respuestas de la gente. Acierta quien anuncia 50 % o más y llueve, o menos y no llueve. Llovió en ${m.llovio} de ${m.casos}.</p>`;
  pintarAciertos();
}

/* ---------- pestañas ---------- */
const VISTAS = ["Ahora", "Pronostico", "Inundaciones"];
function verVista(v) {
  if (v === vista) return $("panel").scrollTo({ top: 0, behavior: QUIETO ? "auto" : "smooth" });
  vista = v; $("panel").scrollTop = 0; if (v !== "Inundaciones") leerMarcador(); if (v === "Inundaciones") { leerCalles(); if (!navigator.connection?.saveData) setTimeout(() => conCalles(() => cargarTramos()).catch(() => {}), 600); } // asi la hoja de reportar abre al instante
  for (const x of VISTAS) { $("v" + x).hidden = x !== v; $("p" + x).setAttribute("aria-selected", x === v); $("p" + x).tabIndex = x === v ? 0 : -1; }
  if (enCalles && v !== "Inundaciones") verCalles(false);
}
$("pestanas").onclick = (e) => { const b = e.target.closest("button"); if (b) verVista(b.dataset.v); };
$("pestanas").onkeydown = (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
  const l = VISTAS.filter((x) => !$("p" + x).hidden), v = l[(l.indexOf(vista) + d + l.length) % l.length]; verVista(v); $("p" + v).focus();
};

// Con la app cerrada o en segundo plano no se pide nada. Abierta, solo cuando ya puede haber una imagen nueva (cada 10 min).
async function actualizar(alEntrar) {
  if (document.hidden) return;
  if (alEntrar === true || estado?.lugares?.[lugar]?.eta === 0 || !estado) leerGente();
  if (alEntrar === true || !estado || vista === "Inundaciones" || (new Date().getMinutes() % 5 === 0)) leerCalles();
  if (estado && Date.now() - Date.parse(estado.hora) < 9 * MIN) return;
  try {
    const n = await (await fetch("/api/estado")).json();
    if (n && n.flujos && n.imagen !== estado?.imagen) { parar(); estado = n; if (listo) prepararMapa(); else cielo.poner(n); }
    pintarPanel();
    const t = estado?.lugares?.[lugar]?.avisa ?? null;
    if (tipoAntes === 0 && t) avisoDentro(estado.lugares[lugar]);
    tipoAntes = t;
  } catch (e) { if (!estado) { $("titular").textContent = "Sin conexión"; $("detalle").textContent = "Se reintentará en un minuto."; } else console.error(e); }
}

/* ---------- informe en video ---------- */
const guiones = {}; // cada archivo se carga una sola vez, aunque lo pidan dos partes a la vez
const guion = (u) => (guiones[u] ||= new Promise((ok, mal) => { const s = document.createElement("script"); s.src = u; s.onload = ok; s.onerror = () => { delete guiones[u]; s.remove(); mal(new Error("sin conexión")); }; document.head.append(s); }));
$("btnInforme").onclick = () => {
  if (!estado) return;
  parar();
  const paso = 10 * MIN, fin = cielo.ultimo + 60 * MIN, ops = [];
  for (let t = fin; t >= cielo.inicio; t -= paso) ops.unshift(t);
  // arranca donde empezo la tormenta y termina en la ultima imagen; la proyeccion es opcional
  const it = inicioTormenta(), ini = it && (ops.filter((t) => t <= it).at(-1) ?? ops[0]);
  const op = (sel) => ops.map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${hhmm(t)}${t > cielo.ultimo ? " (proy.)" : t === ini ? " (inicio)" : ""}</option>`).join("");
  hoja(`<h2 id="hojaTitulo">Informe en video</h2><p>${LUGARES[lugar][0]}. ${ini ? "Desde que empezó la tormenta hasta ahora." : "Última hora de satélite."} Para incluir la proyección, elige una hora marcada (proy.).</p>
    <div class="rango"><label>Desde<select id="vDesde">${op(ini || (ops.find((t) => t >= cielo.ultimo - 60 * MIN) ?? ops[0]))}</select></label><label>Hasta<select id="vHasta">${op(cielo.ultimo)}</select></label></div>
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
      if (datos.grado) datos.filas = [["Nivel de tormenta", `${GRADOS[datos.grado]}, ${datos.grado} de 4`], ...datos.filas.filter((x) => x[0] !== "Duración restante")];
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
// con un toque, no al arrastrar, y un momento despues: preparar el sonido detiene la pantalla unas decimas en telefonos lentos
addEventListener("click", () => audio?.state !== "running" && (esIOS ? despertar() : setTimeout(despertar, 250))); // el iPhone solo lo permite dentro del toque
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
// saludo del 1 de enero con el tiempo del dia: una vez por dispositivo, sin sonido, para quien no tiene los avisos activados
if (new Date(Date.now() - 18e6).toISOString().startsWith("2027-01-01") && !leer("saludo") && !leer("suscrito")) setTimeout(async () => {
  const a = await fetch(`/api/saludo?lugares=${lugar}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!a?.titulo) return;
  guardar("saludo", 1); $("banner").innerHTML = `<b>${esc(a.titulo)}</b>${esc(a.texto)}`;
  $("banner").hidden = false; clearTimeout(quitar); quitar = setTimeout(() => ($("banner").hidden = true), 15000);
}, 2500);

/* ---------- mensajes superpuestos ---------- */
const cierre = () => { if (!leer("lugares") && !leer("suscrito") && !(esIOS && !instalada)) hojaInicio(); }; // quien llega por un enlace compartido elige despues sus ciudades
const hoja = (html, medio) => { $("hojaCuerpo").innerHTML = html; $("velo").classList.toggle("medio", !!medio); $("velo").hidden = false; };
const cerrar = () => { if (preguntando()) guardar("pregVista", Date.now()); if ($("cTomar")) $("hojaCuerpo").innerHTML = ""; $("velo").hidden = true; if (deEnlace) { deEnlace = false; return cierre(); } setTimeout(pedirUbicacion, 600); };
let deEnlace = false;
$("velo").onclick = (e) => { if (e.target === $("velo")) cerrar(); };
addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
const COMPARTIR = '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
const activos = () => !!leer("suscrito") && hayPush && Notification.permission === "granted";

function avisoBreve(t) { $("banner").textContent = t; $("banner").hidden = false; clearTimeout(quitar); quitar = setTimeout(() => ($("banner").hidden = true), 6000); }

/* ---------- entradas, calificacion y panel del dueño ---------- */
const dispositivo = () => { let q = leer("dispositivo"); if (!q) { q = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); guardar("dispositivo", q); } return q; };
const equipo = esIOS ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Computadora";
// cinco toques en el pie piden el codigo del dueño: sirve para recuperar el panel al reinstalar la app
let toques = [];
document.querySelector("footer").onclick = () => {
  toques = [...toques.filter((t) => Date.now() - t < 3000), Date.now()];
  if (toques.length < 5) return;
  toques = [];
  hoja(`<h2 id="hojaTitulo">Acceso al panel</h2><label class="comentario">Código<input id="hCod" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20"></label><button class="principal" id="hOk">Entrar</button><button class="segundo" id="hNo">Cancelar</button><p class="resultado" id="hEst" aria-live="polite"></p>`, true);
  $("hNo").onclick = cerrar;
  $("hOk").onclick = async () => {
    $("hEst").textContent = "Un momento…";
    try {
      const s = await Promise.race([navigator.serviceWorker?.ready.then((r) => r.pushManager?.getSubscription()), new Promise((b) => setTimeout(b, 3000))]).catch(() => null);
      const r = await mandar("/api/dueno", { codigo: $("hCod").value, endpoint: s?.endpoint });
      guardar("panel", r.panel); verPanel(); cerrar(); $("btnPanel").click();
    } catch (x) { $("hEst").textContent = x.message.replace(/^./, (c) => c.toUpperCase()); }
  };
};
const verPanel = () => { $("btnPanel").hidden = !leer("panel"); };
// solo se envian las ciudades que la persona eligio, no la que sale por defecto
const registrar = (extra) => { if (!leer("panel")) mandar("/api/visita", { id: dispositivo(), equipo, instalada, lugares: leer("lugares") ? mias : [], v: 2, ...extra }).catch(() => {}); };
// una entrada es abrir la app, o volver a ella despues de media hora
function entrar(aviso) {
  if (Date.now() - (+leer("entrada") || 0) < 30 * MIN && !aviso) return;
  if (Date.now() - (+leer("entrada") || 0) >= 30 * MIN) guardar("entradas", (+leer("entradas") || 0) + 1);
  guardar("entrada", Date.now());
  registrar({ aviso });
  // a partir de la sexta entrada se pide la calificacion, nunca con una tormenta encima; si no responde se insiste dos veces mas
  setTimeout(() => {
    if (leer("califico") || (+leer("entradas") || 0) < (+leer("pedirNota") || 6) || (+leer("vecesNota") || 0) >= 3 || !$("velo").hidden || document.hidden || !estado || estado.lugares[lugar]?.tipo !== "nada") return;
    hojaCalificar(true);
  }, 6000);
}
const ESTRELLA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.9 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L2.8 9.6l6.4-.9z"/></svg>';
function hojaCalificar(solo) {
  let n = +(leer("califico") || 0);
  if (solo) { guardar("vecesNota", (+leer("vecesNota") || 0) + 1); guardar("pedirNota", (+leer("entradas") || 0) + 6); }
  hoja(`<h2 id="hojaTitulo">¿Qué te parece la app?</h2><div class="estrellas" role="radiogroup" aria-label="Calificación">${[1, 2, 3, 4, 5].map((i) => `<button role="radio" data-n="${i}" aria-label="${i} de 5" aria-checked="false">${ESTRELLA}</button>`).join("")}</div>
    <label class="comentario">Comentario (opcional)<textarea id="hTexto" maxlength="500" rows="3" placeholder="Qué funciona, qué falla o qué falta"></textarea></label>
    <button class="principal" id="hOk" disabled>Enviar</button><button class="segundo" id="hNo">${solo ? "Ahora no" : "Cancelar"}</button><p class="resultado" id="hTxt" aria-live="polite"></p>`);
  const l = [...document.querySelectorAll(".estrellas button")], ver = () => { l.forEach((b, i) => { b.classList.toggle("si", i < n); b.setAttribute("aria-checked", i + 1 === n); }); $("hOk").disabled = !n; };
  l.forEach((b) => (b.onclick = () => { n = +b.dataset.n; ver(); })); ver();
  $("hNo").onclick = cerrar;
  $("hOk").onclick = async () => {
    $("hOk").disabled = true;
    try { await mandar("/api/opinion", { id: dispositivo(), estrellas: n, texto: $("hTexto").value, equipo }); guardar("califico", n); $("hTxt").textContent = "Enviado. Gracias."; setTimeout(cerrar, 1300); }
    catch (e) { $("hTxt").textContent = "No se envió: " + e.message; $("hOk").disabled = false; }
  };
}
$("btnCalificar").onclick = () => hojaCalificar(false);
$("btnPanel").onclick = async () => { try { if (!window.abrirPanel) await guion("/panel.js"); await abrirPanel(); } catch (e) { avisoBreve("No se pudo abrir el panel: " + e.message); } };

const fichas = (marcadas = mias) => `<div class="fichas" id="fichas">${Object.entries(LUGARES).map(([k, v]) => `<label><input type="checkbox" value="${k}"${marcadas.includes(k) ? " checked" : ""}><span>${v[0]}</span></label>`).join("")}</div>`;
function cuidarFichas() {
  const todas = [...$("fichas").querySelectorAll("input")];
  $("fichas").onchange = (e) => {
    const n = todas.filter((x) => x.checked).length;
    if (n > MAX_CIUDADES) e.target.checked = false;
    boton.disabled = !n;
  };
  const boton = document.querySelector("#hojaCuerpo .principal");
  boton.disabled = !todas.some((x) => x.checked);
  return () => {
    const s = todas.filter((x) => x.checked).map((x) => x.value);
    mias = [...mias.filter((k) => s.includes(k)), ...s.filter((k) => !mias.includes(k))];
    guardar("lugares", mias.join(",")); registrar({ cambio: true });
    if (!mias.includes(lugar)) lugar = mias[0];
    elegir(lugar);
  };
}

// primera vez que se abre: cada persona elige sus ciudades
function hojaInicio() {
  hoja(`<h2 id="hojaTitulo">Elige tus ciudades</h2><p>Hasta ${MAX_CIUDADES}. Se pueden cambiar después con el botón +.</p>${fichas([])}<button class="principal" id="hOk">Continuar</button>`);
  const aplicar = cuidarFichas();
  $("hOk").onclick = () => { mias = []; aplicar(); cerrar(); if (hayPush && !activos() && Notification.permission !== "denied") hojaActivar(true); };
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

// donde se da el permiso si el navegador no lo pregunta o ya lo tiene bloqueado
const esMovil = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
const pasosPermiso = () => (esIOS ? "<li><span>Abre <b>Ajustes</b> y entra en <b>Notificaciones</b></span></li><li><span>Elige <b>Tormentas</b> y activa <b>Permitir notificaciones</b></span></li><li><span>Vuelve a esta app</span></li>"
  : `<li><span>Toca el ícono a la izquierda de la dirección <b>${location.host}</b></span></li><li><span>${esMovil ? "Entra en <b>Permisos</b> y luego en <b>Notificaciones</b>" : "Busca <b>Notificaciones</b>"}</span></li><li><span>Elige <b>Permitir</b>. Los avisos se activan solos</span></li>`);
function hojaPermiso() {
  hoja(`<h2 id="hojaTitulo">El navegador tiene bloqueadas las notificaciones</h2><p>Se permiten así:</p><ol>${pasosPermiso()}</ol><button class="principal" id="hOk">Ya las permití</button><p class="resultado" id="hTxt" aria-live="polite"></p>`);
  $("hOk").onclick = () => (Notification.permission === "granted" ? terminarPermiso() : ($("hTxt").textContent = "Todavía aparecen bloqueadas. Si ya las permitiste, recarga la página."));
}
async function terminarPermiso() {
  if (terminarPermiso.ocupado || Notification.permission !== "granted") return;
  terminarPermiso.ocupado = true;
  const decir = (t) => { if ($("hTxt")) $("hTxt").textContent = t; };
  decir("Un momento…");
  try { await suscribir(); decir("Listo. Te acaba de salir el primer aviso."); setTimeout(cerrar, 1800); } catch (e) { decir(motivo(e)); }
  terminarPermiso.ocupado = false;
}
const motivo = (e) => (/push service|AbortError/i.test(`${e.name} ${e.message}`) ? "El navegador no pudo conectarse con su servicio de avisos. Prueba en Chrome o Edge, fuera de una ventana privada." : "No se pudo activar: " + e.message);
// al permitirlas desde los ajustes del navegador, la suscripcion se completa sola
if (hayPush) navigator.permissions?.query({ name: "notifications" }).then((p) => { p.onchange = () => { if (Notification.permission === "granted" && !$("velo").hidden && $("hTxt")) terminarPermiso(); }; }).catch(() => {});

function hojaActivar(elegidas) {
  if (Notification.permission === "denied") return hojaPermiso();
  const activo = activos();
  hoja(`<h2 id="hojaTitulo">${activo ? "Tus avisos" : "Recibir avisos de tormenta"}</h2>
    <p>${activo ? `Activados en este dispositivo.${estado ? ` Última revisión del satélite: ${hhmm(estado.hora)}.` : ""}` : "La notificación llega aunque la app esté cerrada."}</p>
    <p>Un aviso por tormenta, cuando está por llegar o empieza, con su nivel, la hora y la probabilidad de lluvia. Solo se repite si se vuelve más fuerte.</p>
    ${elegidas === true ? "" : `<h3>Ciudades (hasta ${MAX_CIUDADES})</h3>${fichas()}`}
    <div class="campo" id="cCasa"><span>Vivo en<small>Aquí se avisa toda tormenta con lluvia probable. En tus otras ciudades, solo las fuertes</small></span><span class="horas2"><select id="hCasa" aria-label="Ciudad donde vivo">${Object.entries(LUGARES).map(([k, v]) => `<option value="${k}"${k === gustos().casa ? " selected" : ""}>${v[0]}</option>`).join("")}</select></span></div>
    <label class="campo"><span>Solo tormentas fuertes<small>Niveles 3 y 4 de 4</small></span><input type="checkbox" id="hMin"${leer("minimo") === "3" ? " checked" : ""}></label>
    <label class="campo"><span>Resumen cada mañana<small>A qué horas puede llover ese día</small></span><input type="checkbox" id="hRes"${leer("resumen") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Cuando termina la tormenta</span><input type="checkbox" id="hFin"${leer("fin") === "1" ? " checked" : ""}></label>
    <label class="campo"><span>Rayo cercano<small>A 5 km o menos del centro de tu ciudad, si no hubo aviso de tormenta</small></span><input type="checkbox" id="hRay"${leer("rayo") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Preguntarme si está lloviendo<small>Como mucho una vez al día, con una tormenta sobre tu ciudad</small></span><input type="checkbox" id="hPre"${leer("preguntas") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Calles inundadas en Machala<small>Cuando dos personas confirman la misma calle con foto</small></span><input type="checkbox" id="hCal"${leer("avisoCalles") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Clases suspendidas en Machala<small>UTMACH y planteles, cuando lo publica un medio conocido o coinciden dos publicaciones</small></span><input type="checkbox" id="hCla"${leer("avisoClases") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Cortes de luz programados en Machala<small>Los que publica la prensa, con fecha y sector</small></span><input type="checkbox" id="hLuz"${leer("avisoLuz") === "0" ? "" : " checked"}></label>
    <label class="campo"><span>Horas de silencio<small>Solo pasan tormentas fuertes y advertencias severas del INAMHI</small></span><input type="checkbox" id="hSil"${silencio() ? " checked" : ""}></label>
    <div class="campo" id="cSil"><span>De noche</span><span class="horas2"><select id="hS1" aria-label="Desde">${[19, 20, 21, 22, 23, 0].map((h) => `<option value="${h}"${h === (silencio() || [22])[0] ? " selected" : ""}>${dosCifras(h)}</option>`).join("")}</select>a<select id="hS2" aria-label="Hasta">${[5, 6, 7, 8].map((h) => `<option value="${h}"${h === (silencio() || [0, 6])[1] ? " selected" : ""}>${dosCifras(h)}</option>`).join("")}</select></span></div>
    <button class="principal" id="hSi">${activo ? "Guardar" : "Activar avisos"}</button>
    ${activo ? '<button class="segundo" id="hProbar">Enviarme un aviso de prueba</button><button class="segundo" id="hSonido">' + (esIOS ? "Escuchar el sonido con la app abierta" : "Escuchar el sonido") + '</button><button class="segundo" id="hBaja">Desactivar avisos</button>' : '<button class="segundo" id="hNo">Ahora no</button>'}
    <p class="fino">${esIOS ? "En iPhone, con la app cerrada, los avisos usan el sonido del sistema. " : ""}Estimación automática por satélite. No reemplaza los avisos del INAMHI.</p>
    <p class="resultado" id="hTxt" aria-live="polite"></p>`);
  const ver = () => { $("cSil").hidden = !$("hSil").checked; };
  $("hSil").onchange = ver; ver();
  const aplicar = elegidas === true ? () => {} : cuidarFichas(), decir = (t) => { if ($("hTxt")) $("hTxt").textContent = t; };
  $("hSi").onclick = async () => {
    // El permiso se pide directo en el toque: iPhone lo exige asi.
    const permiso = Notification.requestPermission();
    aplicar(); guardar("minimo", $("hMin").checked ? "3" : "2"); guardar("resumen", $("hRes").checked ? "1" : "0"); guardar("fin", $("hFin").checked ? "1" : "0");
    guardar("rayo", $("hRay").checked ? "1" : "0"); guardar("preguntas", $("hPre").checked ? "1" : "0"); guardar("avisoCalles", $("hCal").checked ? "1" : "0"); guardar("avisoClases", $("hCla").checked ? "1" : "0"); guardar("avisoLuz", $("hLuz").checked ? "1" : "0"); guardar("casa", $("hCasa").value); guardar("silencio", $("hSil").checked ? `${$("hS1").value},${$("hS2").value}` : "");
    $("hSi").disabled = terminarPermiso.ocupado = true; decir("Un momento…");
    // Edge y Chrome a veces no abren la pregunta: solo dejan una campana en la barra de direcciones
    const espera = setTimeout(() => { if (Notification.permission === "default") decir(esMovil ? "Elige Permitir en la pregunta del navegador." : "Elige Permitir en la pregunta del navegador. Si no aparece, toca la campana en la barra de direcciones."); }, 1500);
    try {
      if ((await permiso) !== "granted") { if (Notification.permission === "denied") hojaPermiso(); else decir(`La pregunta se cerró sin respuesta. Toca Activar avisos otra vez${esMovil ? "" : " o la campana en la barra de direcciones"}.`); return; }
      const r = await suscribir();
      if (r.envio === "ok" || r.envio === "guardado") { decir(r.envio === "ok" ? "Listo. Te acaba de salir el primer aviso." : "Guardado."); setTimeout(cerrar, 1800); }
      else decir("Quedó registrado, pero el aviso no salió: " + r.envio);
    } catch (e) { decir(motivo(e)); }
    finally { clearTimeout(espera); terminarPermiso.ocupado = false; if ($("hSi")) $("hSi").disabled = false; }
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

async function mandar(ruta, datos, keepalive = true) { // con keepalive el navegador solo admite envios pequeños
  const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos), keepalive });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  return d;
}
// silencio nocturno guardado como "22,6"
const silencio = () => { const h = (leer("silencio") || "").split(",").map(Number); return h.length === 2 && h[0] !== h[1] ? h : null; };
const gustos = () => ({ rayo: leer("rayo") !== "0", preguntas: leer("preguntas") !== "0", calles: leer("avisoCalles") !== "0", clases: leer("avisoClases") !== "0", luz: leer("avisoLuz") !== "0", fin: leer("fin") === "1", casa: LUGARES[leer("casa")] ? leer("casa") : mias[0], silencio: silencio() });
async function suscribir() {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, mal) => setTimeout(() => mal(new Error("recarga la página e inténtalo otra vez")), 10000))]);
  let s = await reg.pushManager.getSubscription();
  if (!s) {
    const { clave } = await (await fetch("/api/clave")).json();
    s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(clave.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
  }
  const r = await mandar("/api/suscribir", { sub: s.toJSON(), lugares: mias, minimo: +(leer("minimo") || 2), resumen: leer("resumen") !== "0", ...gustos() });
  if (r.yo) guardar("yo", r.yo);
  if (r.panel) { guardar("panel", r.panel); verPanel(); }
  guardar("suscrito", "1"); guardar("version", "8"); marcarPunto();
  return r;
}
const marcarPunto = () => { $("punto").hidden = !!leer("suscrito"); };

function pedirAvisos(manual) {
  const hacePoco = Date.now() - (+leer("luego") || 0) < 86400000;
  if (esIOS && !instalada) { if (manual || !hacePoco) { if (!manual) guardar("luego", Date.now()); hojaInstalarIOS(); } return; }
  if (!hayPush) { if (manual) { hoja('<h2 id="hojaTitulo">Este navegador no permite avisos</h2><p>Abre la app en Chrome (Android) o en Safari con iOS 16.4 o superior.</p><button class="principal" id="hOk">Entendido</button>'); $("hOk").onclick = cerrar; } return; }
  if (!manual && (leer("suscrito") || hacePoco || Notification.permission === "denied")) return;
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
    if (e.data.calle != null) abrirCalle(e.data.calle);
    if (e.data.panel && leer("panel")) $("btnPanel").click();
    if (e.data.tocada) entrar(true);
    if (e.data.pregunta) { hojaPregunta(e.data.pregunta); if (e.data.tocada) preguntaTocada(); }
  });
}
pintarCiudades(); marcarPunto(); verPanel(); if (leer("ubicacion")) ubicar(false); $("ciudad").textContent = LUGARES[lugar][0]; actualizar();
if (activos() && leer("version") !== "8") suscribir().catch(() => {}); // completa las opciones nuevas de quien ya tenia avisos
setInterval(actualizar, 60000); setInterval(() => { pintarGente(); pintarReportes(); }, 15000);
// en la computadora la pagina puede quedar abierta horas: se actualiza cuando nadie la esta usando
let ultimoToque = Date.now(); for (const t of ["pointerdown", "keydown", "wheel"]) addEventListener(t, () => (ultimoToque = Date.now()), { passive: true });
setInterval(() => { if (!document.hidden && Date.now() - ultimoToque > MIN / 2) versionNueva(); }, 5 * MIN);
addEventListener("focus", () => versionNueva()); // en la computadora cambiar de ventana no siempre cuenta como volver a la app
// al volver a la app se comprueba si hay una version nueva y se carga sola
// la version en uso se lee de la copia guardada, que es la que se cargo: si se le preguntara al servidor, una copia vieja pasaria por nueva
const huella = (o = { method: "HEAD", cache: "no-store" }) => fetch("/app.js", o).then((r) => (r.ok && r.headers.get("etag") || "").replace(/^W\//, "")).catch(() => "");
let version0 = "", revisadaV = 0; const enUso = huella({ cache: "force-cache" }).then((h) => (version0 = h)); enUso.then(() => versionNueva());
async function versionNueva() {
  if (Date.now() - revisadaV < MIN) return;
  revisadaV = Date.now();
  const h = await huella();
  if (!h || !version0 || h === version0 || andando || !$("velo").hidden) return;
  // la version nueva tarda unos segundos en llegar a todos los servidores: si aun carga la vieja, se reintenta a los diez minutos y no sin parar
  try { const [q, t] = (sessionStorage.getItem("cargada") || "").split("|"); if (q === h && Date.now() - t < 10 * MIN) return; sessionStorage.setItem("cargada", `${h}|${Date.now()}`); } catch { return; }
  location.reload();
}
addEventListener("pageshow", (e) => { if (e.persisted) { leerGente(); preguntaTocada(); } });
document.addEventListener("visibilitychange", () => { if (document.hidden) return parar(); actualizar(true); versionNueva(); entrar(false); preguntaTocada(); setTimeout(preguntaTocada, 1500); if (leer("ubicacion") && Date.now() - ubicar.t > 10 * MIN) ubicar(false); });
const preguntan = new URLSearchParams(location.search).get("pregunta");
const calleP = new URLSearchParams(location.search).get("calle"), panelP = new URLSearchParams(location.search).get("panel");
entrar(!!pedido);
if (pedido || calleP != null) history.replaceState(null, "", "/");
preguntaTocada();
if (preguntan && LUGARES[pedido]) { hojaPregunta(pedido); }
else if (panelP && leer("panel")) $("btnPanel").click();
else if (calleP != null) { deEnlace = !pedido; abrirCalle(calleP).then(() => { if ($("velo").hidden && deEnlace) { deEnlace = false; cierre(); } }); }
else if (!leer("lugares") && !leer("suscrito") && !(esIOS && !instalada)) hojaInicio(); else setTimeout(() => { pedirAvisos(false); pedirUbicacion(); }, 1500);
