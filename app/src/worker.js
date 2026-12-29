// Servidor de Alerta Tormentas (Cloudflare Workers): guarda el estado, los celulares
// suscritos y envia las notificaciones Web Push (RFC 8291 y RFC 8292).

const LUGARES = ["machala", "santa-rosa", "pasaje", "el-guabo", "arenillas", "huaquillas", "pinas", "portovelo", "zaruma", "ponce-enriquez", "cuenca"];
// Solo se envia a los servicios oficiales de Apple, Google, Mozilla y Microsoft.
const SERVICIOS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

const te = new TextEncoder();
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const unir = (...p) => {
  const r = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { r.set(x, i); i += x.length; }
  return r;
};
const json = (d, estado = 200, extra = {}) =>
  new Response(JSON.stringify(d), { status: estado, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra } });

async function hkdf(sal, ikm, info, n) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sal, info }, k, n * 8));
}

export async function cifrar(texto, p256dh, auth) {
  const suPub = deB64(p256dh);
  const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const miPub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const clave = await crypto.subtle.importKey("raw", suPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const comun = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clave }, par.privateKey, 256));
  const ikm = await hkdf(deB64(auth), comun, unir(te.encode("WebPush: info\0"), suPub, miPub), 32);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cuerpo = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, unir(te.encode(texto), new Uint8Array([2]))));
  return unir(sal, new Uint8Array([0, 0, 16, 0, miPub.length]), miPub, cuerpo);
}

async function firma(env, destino) {
  const jwk = JSON.parse(env.VAPID_PRIVADA);
  const k = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const dat = b64u(te.encode(JSON.stringify({ aud: new URL(destino).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: env.ORIGEN })));
  const f = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, te.encode(`${cab}.${dat}`));
  return `vapid t=${cab}.${dat}.${b64u(f)}, k=${publica(jwk)}`;
}
const publica = (jwk) => b64u(unir(new Uint8Array([4]), deB64(jwk.x), deB64(jwk.y)));

const lista = (n) => (n.length < 2 ? n.join("") : n.slice(0, -1).join(", ") + " y " + n.at(-1));

// "las 19:20" en hora de Ecuador, redondeada a 10 minutos
const hora = (t) => { const d = new Date((Math.round(t / 600) * 600 - 18000) * 1000), h = d.getUTCHours(); return `${h === 1 ? "la" : "las"} ${h || "00"}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
// Una frase por situacion: si varias ciudades tienen la misma tormenta (30 min de diferencia o menos) se dice una sola vez.
function frases(con) {
  const g = [], cerca = (a, b) => (a == null || b == null ? a == b : Math.abs(a - b) <= 1800);
  for (const l of con) {
    const x = g.find((q) => q.tipo === l.tipo && (l.ini ? q.ini && q.abierto === l.abierto && cerca(q.ini, l.ini) && cerca(q.fin, l.fin) : q.frase === (l.frase || l.texto)));
    if (!x) { g.push({ tipo: l.tipo, ini: l.ini, fin: l.fin, abierto: l.abierto, frase: l.frase || l.texto, n: [l.nombre] }); continue; }
    x.n.push(l.nombre);
    if (!l.ini) continue;
    x.ini = Math.min(x.ini, l.ini); if (l.fin) x.fin = Math.max(x.fin, l.fin);
    x.frase = `Desde ${hora(x.ini)}${!x.fin ? ". Aún no se puede estimar a qué hora termina." : x.abierto ? `. Continuará al menos hasta ${hora(x.fin)}.` : ` hasta ${hora(x.fin)} aproximadamente.`}`;
  }
  return g.length === 1 ? g[0].frase : g.map((x) => `${lista(x.n)}: ${x.frase[0].toLowerCase()}${x.frase.slice(1)}`).join("\n");
}
// Un solo aviso para todas las ciudades que sigue la persona.
export function componer(claves, lugares, minimo) {
  const todos = claves.map((k) => lugares[k]).filter(Boolean);
  const con = todos.filter((l) => l.tipo !== "nada" && l.nivel >= minimo);
  if (!con.length) return { titulo: `Sin tormenta en ${lista(todos.map((l) => l.nombre))}`, texto: todos.length === 1 ? todos[0].texto : "Recibirás un aviso si se acerca una.", nivel: 0 };
  const nivel = Math.max(...con.map((l) => l.nivel));
  if (con.length === 1) return { titulo: con[0].titulo, texto: con[0].texto, nivel };
  // en la zona exterior de la nube no hay tormenta sobre la ciudad: solo posible lluvia, o la tormenta viene detras
  const ext = (l) => l.clase === "exterior", de = (f) => con.filter(f).map((l) => l.nombre);
  const aqui = de((l) => l.tipo === "aqui" && !ext(l)), viene = de((l) => (l.tipo === "viene" && !ext(l)) || (l.tipo === "aqui" && ext(l) && l.activa)), agua = de((l) => ext(l) && !(l.tipo === "aqui" && l.activa));
  const titulo = agua.length ? [aqui.length && `Tormenta en ${lista(aqui)}`, viene.length && `Tormenta en camino a ${lista(viene)}`, `Posible lluvia en ${lista(agua)}`].filter(Boolean).map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join("; ") : !viene.length ? `Tormenta en ${lista(aqui)}` : !aqui.length ? `Tormenta en camino a ${lista(viene)}` : `Tormenta en ${lista(aqui)}, también va a ${lista(viene)}`;
  const r = con.filter((l) => l.rayos30 && l.rayo_km != null).sort((a, b) => a.rayo_km - b.rayo_km)[0];
  return { titulo, texto: frases(con) + (r ? `\nRayo más cercano: a ${Math.max(1, Math.round(r.rayo_km))} km de ${r.nombre}.` : ""), nivel };
}

function componerResumen(claves, resumen) {
  const r = claves.map((k) => resumen[k]).filter(Boolean);
  if (r.length < 2) return r[0] && { titulo: r[0].titulo, texto: r[0].texto, nivel: 0 };
  return { titulo: "Pronóstico de lluvia de hoy", texto: r.map((x) => `${x.titulo.replace("Hoy en ", "")}. ${x.texto}`).join("\n"), nivel: 0 };
}
// Final de la tormenta. Si termino en varias ciudades a la vez va en un solo aviso.
export function componerFin(claves, fin, minimo) {
  const l = claves.map((k) => fin[k]).filter((x) => x && x.nivel >= minimo);
  if (!l.length) return null;
  if (l.length === 1) return { titulo: l[0].titulo, texto: l[0].texto, nivel: 0 };
  const q = l[0].titulo.match(/^Terminó la (tormenta|lluvia) en /)?.[1];
  if (q && l.every((x) => x.texto === l[0].texto && x.nombre && x.titulo.startsWith(`Terminó la ${q}`))) return { titulo: `Terminó la ${q} en ${lista(l.map((x) => x.nombre))}`, texto: l[0].texto, nivel: 0 };
  return { titulo: "Fin de la tormenta", texto: l.map((x) => `${x.titulo}. ${x.texto}`).join("\n"), nivel: 0 };
}
// Una advertencia suele cubrir varias ciudades: se manda la mas grave una sola vez.
export function componerInamhi(claves, adv) {
  const l = claves.map((k) => adv[k]).filter(Boolean);
  if (!l.length) return null;
  const a = l.sort((x, y) => y.nivel - x.nivel)[0];
  return { titulo: a.titulo, texto: a.texto, nivel: 2 };
}
export function componerRayo(claves, rayo) {
  const l = claves.map((k) => rayo[k]).filter(Boolean).sort((a, b) => a.km - b.km);
  return l.length ? { titulo: l[0].titulo, texto: l[0].texto, nivel: 2 } : null;
}
const ciudades = (s) => (Array.isArray(s.lugares) ? s.lugares : [s.lugar]);

// `hacer` recibe lo guardado de la persona y devuelve el aviso (o nada).
async function empujar(env, id, hacer) {
  const s = await env.DATOS.get(id, "json");
  if (!s) return "no existe";
  const aviso = hacer(s);
  if (!aviso) return "nada que enviar";
  aviso.lugar ||= ciudades(s)[0];
  if (aviso.pregunta) aviso.yo = persona(id);
  const r = await fetch(s.endpoint, {
    method: "POST",
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "2400", Urgency: "high", Authorization: await firma(env, s.endpoint) },
    body: await cifrar(JSON.stringify(aviso), s.p256dh, s.auth),
  });
  if (r.status === 404 || r.status === 410) { await env.DATOS.delete(id); return "caducado"; }
  return r.ok ? "ok" : `error ${r.status}: ${(await r.text()).slice(0, 120)}`;
}

// identificador corto para no contar dos veces a la misma persona
const persona = (id) => id.slice(4, 24);
const idDe = async (endpoint) => "sub:" + b64u(await crypto.subtle.digest("SHA-256", te.encode(endpoint))).slice(0, 32);

function endpointValido(e) {
  try {
    const u = new URL(e);
    return u.protocol === "https:" && SERVICIOS.some((r) => r.test(u.hostname));
  } catch { return false; }
}

async function avisoActual(env) {
  const e = await env.DATOS.get("estado", "json");
  const viejo = !e || Date.now() - Date.parse(e.hora) > 45 * 60000;
  return (s) => (viejo ? { titulo: "Avisos activados", texto: "Recibirás un aviso cuando se acerque una tormenta.", nivel: 0 } : componer(ciudades(s), e.lugares, 2));
}

async function cuerpoJson(req, max = 4000) {
  const t = await req.text();
  if (t.length > max) throw new Error("muy grande");
  return JSON.parse(t);
}

async function iguales(x, y) {
  const [a, b] = await Promise.all([x, y].map(async (q) => new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(q)))));
  let d = 0;
  for (let i = 0; i < 32; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const autorizado = async (req, env) => !!env.CLAVE_VIGIA && iguales(req.headers.get("Authorization") || "", "Bearer " + env.CLAVE_VIGIA);

function parte(b, n) {
  if (!b) return null;
  const v = new DataView(b);
  let i = 24;
  for (let k = 0; k < n; k++) i += v.getUint32(k * 4);
  return v.getUint32(n * 4) ? b.slice(i, i + v.getUint32(n * 4)) : null;
}

/* ---------- reportes de lluvia de la gente ---------- */
const TIPOS_LUGAR = new Set(LUGARES), ESPERA = 900;
async function reportar(req, env) {
  const d = await cuerpoJson(req, 600), ya = Math.floor(Date.now() / 1000);
  if (!TIPOS_LUGAR.has(d.lugar) || ![0, 1, 2].includes(d.v) || !/^[\w-]{12,40}$/.test(d.yo || "") || d.yo === "aeropuerto") return json({ error: "datos no válidos" }, 400);
  const huella = b64u(await crypto.subtle.digest("SHA-256", te.encode(`${req.headers.get("CF-Connecting-IP")}|${Math.floor(ya / 86400)}|${env.CLAVE_VIGIA}`))).slice(0, 16);
  // una persona no puede estar en varias ciudades a la vez, y una misma red no puede inundar el conteo
  const u = await env.REPORTES.prepare("SELECT COUNT(DISTINCT CASE WHEN quien = ?1 THEN lugar END) c, COUNT(DISTINCT CASE WHEN ip = ?2 THEN quien END) n, MAX(quien = ?1 AND lugar = ?4) misma, MAX(quien = ?1) yo FROM reportes WHERE t > ?3").bind(d.yo, huella, ya - 1800, d.lugar).first();
  if ((u.c >= 2 && !u.misma) || (u.n >= 40 && !u.yo)) return json({ error: "ya hay varios reportes tuyos en la última media hora" }, 429);
  // un reporte cada quince minutos por persona (cada lectura toma solo el ultimo); durante el primer minuto se puede corregir un toque equivocado, sin alargar la espera
  const ult = await env.REPORTES.prepare("SELECT lugar, t FROM reportes WHERE quien = ? AND t > ? ORDER BY t DESC LIMIT 1").bind(d.yo, ya - ESPERA).first();
  if (ult) {
    if (ult.lugar !== d.lugar || ya - ult.t > 60) { const m = Math.max(1, Math.ceil((ult.t + ESPERA - ya) / 60)); return json({ error: `ya reportaste hace poco. Podrás reportar otra vez en ${m} min`, espera: ult.t + ESPERA - ya }, 429); }
    await env.REPORTES.prepare("UPDATE reportes SET v = ? WHERE quien = ? AND lugar = ? AND t = ?").bind(d.v, d.yo, ult.lugar, ult.t).run();
    return json({ ok: true, t: ult.t, gente: (await contar(env))[d.lugar] });
  }
  const e = await env.DATOS.get("estado", "json"), l = e?.lugares?.[d.lugar], fresco = l && ya - Date.parse(e.hora) / 1000 < 1500;
  await env.REPORTES.prepare("INSERT OR REPLACE INTO reportes (bloque, lugar, quien, t, v, origen, z, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(Math.floor(ya / 900), d.lugar, d.yo, ya, d.v, d.origen === "aviso" ? "aviso" : "app", fresco && l.z ? JSON.stringify(l.z) : null, huella).run();
  return json({ ok: true, t: ya, gente: (await contar(env))[d.lugar] });
}
// ultima respuesta de cada persona en los ultimos 40 minutos
async function contar(env) {
  const q = await env.REPORTES.prepare("SELECT lugar, quien, v, MAX(t) t FROM reportes WHERE t > ? AND origen != 'aeropuerto' GROUP BY lugar, quien").bind(Math.floor(Date.now() / 1000) - 2400).all(), r = {};
  for (const x of q.results) { const g = (r[x.lugar] ||= { n: 0, si: 0, fuerte: 0 }); g.n++; if (x.v) g.si++; if (x.v === 2) g.fuerte++; }
  return r;
}

// ciudades sobre las que ya respondio esta persona en las ultimas 12 horas: {ciudad: segundos}
async function respondidas(env, yo) {
  const q = await env.REPORTES.prepare("SELECT lugar, MAX(t) t FROM reportes WHERE t > ? AND quien = ? GROUP BY lugar").bind(Math.floor(Date.now() / 1000) - 43200, yo).all();
  return Object.fromEntries(q.results.map((x) => [x.lugar, x.t]));
}

/* ---------- uso de la app, calificaciones y panel del dueño ---------- */
const diaEC = (t = Date.now() / 1000) => Math.floor((t - 18000) / 86400);
const EQUIPOS = ["iPhone", "Android", "Computadora"];
const ID = /^[\w-]{12,40}$/;
const huellaIp = async (req, env) => b64u(await crypto.subtle.digest("SHA-256", te.encode(`${req.headers.get("CF-Connecting-IP")}|${diaEC()}|${env.CLAVE_VIGIA}`))).slice(0, 16);
const sumar = (env, l) => env.REPORTES.batch(l.map(([clave, n]) => env.REPORTES.prepare("INSERT INTO conteo (dia, clave, n) VALUES (?, ?, ?) ON CONFLICT (dia, clave) DO UPDATE SET n = n + excluded.n").bind(diaEC(), clave, n)));

async function visita(req, env) {
  const d = await cuerpoJson(req, 600), ya = Math.floor(Date.now() / 1000), dia = diaEC(ya);
  if (!ID.test(d.id || "") || !EQUIPOS.includes(d.equipo)) return json({ error: "datos no válidos" }, 400);
  const ip = await huellaIp(req, env), sigue = (d.v === 2 && Array.isArray(d.lugares) ? d.lugares : []).filter((k) => LUGARES.includes(k)).slice(0, 4).join(",");
  // una misma red no puede inflar el conteo sin limite
  const u = await env.REPORTES.prepare("SELECT COUNT(*) n, MAX(quien = ?3) yo, MAX(CASE WHEN quien = ?3 THEN veces END) v FROM visitas WHERE dia = ?1 AND (ip = ?2 OR quien = ?3)").bind(dia, ip, d.id).first();
  if ((u.n >= 150 && !u.yo) || u.v >= 200) return json({ ok: true });
  await env.REPORTES.prepare("INSERT INTO visitas (dia, quien, t, equipo, instalada, lugares, ip, nubes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9) ON CONFLICT (dia, quien) DO UPDATE SET veces = veces + ?8, t = excluded.t, instalada = excluded.instalada, lugares = excluded.lugares, nubes = COALESCE(excluded.nubes, nubes)")
    .bind(dia, d.id, ya, d.equipo, d.instalada ? 1 : 0, sigue, ip, d.cambio ? 0 : 1, d.nubes ? String(d.nubes).slice(0, 150) : null).run();
  if (d.cambio || !sigue || d.equipo === "Computadora") return json({ ok: true });
  await sumar(env, [[`hora:${new Date((ya - 18000) * 1000).getUTCHours()}`, 1], ...(d.aviso ? [["aviso:abierto", 1]] : [])]);
  return json({ ok: true });
}

async function opinar(req, env) {
  const d = await cuerpoJson(req, 3000), ip = await huellaIp(req, env);
  if (!ID.test(d.id || "") || ![1, 2, 3, 4, 5].includes(d.estrellas) || !EQUIPOS.includes(d.equipo)) return json({ error: "datos no válidos" }, 400);
  const texto = String(d.texto || "").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, 500);
  const u = await env.REPORTES.prepare("SELECT COUNT(*) n FROM opiniones WHERE ip = ? AND quien != ?").bind(ip, d.id).first();
  if (u.n >= 15) return json({ error: "hay demasiadas calificaciones desde esta red, inténtalo mañana" }, 429);
  await env.REPORTES.prepare("INSERT OR REPLACE INTO opiniones (quien, t, estrellas, texto, equipo, ip) VALUES (?, ?, ?, ?, ?, ?)").bind(d.id, Math.floor(Date.now() / 1000), d.estrellas, texto || null, d.equipo, ip).run();
  return json({ ok: true });
}

// El panel se abre con una llave que solo recibe el celular del dueño (guardado en KV como "dueno" y "duenos").
async function llavePanel(env, dueno) {
  const k = await crypto.subtle.importKey("raw", te.encode(env.CLAVE_VIGIA), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, te.encode("panel:" + dueno)));
}
// Equipos del dueño (celular y computadora): reciben la llave al activar los avisos.
const equiposDueno = async (env) => (await env.DATOS.get("duenos", "json")) || [];
// Si el dueño reinstala la app recupera el panel con su codigo personal (en KV se guarda solo la huella del codigo).
async function recuperarPanel(req, env) {
  const d = await cuerpoJson(req, 2000), hoy = diaEC();
  const mal = await env.REPORTES.prepare("SELECT n FROM conteo WHERE dia = ? AND clave = 'codigo:mal'").bind(hoy).first("n");
  if (mal >= 20) return json({ error: "demasiados intentos, prueba mañana" }, 429);
  const huella = await env.DATOS.get("codigo"), limpio = String(d.codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  if (!huella || !(await iguales(huella, await llavePanel(env, "codigo:" + limpio)))) { await sumar(env, [["codigo:mal", 1]]); return json({ error: "código incorrecto" }, 403); }
  // el equipo queda anotado como del dueño; los que ya tenia siguen entrando
  const id = endpointValido(d.endpoint) && (await idDe(d.endpoint)), l = await equiposDueno(env);
  if (id && !l.includes(id) && (await env.DATOS.get(id))) await env.DATOS.put("duenos", JSON.stringify([id, ...l].slice(0, 6)));
  return json({ panel: await llavePanel(env, await env.DATOS.get("dueno")) });
}
// cuentan los celulares que ya eligieron su ciudad; en iPhone eso solo pasa con la app instalada, asi no se repite la misma persona
const REAL = "equipo != 'Computadora' AND lugares != ''";
async function panel(req, env) {
  const dueno = await env.DATOS.get("dueno");
  if (!dueno || !env.CLAVE_VIGIA || !(await iguales(req.headers.get("Authorization") || "", "Bearer " + (await llavePanel(env, dueno))))) return json({ error: "no autorizado" }, 401);
  const hoy = diaEC(), ya = Math.floor(Date.now() / 1000), q = (s, ...v) => env.REPORTES.prepare(s).bind(...v);
  // las entradas del propio dueño, hechas antes de tener el panel, no cuentan
  const propio = req.headers.get("X-Dispositivo") || "";
  if (ID.test(propio)) await q("DELETE FROM visitas WHERE quien = ?", propio).run();
  const [dias, sumas, todos, nuevos, equipos, curiosos, notas, prom, coment, cont, horas, rep, dec] = (await env.REPORTES.batch([
    q(`SELECT dia, COUNT(*) n, SUM(veces) v FROM visitas WHERE dia > ? AND ${REAL} GROUP BY dia`, hoy - 14),
    q(`SELECT COUNT(DISTINCT CASE WHEN dia = ?1 THEN quien END) hoy, COUNT(DISTINCT CASE WHEN dia > ?1 - 7 THEN quien END) semana, COUNT(DISTINCT quien) mes FROM visitas WHERE dia > ?1 - 30 AND ${REAL}`, hoy),
    q(`SELECT COUNT(DISTINCT quien) n FROM visitas WHERE ${REAL}`),
    q(`SELECT SUM(d = ?1) hoy, SUM(d > ?1 - 7) semana FROM (SELECT MIN(dia) d FROM visitas WHERE ${REAL} GROUP BY quien)`, hoy),
    q(`SELECT equipo, COUNT(DISTINCT quien) n, COUNT(DISTINCT CASE WHEN instalada THEN quien END) inst FROM visitas WHERE dia > ? AND ${REAL} GROUP BY equipo`, hoy - 30),
    q(`SELECT COUNT(DISTINCT quien) n FROM visitas WHERE dia > ? AND quien NOT IN (SELECT quien FROM visitas WHERE ${REAL})`, hoy - 30),
    q("SELECT estrellas, COUNT(*) n FROM opiniones GROUP BY estrellas"),
    q("SELECT AVG(estrellas) p, COUNT(*) n FROM opiniones"),
    q("SELECT t, estrellas, texto, equipo FROM opiniones WHERE texto IS NOT NULL ORDER BY t DESC LIMIT 60"),
    q("SELECT clave, SUM(n) n, SUM(CASE WHEN dia = ?1 THEN n ELSE 0 END) hoy FROM conteo WHERE dia > ?1 - 7 AND clave NOT LIKE 'hora:%' GROUP BY clave", hoy),
    q("SELECT clave, SUM(n) n FROM conteo WHERE dia > ? AND clave LIKE 'hora:%' GROUP BY clave", hoy - 14),
    q("SELECT COUNT(*) n, COUNT(DISTINCT quien) g, SUM(v > 0) si FROM reportes WHERE t > ? AND origen != 'aeropuerto'", ya - 7 * 86400),
    q("SELECT t, lugar, d FROM decisiones ORDER BY t DESC LIMIT 12"),
  ])).map((x) => x.results);
  const subs = [];
  let cursor;
  do { const p = await env.DATOS.list({ prefix: "sub:", cursor }); subs.push(...p.keys.map((k) => k.metadata || {})); cursor = p.list_complete ? null : p.cursor; } while (cursor);
  // las ciudades salen de los celulares con avisos activos: es lo que cada persona eligio
  const viven = {}, siguen = {};
  for (const s of subs) { const l = s.lugares || [], c = s.casa || l[0]; if (c) viven[c] = (viven[c] || 0) + 1; for (const k of l) siguen[k] = (siguen[k] || 0) + 1; }
  const e = await env.DATOS.get("estado", "json");
  return json({
    hoy, dias, personas: { ...sumas[0], total: todos[0].n, nuevasHoy: nuevos[0].hoy || 0, nuevasSemana: nuevos[0].semana || 0, soloMiraron: curiosos[0].n }, equipos,
    nota: { ...prom[0], por: Object.fromEntries(notas.map((x) => [x.estrellas, x.n])), comentarios: coment },
    avisos: { activos: subs.length, viven, siguen }, conteo: Object.fromEntries(cont.map((x) => [x.clave, x])), horas: Object.fromEntries(horas.map((x) => [x.clave.slice(5), x.n])),
    reportes: rep[0], decisiones: dec.map((x) => ({ t: x.t, lugar: x.lugar, ...JSON.parse(x.d) })),
    sistema: e && { hora: e.hora, imagen: e.imagen, rayos: e.rayos_ok, inamhi: e.inamhi_ok, aeropuertos: Object.keys(e.aeropuertos || {}).length, pronostico: e.hora_pron, ajuste: e.ajuste },
  });
}

/* ---------- IA que revisa los reportes ---------- */
const MODELO = "@cf/openai/gpt-oss-120b", TOPE_NEURONAS = 7000; // la cuota gratuita es de 10 000 al dia
async function pensar(req, env) {
  const d = await cuerpoJson(req, 3e4), u = await env.REPORTES.prepare("SELECT n FROM conteo WHERE dia = ? AND clave = 'ia:neuronas'").bind(diaEC()).first();
  if (!env.AI) return json({ error: "sin IA" });
  if (u?.n >= TOPE_NEURONAS) return json({ error: "cuota del día usada" });
  try {
    const r = await env.AI.run(MODELO, {
      messages: [{ role: "system", content: d.sistema }, { role: "user", content: d.datos }], max_tokens: 2500, temperature: 0.2, reasoning_effort: "medium",
      response_format: { type: "json_schema", json_schema: { name: "decision", strict: true, schema: d.esquema } },
    });
    const gasto = r.usage?.neurons || ((r.usage?.prompt_tokens || 0) * 31818 + (r.usage?.completion_tokens || 0) * 68182) / 1e6;
    await sumar(env, [["ia:revisiones", 1], ["ia:neuronas", Math.round(gasto * 10) / 10]]);
    const t = r.choices?.[0]?.message?.content ?? r.response;
    return json({ respuesta: typeof t === "string" ? JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) : t, neuronas: gasto });
  } catch (e) { console.error("IA", e); await sumar(env, [["ia:fallos", 1]]); return json({ error: String(e.message || e).slice(0, 160) }); }
}

async function rutas(req, env) {
  const { pathname: r } = new URL(req.url);
  if (req.method === "GET") {
    if (r === "/api/clave") return json({ clave: publica(JSON.parse(env.VAPID_PRIVADA)) });
    if (r === "/api/estado") {
      const t = await env.DATOS.get("estado");
      return t ? new Response(t, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30" } }) : json(null, 200);
    }
    if (r === "/api/panel") return panel(req, env);
    if (r === "/api/mio") {
      const yo = new URL(req.url).searchParams.get("yo") || "", l = await respondidas(env, yo);
      const p = await env.REPORTES.prepare("SELECT lugar, t FROM preguntas WHERE quien = ? AND t > ?").bind(yo, Math.floor(Date.now() / 1000) - 3600).first();
      return json(p && (l[p.lugar] || 0) < p.t ? { ...l, _: p } : l);
    }
    if (r === "/api/gente") return json(await contar(env), 200, { "Cache-Control": "public, max-age=20" });
    const c = r.match(/^\/api\/cuadro\/(\d{12})(?:p([1-6]))?\.webp$/);
    if (c) {
      const im = c[2] ? parte(await env.DATOS.get("proy:" + c[1], "arrayBuffer"), c[2] - 1) : await env.DATOS.get("img:" + c[1], "arrayBuffer");
      return im ? new Response(im, { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400, immutable" } }) : json({ error: "no existe" }, 404);
    }
  }
  if (r.startsWith("/api/vigia/")) {
    if (!(await autorizado(req, env))) return json({ error: "no autorizado" }, 401);
    if (r.endsWith("/estado")) return json(await env.DATOS.get("estado", "json"));
    if (r.endsWith("/suscriptores")) {
      const todos = [];
      let cursor;
      do {
        const p = await env.DATOS.list({ prefix: "sub:", cursor });
        todos.push(...p.keys.map((k) => ({ id: k.name, ...k.metadata })));
        cursor = p.list_complete ? null : p.cursor;
      } while (cursor);
      return json(todos);
    }
    if (r.endsWith("/reportes")) {
      const q = await env.REPORTES.prepare("SELECT t, lugar, quien, v, origen, z, ip FROM reportes WHERE t > ? ORDER BY t DESC LIMIT 6000").bind(Math.floor(Date.now() / 1000) - 200 * 86400).all();
      return json(q.results);
    }
    if (req.method !== "POST") return json({ error: "metodo" }, 405);
    if (r.endsWith("/observar")) {
      const d = await cuerpoJson(req, 4e3), p = env.REPORTES.prepare("INSERT OR IGNORE INTO reportes (bloque, lugar, quien, t, v, origen, z) VALUES (?, ?, 'aeropuerto', ?, ?, 'aeropuerto', ?)");
      const l = d.filter((x) => TIPOS_LUGAR.has(x.lugar) && Number.isInteger(x.t) && [0, 1, 2].includes(x.v)).slice(0, 5);
      if (l.length) await env.REPORTES.batch(l.map((x) => p.bind(Math.floor(x.t / 900), x.lugar, x.t, x.v, JSON.stringify(x.z))));
      return json({ ok: true });
    }
    if (r.endsWith("/pensar")) return pensar(req, env);
    if (r.endsWith("/publicar")) {
      const d = await cuerpoJson(req, 8e6);
      for (const [k, v] of Object.entries(d.cuadros)) await env.DATOS.put("img:" + k, deB64(v), { expirationTtl: 50400 });
      // las proyecciones van juntas en un solo registro: [6 tamaños de 4 bytes][imagenes]
      for (const [k, l] of Object.entries(d.proyeccion || {})) {
        const im = l.slice(0, 6).map(deB64), cab = new DataView(new ArrayBuffer(24));
        im.forEach((x, i) => cab.setUint32(i * 4, x.length));
        await env.DATOS.put("proy:" + k, unir(new Uint8Array(cab.buffer), ...im), { expirationTtl: 7200 });
      }
      await env.DATOS.put("estado", JSON.stringify(d.estado));
      const nuevas = Object.entries(d.estado.revisiones || {}).filter(([, x]) => x.hora === d.estado.hora);
      if (nuevas.length) await env.REPORTES.batch(nuevas.map(([k, x]) => env.REPORTES.prepare("INSERT OR REPLACE INTO decisiones (t, lugar, d) VALUES (?, ?, ?)")
        .bind(Math.floor(Date.parse(x.hora) / 1000), k, JSON.stringify({ decision: x.decision, causa: x.causa, confianza: x.confianza, texto: x.texto, analisis: x.analisis, n: x.n, si: x.si })))).catch((e) => console.error(e));
      return json({ ok: true });
    }
    if (r.endsWith("/enviar")) {
      const d = await cuerpoJson(req, 4e4);
      const hacer = { tormenta: (s) => componer(ciudades(s), d.lugares, s.minimo || 2), rayo: (s) => componerRayo(ciudades(s), d.rayo || {}), pregunta: (s) => { const k = s.casa || ciudades(s)[0], p = d.pregunta?.[k]; return p ? { ...p, nivel: 0, lugar: k, pregunta: k } : null; },
        fin: (s) => componerFin(ciudades(s), d.fin || {}, s.minimo || 2), resumen: (s) => componerResumen(ciudades(s), d.resumen), inamhi: (s) => componerInamhi(ciudades(s), d.inamhi || {}),
        inunda: (s) => { const a = ciudades(s).includes("machala") && d.inunda?.machala; return a ? { titulo: a.titulo, texto: a.texto, nivel: 2, lugar: "machala" } : null; },
        gente: (s, id) => { const l = ciudades(s).map((k) => d.gente?.[k]).filter((x) => x && !(ya[id]?.[x.lugar] > Date.now() / 1000 - 3600)); return l.length ? { titulo: l[0].titulo, texto: l.map((x, i) => (i ? `${x.titulo}. ` : "") + x.texto).join("\n"), nivel: 3, lugar: l[0].lugar } : null; } };
      // a quien ya respondio durante esta tormenta no se le vuelve a preguntar, y quien reporto la lluvia no necesita que se la avisen
      const ya = {};
      for (const x of d.lote.slice(0, 5)) if (x.tipo === "pregunta" || x.tipo === "gente") ya[x.id] = await respondidas(env, persona(x.id));
      const preguntar = hacer.pregunta, lugarDe = {};
      const res = await Promise.all(d.lote.slice(0, 5).map((x) => empujar(env, x.id, x.tipo !== "pregunta" ? (s) => hacer[x.tipo](s, x.id) : (s) => { const p = preguntar(s); if (p) lugarDe[x.id] = p.lugar; return p && (ya[x.id][p.lugar] || 0) >= (p.desde || 0) ? null : p; }).catch((e) => "error " + e.message)));
      const hechas = d.lote.slice(0, 5).filter((x, i) => x.tipo === "pregunta" && res[i] === "ok");
      if (hechas.length) await env.REPORTES.batch(hechas.map((x) => env.REPORTES.prepare("INSERT OR REPLACE INTO preguntas (quien, lugar, t) VALUES (?, ?, ?)").bind(persona(x.id), lugarDe[x.id], Math.floor(Date.now() / 1000)))).catch((e) => console.error(e));
      const cuenta = {};
      res.forEach((q, i) => { const c = q === "ok" ? "aviso:" + d.lote[i].tipo : q.startsWith("error") ? "aviso:error" : null; if (c) cuenta[c] = (cuenta[c] || 0) + 1; });
      if (Object.keys(cuenta).length) await sumar(env, Object.entries(cuenta)).catch((e) => console.error(e));
      return json(res);
    }
  }
  if (req.method === "POST") {
    if (r === "/api/reporte") return reportar(req, env);
    if (r === "/api/visita") return visita(req, env);
    if (r === "/api/opinion") return opinar(req, env);
    if (r === "/api/dueno") return recuperarPanel(req, env);
    const d = await cuerpoJson(req);
    if (r === "/api/suscribir") {
      const s = d.sub, sigue = [...new Set(d.lugares)].filter((k) => LUGARES.includes(k)).slice(0, 4);
      if (!endpointValido(s?.endpoint) || s.endpoint.length > 1500 || !s.keys?.p256dh || !s.keys?.auth || !sigue.length) return json({ error: "datos no válidos" }, 400);
      if (deB64(s.keys.p256dh).length !== 65 || deB64(s.keys.auth).length !== 16) return json({ error: "datos no válidos" }, 400);
      const h = d.silencio, silencio = Array.isArray(h) && h.length === 2 && h.every((x) => Number.isInteger(x) && x >= 0 && x < 24) && h[0] !== h[1] ? h : null;
      const gustos = { lugares: sigue, minimo: d.minimo === 3 ? 3 : 2, resumen: !!d.resumen, rayo: d.rayo !== false, preguntas: d.preguntas !== false, casa: LUGARES.includes(d.casa) ? d.casa : sigue[0], silencio };
      const id = await idDe(s.endpoint);
      const nuevo = !(await env.DATOS.get(id));
      await env.DATOS.put(id, JSON.stringify({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, ...gustos }), { metadata: gustos });
      const envio = nuevo ? await empujar(env, id, await avisoActual(env)) : "guardado";
      return json({ ok: true, envio, yo: persona(id), ...((await equiposDueno(env)).includes(id) && { panel: await llavePanel(env, await env.DATOS.get("dueno")) }) });
    }
    if (!endpointValido(d.endpoint)) return json({ error: "datos no válidos" }, 400);
    const id = await idDe(d.endpoint);
    if (r === "/api/probar") return json({ envio: await empujar(env, id, await avisoActual(env)) });
    if (r === "/api/baja") { await env.DATOS.delete(id); return json({ ok: true }); }
  }
  return json({ error: "no existe" }, 404);
}

export default {
  async fetch(req, env) {
    try { return await rutas(req, env); } catch (e) { console.error(e); return json({ error: "solicitud no válida" }, 400); }
  },
  // Cada 10 minutos arranca el vigilante en GitHub (si ya esta configurado).
  async scheduled(ev, env) {
    const f = new Date(ev.scheduledTime);
    if (f.getUTCHours() === 9 && f.getUTCMinutes() < 10) {
      const ya = Math.floor(Date.now() / 1000);
      await env.REPORTES.batch([env.REPORTES.prepare("UPDATE reportes SET ip = NULL WHERE t < ? AND ip IS NOT NULL").bind(ya - 172800), env.REPORTES.prepare("DELETE FROM reportes WHERE t < ?").bind(ya - 210 * 86400),
        env.REPORTES.prepare("UPDATE visitas SET ip = NULL WHERE dia < ? AND ip IS NOT NULL").bind(diaEC() - 1), env.REPORTES.prepare("UPDATE opiniones SET ip = NULL WHERE t < ? AND ip IS NOT NULL").bind(ya - 172800),
        env.REPORTES.prepare("DELETE FROM visitas WHERE dia < ?").bind(diaEC() - 400), env.REPORTES.prepare("DELETE FROM conteo WHERE dia < ?").bind(diaEC() - 400), env.REPORTES.prepare("DELETE FROM decisiones WHERE t < ?").bind(ya - 210 * 86400)]).catch((e) => console.error(e));
    }
    if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return;
    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/vigia.yml/dispatches`, {
      method: "POST", body: JSON.stringify({ ref: "main" }),
      headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "alerta-tormentas" },
    });
    if (!r.ok) console.error("github", r.status, await r.text());
  },
};
