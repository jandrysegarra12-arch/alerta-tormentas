"use strict";
// Reportar una calle, "ya bajó el agua", mis lugares, compartir e historial. Se descarga solo al usarlo.
const sinTilde = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const CERCA_CALLE = 0.3, CERCA_BARRIO = 0.6, CERCA_SITIO = 0.4; // km
let tramos = null, pidiendo = null, porId = new Map();
const cargarTramos = () => (pidiendo ||= leerTramos().catch((e) => { pidiendo = null; throw e; }));
async function leerTramos() {
  const r = await fetch("/calles.json"); if (!r.ok) throw new Error("sin conexión");
  const datos = await r.json(), l = []; let corte = performance.now();
  for (const [id, n, x, b, a, de, g] of datos) {
    // por partes de 5 ms: la pantalla sigue respondiendo mientras tanto
    if (performance.now() - corte > 5) { await new Promise((f) => setTimeout(f)); corte = performance.now(); }
    const d = [x, b].filter(Boolean).join(", "), c = { id, n, d, de, q: sinTilde(`${n} ${a} ${d}`) };
    // cada linea: primer punto y luego diferencias, en cienmilesimas de grado
    if (typeof g[0] === "number") c.p = [g[0] / 1e5, g[1] / 1e5];
    else c.l = g.map((v) => { const p = []; let o = 0, y = 0; for (let i = 0; i < v.length; i += 2) { o += v[i]; y += v[i + 1]; p.push([o / 1e5, y / 1e5]); } return p; });
    l.push(c);
  }
  porId = new Map(l.map((c) => [c.id, c]));
  // si la lista de calles cambio, se vuelve a calcular que calles quedan junto a los lugares guardados
  if (leer("tramosV") !== TRAMOS_V) { sitios = sitios.map((s) => ({ ...s, c: junto(l, s.la, s.lo) })); guardarSitios(); guardar("tramosV", TRAMOS_V); }
  return (tramos = l);
}
const medio = (c) => { if (c.p) return c.p; const l = c.l.reduce((a, b) => (b.length > a.length ? b : a)), i = Math.floor(l.length / 2); return l.length > 2 ? l[i] : [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2]; };
const limite = (c) => (c.p ? CERCA_BARRIO : CERCA_CALLE);
const enMetros = (km) => (km < 0.02 ? "junto\u00a0a\u00a0ti" : km < 1 ? `a\u00a0${Math.round(km * 100) * 10}\u00a0m` : `a\u00a0${coma(km, 1)}\u00a0km`);

// La ubicacion se usa solo en el telefono: al servidor va unicamente que la persona esta cerca.
function ubicacionFina() {
  return new Promise((ok, mal) => {
    if (!navigator.geolocation) return mal(new Error("Este navegador no da la ubicación."));
    navigator.geolocation.getCurrentPosition((p) => {
      const m = p.coords.accuracy || 0;
      if (m > 500) return mal(new Error(`Tu ubicación llega con poca precisión (${Math.round(m)} m). Activa la ubicación precisa e inténtalo otra vez.`));
      ok({ la: p.coords.latitude, lo: p.coords.longitude, mas: Math.min(0.2, m / 1000) });
    }, (e) => mal(new Error(e.code !== 1 ? "No se pudo obtener tu ubicación. Inténtalo otra vez." : esIOS ? "La ubicación está bloqueada. Se permite en Ajustes, Privacidad y seguridad, Localización, Sitios web de Safari." : "La ubicación está bloqueada. Permítela en los permisos de esta página.")),
    { enableHighAccuracy: true, maximumAge: MIN, timeout: 15000 });
  });
}

// Lista de calles con buscador. `entre`: las que se pueden elegir, ya ordenadas; `alElegir` recibe la calle o null.
function buscador(caja, alElegir, vacio) {
  let l = [], elegida = null;
  caja.innerHTML = '<label class="comentario">Calle o barrio<input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Buscar por nombre"></label><p class="notaFoto"></p><div class="lista"></div>';
  const [campo, nota, lista] = [caja.querySelector("input"), caja.querySelector("p"), caja.querySelector(".lista")];
  const fila = ({ c, km }) => `<button type="button" data-id="${c.id}" aria-pressed="${c === elegida}"><b>${esc(c.n)}</b><small>${[c.d && esc(c.d[0].toUpperCase() + c.d.slice(1)), km != null && enMetros(km)].filter(Boolean).join(" · ")}</small></button>`;
  const pintar = () => {
    caja.firstElementChild.hidden = !!elegida;
    if (elegida) { nota.textContent = ""; lista.innerHTML = fila(l.find((x) => x.c === elegida) || { c: elegida }) + '<button type="button" class="otra">Elegir otra</button>'; return; }
    const t = sinTilde(campo.value).split(/\s+/).filter((x) => x && !/^(av|av\.|avenida|calle|barrio|ciudadela|cdla\.?)$/.test(x));
    const v = t.length ? l.filter(({ c }) => t.every((x) => c.q.includes(x))).map((x) => ({ x, p: (sinTilde(x.c.n).replace(/^(av\. |calle )/, "").startsWith(t[0]) ? 0 : 2) + (t.every((y) => sinTilde(x.c.n).includes(y)) ? 0 : 1) })).sort((a, b) => a.p - b.p || (a.x.km ?? 0) - (b.x.km ?? 0)).map((q) => q.x) : l[0]?.km != null ? l : [];
    nota.textContent = !l.length ? vacio() : t.length && !v.length ? "No hay calles con ese nombre en la lista." : !t.length && v.length ? "Más cercanas a ti:" : "";
    lista.innerHTML = v.slice(0, t.length ? 12 : 6).map(fila).join("");
  };
  campo.oninput = pintar;
  campo.onkeydown = (e) => { if (e.key === "Enter") campo.blur(); };
  lista.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    elegida = b.classList.contains("otra") ? null : porId.get(b.dataset.id); if (b.classList.contains("otra")) campo.value = "";
    pintar(); alElegir(elegida);
  };
  pintar();
  return { poner: (x) => { l = x; pintar(); }, elegir: (c) => { elegida = c; pintar(); alElegir(c); } };
}

/* ---------- reportar ---------- */
async function hojaCalle(pedida) {
  if (!esMovil) { hoja('<h2 id="hojaTitulo">Reportar calle inundada</h2><p>La foto se toma en el momento y junto a la calle, así que se envía desde el celular. Abre la app ahí y entra en Inundaciones.</p><button class="principal" id="hOk">Entendido</button>'); $("hOk").onclick = cerrar; return; }
  let h = 0, foto = "", cual = null, sitio = null, enviando = false, motivo = "Buscando las calles cercanas a ti…";
  hoja(`<h2 id="hojaTitulo">Reportar calle inundada</h2><p>Solo se puede reportar una calle si estás cerca de ella.</p>
    <div id="cBusca"></div><button class="segundo" id="cReintentar" hidden>Intentar otra vez</button>
    <p class="campo">Altura del agua</p><div class="tres" id="cAlto">${[1, 2, 3].map((i) => `<button data-h="${i}" aria-pressed="false">${ALTURAS[i]}</button>`).join("")}</div>
    <label class="tomar" id="cTomar"><input type="file" id="cFoto" accept="image/*" capture="environment"><span>Tomar foto</span></label>
    <p class="notaFoto">Que se vea el agua junto a llantas, bordillos o puertas. Una IA la revisa y luego la verán otras personas: evita caras y placas. Se borra a las 24 horas.</p>
    <p class="notaFoto">Tu ubicación solo se usa en el teléfono para comprobar que estás cerca. No se envía.</p>
    <p class="resultado" id="hTxt" aria-live="polite"></p><button class="principal" id="hOk" disabled>Enviar</button><button class="segundo" id="hNo">Cancelar</button>`);
  new MutationObserver(() => $("hTxt")?.scrollIntoView({ block: "nearest" })).observe($("hTxt"), { childList: true });
  const caja = $("cBusca"), aqui = () => $("cBusca") === caja, listo = () => { $("hOk").disabled = enviando || !h || !foto || !cual; };
  const b = buscador(caja, (c) => { cual = c; listo(); }, () => motivo);
  const buscar = async () => {
    $("cReintentar").hidden = true; motivo = "Buscando las calles cercanas a ti…"; b.poner([]);
    try {
      const [l, s] = await Promise.all([cargarTramos(), ubicacionFina()]); if (!aqui()) return;
      sitio = s;
      const v = l.map((c) => ({ c, km: kmCalle(c, s.la, s.lo) })).filter(({ c, km }) => km - s.mas <= limite(c)).sort((x, y) => x.km - y.km);
      if (!v.length) motivo = "No hay calles de Machala cerca de ti.";
      b.poner(v);
      const p = pedida && porId.get(pedida);
      if (p && v.some((x) => x.c === p)) b.elegir(p); else if (p) $("hTxt").textContent = `Estás lejos de ${p.n} (${enMetros(kmCalle(p, s.la, s.lo))}). Elige una calle cercana a ti.`;
    } catch (e) { if (!aqui()) return; motivo = e.message.replace(/^./, (q) => q.toUpperCase()); b.poner([]); $("cReintentar").hidden = false; }
  };
  $("cReintentar").onclick = buscar; buscar();
  $("cAlto").onclick = (e) => { const x = e.target.closest("button"); if (!x) return; h = +x.dataset.h; for (const y of $("cAlto").children) y.setAttribute("aria-pressed", y === x); listo(); };
  $("cFoto").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = ""; $("hTxt").textContent = "";
    if (Date.now() - f.lastModified > 30 * MIN) { $("hTxt").textContent = "Esa foto no es de ahora. Toma una en este momento."; return; }
    try { const d = await achicar(f); if (!aqui()) return; foto = d; $("cTomar").style.backgroundImage = `url(${d})`; $("cTomar").classList.add("con"); $("cTomar").lastElementChild.textContent = "Repetir foto"; }
    catch (x) { if (aqui()) $("hTxt").textContent = x.message.replace(/^./, (q) => q.toUpperCase()) + "."; }
    listo();
  };
  $("hNo").onclick = cerrar;
  $("hOk").onclick = async () => {
    enviando = true; listo(); $("hTxt").textContent = "Revisando la foto. Tarda unos segundos…";
    try {
      const r = await mandar("/api/calle", { calle: cual.id, h, cerca: !!sitio, yo: yo(), foto: foto.split(",")[1] }, false);
      guardar("calleT", Date.now()); deGente = r.calles || deGente; pintarInunda();
      const t = r.visible ? "Reporte publicado. Gracias." : "Reporte recibido. Se mostrará cuando otra persona lo confirme.";
      $("txCalle").textContent = t;
      if (aqui()) { $("hTxt").textContent = t + (r.privado ? " La foto no se muestra porque se reconoce a una persona." : ""); $("hOk").hidden = true; $("hNo").textContent = "Cerrar"; }
    } catch (x) { enviando = false; if (aqui()) { $("hTxt").textContent = "No se publicó: " + x.message + "."; listo(); } }
  };
}
// se dibuja de nuevo mas pequeña: asi pesa poco y pierde los datos ocultos (lugar, equipo)
async function achicar(f) {
  const u = URL.createObjectURL(f);
  try {
    const im = await imagen(u);
    for (const [lado, q] of [[1024, 0.72], [900, 0.6], [720, 0.5]]) {
      const k = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      const d = c.toDataURL("image/jpeg", q); c.width = c.height = 0;
      if (d.length < 220000) return d;
    }
    throw new Error("la foto es demasiado grande");
  } finally { URL.revokeObjectURL(u); }
}
const imagen = (u) => new Promise((ok, mal) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => mal(new Error("la foto no se pudo leer")); im.src = u; });

/* ---------- ya bajó el agua ---------- */
async function decirBajo(id, decir) {
  decir("Comprobando que estás cerca…");
  const [, s] = await Promise.all([cargarTramos(), ubicacionFina()]), c = porId.get(id) || calles?.lugares.find((x) => x.id === id), km = c && kmCalle(c, s.la, s.lo);
  if (km == null || km - s.mas > limite(c)) throw new Error("Solo se puede confirmar estando cerca de la calle.");
  const r = await mandar("/api/bajo", { calle: id, cerca: true, yo: yo() });
  deGente = r.calles; guardar("bajo", `${id}|${Date.now()}`); pintarInunda();
  const x = reporteDe(id), falta = BAJARON - (x?.bajo || 0);
  return r.quitada || !x ? "Gracias. La calle se quitó del mapa." : `Gracias. Se quitará cuando lo ${falta === 1 ? "confirme 1 persona más" : `confirmen ${falta} personas más`}.`;
}

/* ---------- compartir ---------- */
const enlaceCalle = (id) => `https://tormentaseloro.pages.dev/?calle=${encodeURIComponent(id)}`;
const textoCalle = (x) => `Calle inundada en Machala: ${x.calleN}${x.d ? `, ${x.d}` : ""}. Agua ${ALTURAS[x.h].toLowerCase()}, ${x.n === 1 ? "según 1 persona" : `según ${x.n} personas`}, a las ${hhmm(x.t * 1000)}.`;
// la foto lleva abajo la calle y la hora: WhatsApp a veces quita el texto que la acompaña
async function tarjeta(x) {
  const r = await fetch(`/api/foto/${x.fotos[0]}.jpg`); if (!r.ok) return null;
  const u = URL.createObjectURL(await r.blob());
  try {
    const im = await imagen(u), W = 1080, alto = Math.min(1350, Math.round((im.naturalHeight / im.naturalWidth) * W)), c = document.createElement("canvas"), g = c.getContext("2d");
    const letra = (n, t) => (g.font = `${n} ${t}px Barlow, sans-serif`), partir = (s) => { const l = [""]; for (const p of s.split(" ")) { const q = `${l.at(-1)} ${p}`.trim(); if (g.measureText(q).width > W - 96 && l.at(-1)) l.push(p); else l[l.length - 1] = q; } return l; };
    letra(700, 54); const a = partir(x.calleN).slice(0, 2); letra(400, 36); const b = x.d ? partir(x.d[0].toUpperCase() + x.d.slice(1)).slice(0, 2) : [];
    const pie = 60 + a.length * 60 + b.length * 46 + 62 + 62;
    c.width = W; c.height = alto + pie;
    g.fillStyle = "#0f1113"; g.fillRect(0, 0, W, c.height);
    const k = Math.max(W / im.naturalWidth, alto / im.naturalHeight), w = im.naturalWidth * k, hh = im.naturalHeight * k;
    g.save(); g.beginPath(); g.rect(0, 0, W, alto); g.clip(); g.drawImage(im, (W - w) / 2, (alto - hh) / 2, w, hh); g.restore();
    let y = alto + 78; const pon = (t, n, s, col, paso) => { letra(n, s); g.fillStyle = col; g.fillText(t, 48, y); y += paso; };
    for (const t of a) pon(t, 700, 54, "#f2f3f1", 60);
    y -= 6; for (const t of b) pon(t, 400, 36, "#a3aaaf", 46);
    y += 8; pon(`Agua ${ALTURAS[x.h].toLowerCase()}, ${new Date(x.t * 1000).toLocaleDateString("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" })}, ${hhmm(x.t * 1000)}`, 600, 38, "#ff9a86", 58);
    pon("Alerta Tormentas El Oro · tormentaseloro.pages.dev", 500, 30, "#a3aaaf", 0);
    const f = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    return new File([f], "calle-inundada.jpg", { type: "image/jpeg" });
  } finally { URL.revokeObjectURL(u); }
}
async function compartirCalle(x, foto) {
  const t = `${textoCalle(x)}\n\nMapa y avisos: ${enlaceCalle(x.calle)}`;
  if (esMovil && navigator.share) {
    const d = foto && navigator.canShare?.({ files: [foto] }) ? { files: [foto], text: t } : { text: t };
    try { await navigator.share(d); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  hoja(`<h2 id="hojaTitulo">Compartir</h2><p class="invita">${esc(t)}</p><a class="principal" id="hWa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(t)}">Enviar por WhatsApp</a><button class="segundo" id="hCop">Copiar mensaje</button><button class="segundo" id="hCer">Cerrar</button>`);
  $("hCop").onclick = async () => { try { await navigator.clipboard.writeText(t); $("hCop").textContent = "Copiado"; } catch { $("hCop").textContent = "No se pudo copiar. Selecciona el texto."; } };
  $("hWa").onclick = $("hCer").onclick = cerrar;
}

/* ---------- mis lugares ---------- */
// calles a 400 m o menos de un punto: {id: metros}. Tambien las zonas que nombra la prensa
function junto(l, la, lo) {
  const r = {}, pon = (k, m) => (r[k] = Math.min(r[k] ?? Infinity, m));
  for (const c of l) { const km = kmCalle(c, la, lo); if (km <= CERCA_SITIO) { pon(c.id, Math.round(km * 1000)); if (c.de) pon(c.de, Math.round(km * 1000)); } }
  return r;
}
async function hojaSitio(i) {
  const viejo = sitios[i], NOMBRES = ["Casa", "Trabajo", "Universidad"], libre = viejo && !NOMBRES.includes(viejo.n);
  let punto = viejo ? { la: viejo.la, lo: viejo.lo } : null, n = viejo ? (libre ? "Otro" : viejo.n) : NOMBRES.find((x) => !sitios.some((s) => s.n === x)) || "Otro";
  hoja(`<h2 id="hojaTitulo">${viejo ? "Cambiar lugar" : "Agregar lugar"}</h2><p>Si se inunda una calle a 400 m o menos, el aviso lo dirá. Se guarda solo en este dispositivo y no se envía.</p>
    <p class="campo">Nombre</p><div class="fichas" id="sNom">${[...NOMBRES, "Otro"].map((x) => `<label><input type="radio" name="sn" value="${x}"${x === n ? " checked" : ""}><span>${x}</span></label>`).join("")}</div>
    <label class="comentario" id="sOtro">¿Cuál?<input type="text" maxlength="24" autocomplete="off" value="${libre ? esc(viejo.n) : ""}"></label>
    <p class="campo">Dónde queda</p><button class="medio" id="sAqui">Usar mi ubicación actual</button><div id="sBusca"></div>
    <p class="resultado" id="hTxt" aria-live="polite">${viejo ? "Ya tiene una ubicación. Cámbiala solo si hace falta." : ""}</p><button class="principal" id="hOk" disabled>Guardar</button>${viejo ? '<button class="segundo" id="sQuitar">Quitar este lugar</button>' : ""}<button class="segundo" id="hNo">Cancelar</button>`);
  const caja = $("sBusca"), otro = $("sOtro").querySelector("input"), aqui = () => $("sBusca") === caja;
  const nombre = () => (n === "Otro" ? otro.value.trim() : n), listo = () => { $("sOtro").hidden = n !== "Otro"; $("hOk").disabled = !punto || !nombre() || !tramos; };
  let motivo = "Cargando las calles…";
  const b = buscador(caja, (c) => { if (c) { const p = medio(c); punto = { lo: p[0], la: p[1] }; $("hTxt").textContent = ""; } else punto = viejo ? { la: viejo.la, lo: viejo.lo } : null; listo(); }, () => motivo);
  $("sNom").onchange = (e) => { n = e.target.value; listo(); }; otro.oninput = listo; listo();
  $("hNo").onclick = cerrar;
  if (viejo) $("sQuitar").onclick = () => { sitios.splice(i, 1); guardarSitios(); pintarSitios(); cerrar(); };
  $("sAqui").onclick = async () => {
    $("hTxt").textContent = "Un momento…";
    try { const s = await ubicacionFina(); if (!aqui()) return; b.elegir(null); punto = s; $("hTxt").textContent = "Ubicación tomada."; listo(); } catch (e) { if (aqui()) $("hTxt").textContent = e.message; }
  };
  $("hOk").onclick = () => {
    const c = junto(tramos, punto.la, punto.lo);
    if (!Object.keys(c).length) { $("hTxt").textContent = "Ese punto está fuera de Machala. Por ahora solo hay calles de Machala."; return; }
    const s = { n: nombre(), la: punto.la, lo: punto.lo, c };
    if (viejo) sitios[i] = s; else sitios.push(s);
    guardarSitios(); pintarSitios(); cerrar();
  };
  try { const l = await cargarTramos(); if (aqui()) { b.poner(l.map((c) => ({ c }))); listo(); } } catch { motivo = "Sin conexión. Inténtalo otra vez."; if (aqui()) b.poner([]); }
}

/* ---------- historial ---------- */
async function hojaHistorial() {
  let c, filas;
  try { [c, filas] = await Promise.all([cargarCalles(), fetch("/api/historial").then((r) => { if (!r.ok) throw new Error(); return r.json(); })]); } catch { return avisoBreve("Sin conexión. Inténtalo otra vez."); }
  const zona = new Map(c.lugares.map((x) => [x.id, x.n])), dias = new Map(), tabla = [];
  const suma = (dia, k, n, mm, f) => {
    const d = dias.get(dia) || { mm: null, z: new Map(), gente: false }; dias.set(dia, d);
    if (mm != null) d.mm = Math.max(d.mm ?? 0, mm);
    if (f?.origen === "gente") d.gente = true;
    d.z.set(k, n); tabla.push([dia, n, f?.d || "", { gente: "Reportes de la gente", redes: "Redes sociales, sin confirmar" }[f?.origen] || "Prensa", f?.gente || "", f?.h ? ALTURAS[f.h] : ""]);
  };
  for (const x of c.lugares) for (const f of x.f) suma(f, x.id, x.n, c.lluvia?.[f]);
  for (const f of filas) { const k = f.de || f.n; if (f.origen !== "gente" && dias.get(f.dia)?.z.has(k)) continue; suma(f.dia, k, f.de ? zona.get(f.de) : f.n, f.mm, f); }
  const veces = new Map(); for (const d of dias.values()) for (const [k, n] of d.z) veces.set(k, { n, v: (veces.get(k)?.v || 0) + 1 });
  const top = [...veces.values()].sort((a, b) => b.v - a.v || a.n.localeCompare(b.n, "es")).slice(0, 10), mx = top[0]?.v || 1;
  const fecha = (f) => new Date(f + "T12:00").toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }), orden = [...dias].sort((a, b) => b[0].localeCompare(a[0]));
  hoja(`<h2 id="hojaTitulo">Historial de inundaciones</h2><p>${orden.length} días con calles inundadas en Machala, según la prensa, las redes sociales y los reportes confirmados en la app.</p>
    <h3>Calles que más se repiten</h3><div class="filas">${top.map((x) => `<div><span>${esc(x.n)}</span><i><b style="width:${(x.v / mx) * 100}%"></b></i><span>${x.v}</span></div>`).join("")}</div><p class="notaFoto">Número de días con inundación publicada o reportada.</p>
    <h3>Por fecha</h3><ul class="coment">${orden.slice(0, 60).map(([f, d]) => `<li><small>${d.mm == null ? "Lluvia sin dato" : `${coma(d.mm, 1)} mm de lluvia`}${d.gente ? " · con reportes de la gente" : ""}</small><b>${fecha(f)}</b>\n${esc([...d.z.values()].join(", "))}<button class="descarga" data-dia="${f}">Descargar informe</button></li>`).join("")}</ul>
    <p class="notaFoto">La lluvia es una estimación: promedio de 8 modelos en las 12 horas más lluviosas del día. Machala no tiene un pluviómetro con datos públicos en línea.</p>
    <button class="principal" id="hBajar">Descargar tabla para Excel</button><button class="segundo" id="hNo">Cerrar</button><p class="resultado" id="hTxt" aria-live="polite"></p>`);
  $("hNo").onclick = cerrar;
  for (const b of document.querySelectorAll(".descarga")) b.onclick = async () => {
    if (b.disabled) return; const t = b.textContent; b.disabled = true; b.textContent = "Preparando el informe…";
    try { const f = await hacerInforme(b.dataset.dia, c, filas); if (!b.isConnected) return; b.textContent = t; b.disabled = false; await entregar(f, b); }
    catch (e) { console.error(e); b.textContent = "No se pudo preparar. Inténtalo otra vez"; b.disabled = false; }
  };
  $("hBajar").onclick = async () => {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`, mm = (f) => { const v = dias.get(f).mm; return v == null ? "" : String(v).replace(".", ","); };
    const t = "\ufeff" + [["Fecha", "Lluvia estimada en 12 h (mm)", "Calle o barrio", "Tramo", "Fuente", "Personas", "Altura del agua"], ...tabla.sort((a, b) => b[0].localeCompare(a[0])).map((x) => [x[0], mm(x[0]), ...x.slice(1)])].map((l) => l.map(q).join(";")).join("\r\n");
    const f = new File([t], "inundaciones-machala.csv", { type: "text/csv" });
    if (await entregar(f)) $("hTxt").textContent = "Tabla descargada.";
  };
}
// en iPhone se abre la hoja de compartir, donde esta "Guardar en Archivos"; si ya paso mucho desde el toque, hace falta otro
async function entregar(f, b) {
  if (esIOS && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); } catch (e) { if (b && e.name === "NotAllowedError") { const h = b.onclick; b.textContent = "Listo: toca para guardarlo"; b.onclick = async () => { b.onclick = h; b.textContent = "Descargar informe"; try { await navigator.share({ files: [f] }); } catch {} }; } }
    return false;
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  if (b) { b.textContent = "Informe descargado"; setTimeout(() => (b.textContent = "Descargar informe"), 4000); }
  return true;
}
async function hacerInforme(dia, c, filas) {
  const [geo, viejas, nueva] = await Promise.all([cargarTramos(), fetch("/jornadas.json").then((r) => r.json()).catch(() => ({})), fetch(`/api/jornada/${dia}`).then((r) => (r.ok ? r.json() : null)).catch(() => null), typeof informeInundacion === "function" || guion("/informe.js")]);
  const zona = new Map(c.lugares.map((x) => [x.id, x])), m = new Map(), dias = new Map(), junta = (f, k) => { if (!dias.has(k)) dias.set(k, new Set()); dias.get(k).add(f); };
  const pon = (k, n, d, o, f) => {
    const g = zona.get(k), t = porId.get(f?.calle), x = m.get(k) || { k, n, d, origen: [], h: 0, gente: 0, fuentes: [], ini: 0, fin: 0, geo: null }; m.set(k, x);
    if (!x.origen.includes(o)) x.origen.push(o);
    if (f?.h > x.h) x.h = f.h; if (f?.gente) x.gente = Math.max(x.gente, f.gente);
    if (f?.ini) { x.ini = Math.min(x.ini || Infinity, f.ini); x.fin = Math.max(x.fin, f.fin); }
    if (f?.fuente) { const i = f.fuente.indexOf("|"), de = f.fuente.slice(0, i), url = f.fuente.slice(i + 1); if (/^https:\/\//.test(url)) x.fuentes.push({ de: o === "redes" ? `Publicación en ${de}` : de, url, t: f.ini }); }
    x.geo ||= g?.l || g?.p ? { l: g.l, p: g.p } : t && (t.l || t.p) ? { l: t.l, p: t.p } : null;
  };
  for (const x of c.lugares) for (const f of x.f) { junta(f, x.id); if (f === dia) pon(x.id, x.n, "", "prensa"); }
  for (const f of filas) { const k = f.de || f.calle; junta(f.dia, k); if (f.dia === dia) pon(k, f.de ? zona.get(f.de)?.n || f.n : f.n, f.de ? "" : f.d, f.origen, f); }
  const l = [...m.values()].map((x) => ({ ...x, antes: [...dias.get(x.k)].filter((f) => f < dia).length })).sort((a, b) => b.antes - a.antes || a.n.localeCompare(b.n, "es"));
  return new File([await informeInundacion(dia, l, nueva || viejas[dia] || null, geo)], `inundacion-machala-${dia}.pdf`, { type: "application/pdf" });
}
