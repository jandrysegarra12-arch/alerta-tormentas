// los reportes del dueño salen marcados solo hacia la vigilancia, con clave, y nadie puede marcarse a si mismo
import { cargar, claves } from "./worker.mjs";
const m = await cargar(), ok = (n, c, x) => console.log(c ? "BIEN" : "MAL ", n, c ? "" : JSON.stringify(x));
const filas = [{ t: 9, lugar: "santa-rosa", quien: "a".repeat(20), v: 2, origen: "app", z: null, ip: "1" }, { t: 8, lugar: "machala", quien: "b".repeat(20), v: 2, origen: "app", z: null, ip: "2" }];
const kv = { duenos: ["sub:" + "a".repeat(40)] }, env = { ...(await claves()), DATOS: { get: async (k) => kv[k] ?? null }, REPORTES: { prepare: () => { const p = { bind: () => p, all: async () => ({ results: filas }) }; return p; } } };
const pedir = (clave) => m.default.fetch(new Request("https://x/api/vigia/reportes", { headers: { Authorization: "Bearer " + clave } }), env, { waitUntil() {} });
const l = await (await pedir("clave-de-prueba")).json(); ok("solo el suyo va marcado", l.length === 2 && l[0].dueno === 1 && !("dueno" in l[1]), l);
kv.duenos = null; const n = await (await pedir("clave-de-prueba")).json(); ok("sin equipos del dueño no se marca ninguno", n.every((x) => !("dueno" in x)), n);
const r = await pedir("otra"); ok("sin la clave no se leen", r.status === 401, r.status);
