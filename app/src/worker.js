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

// Un solo aviso para todas las ciudades que sigue la persona.
export function componer(claves, lugares, minimo) {
  const todos = claves.map((k) => lugares[k]).filter(Boolean);
  const con = todos.filter((l) => l.tipo !== "nada" && l.nivel >= minimo);
  if (!con.length) return { titulo: `Sin tormenta en ${lista(todos.map((l) => l.nombre))}`, texto: todos.length === 1 ? todos[0].texto : "Recibirás un aviso si se acerca una.", nivel: 0 };
  const nivel = Math.max(...con.map((l) => l.nivel));
  if (con.length === 1) return { titulo: con[0].titulo, texto: con[0].texto, nivel };
  const aqui = con.filter((l) => l.tipo === "aqui").map((l) => l.nombre), viene = con.filter((l) => l.tipo === "viene").map((l) => l.nombre);
  const titulo = !viene.length ? `Tormenta en ${lista(aqui)}` : !aqui.length ? `Tormenta en camino a ${lista(viene)}` : `Tormenta en ${lista(aqui)}, también va a ${lista(viene)}`;
  const iguales = con.every((l) => l.texto === con[0].texto);
  return { titulo, texto: iguales ? con[0].texto : con.map((l) => `${l.nombre}: ${l.texto}`).join("\n"), nivel };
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
  return { titulo: "Fin de la tormenta", texto: l.map((x) => `${x.titulo}. ${x.texto}`).join("\n"), nivel: 0 };
}
// Una advertencia suele cubrir varias ciudades: se manda la mas grave una sola vez.
export function componerInamhi(claves, adv) {
  const l = claves.map((k) => adv[k]).filter(Boolean);
  if (!l.length) return null;
  const a = l.sort((x, y) => y.nivel - x.nivel)[0];
  return { titulo: a.titulo, texto: a.texto, nivel: 2 };
}
const ciudades = (s) => (Array.isArray(s.lugares) ? s.lugares : [s.lugar]);

// `hacer` recibe lo guardado de la persona y devuelve el aviso (o nada).
async function empujar(env, id, hacer) {
  const s = await env.DATOS.get(id, "json");
  if (!s) return "no existe";
  const aviso = hacer(s);
  if (!aviso) return "nada que enviar";
  aviso.lugar = ciudades(s)[0];
  const r = await fetch(s.endpoint, {
    method: "POST",
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "2400", Urgency: "high", Authorization: await firma(env, s.endpoint) },
    body: await cifrar(JSON.stringify(aviso), s.p256dh, s.auth),
  });
  if (r.status === 404 || r.status === 410) { await env.DATOS.delete(id); return "caducado"; }
  return r.ok ? "ok" : `error ${r.status}: ${(await r.text()).slice(0, 120)}`;
}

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

async function autorizado(req, env) {
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(req.headers.get("Authorization") || "")));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("Bearer " + env.CLAVE_VIGIA)));
  let d = 0;
  for (let i = 0; i < 32; i++) d |= a[i] ^ b[i];
  return !!env.CLAVE_VIGIA && d === 0;
}

function parte(b, n) {
  if (!b) return null;
  const v = new DataView(b);
  let i = 24;
  for (let k = 0; k < n; k++) i += v.getUint32(k * 4);
  return v.getUint32(n * 4) ? b.slice(i, i + v.getUint32(n * 4)) : null;
}

async function rutas(req, env) {
  const { pathname: r } = new URL(req.url);
  if (req.method === "GET") {
    if (r === "/api/clave") return json({ clave: publica(JSON.parse(env.VAPID_PRIVADA)) });
    if (r === "/api/estado") {
      const t = await env.DATOS.get("estado");
      return t ? new Response(t, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30" } }) : json(null, 200);
    }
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
    if (req.method !== "POST") return json({ error: "metodo" }, 405);
    if (r.endsWith("/publicar")) {
      const d = await cuerpoJson(req, 8e6);
      for (const [k, v] of Object.entries(d.cuadros)) await env.DATOS.put("img:" + k, deB64(v), { expirationTtl: 28800 });
      // las proyecciones van juntas en un solo registro: [6 tamaños de 4 bytes][imagenes]
      for (const [k, l] of Object.entries(d.proyeccion || {})) {
        const im = l.slice(0, 6).map(deB64), cab = new DataView(new ArrayBuffer(24));
        im.forEach((x, i) => cab.setUint32(i * 4, x.length));
        await env.DATOS.put("proy:" + k, unir(new Uint8Array(cab.buffer), ...im), { expirationTtl: 7200 });
      }
      await env.DATOS.put("estado", JSON.stringify(d.estado));
      return json({ ok: true });
    }
    if (r.endsWith("/enviar")) {
      const d = await cuerpoJson(req, 4e4);
      const hacer = { tormenta: (s) => componer(ciudades(s), d.lugares, s.minimo || 2), fin: (s) => componerFin(ciudades(s), d.fin || {}, s.minimo || 2), resumen: (s) => componerResumen(ciudades(s), d.resumen), inamhi: (s) => componerInamhi(ciudades(s), d.inamhi || {}) };
      return json(await Promise.all(d.lote.slice(0, 5).map((x) => empujar(env, x.id, hacer[x.tipo]).catch((e) => "error " + e.message))));
    }
  }
  if (req.method === "POST") {
    const d = await cuerpoJson(req);
    if (r === "/api/suscribir") {
      const s = d.sub, sigue = [...new Set(d.lugares)].filter((k) => LUGARES.includes(k)).slice(0, 4);
      if (!endpointValido(s?.endpoint) || s.endpoint.length > 1500 || !s.keys?.p256dh || !s.keys?.auth || !sigue.length) return json({ error: "datos no válidos" }, 400);
      if (deB64(s.keys.p256dh).length !== 65 || deB64(s.keys.auth).length !== 16) return json({ error: "datos no válidos" }, 400);
      const gustos = { lugares: sigue, minimo: d.minimo === 3 ? 3 : 2, resumen: !!d.resumen };
      const id = await idDe(s.endpoint);
      const nuevo = !(await env.DATOS.get(id));
      await env.DATOS.put(id, JSON.stringify({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, ...gustos }), { metadata: gustos });
      const envio = nuevo ? await empujar(env, id, await avisoActual(env)) : "guardado";
      return json({ ok: true, envio });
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
  async scheduled(_, env) {
    if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return;
    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/vigia.yml/dispatches`, {
      method: "POST", body: JSON.stringify({ ref: "main" }),
      headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "alerta-tormentas" },
    });
    if (!r.ok) console.error("github", r.status, await r.text());
  },
};
