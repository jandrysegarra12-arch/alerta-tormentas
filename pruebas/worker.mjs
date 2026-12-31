// carga app/src/worker.js en Node: el import del JSON de calles solo lo entiende Cloudflare. Las claves son de mentira
import fs from "fs"; import os from "os"; import path from "path"; import { pathToFileURL } from "url";
export async function cargar(calles = "{}") {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tormentas-")), "worker.mjs");
  fs.writeFileSync(f, fs.readFileSync("app/src/worker.js", "utf8").replace(/import TRAMOS from "\.\/calles\.json";/, () => `const TRAMOS = ${calles};`));
  return import(pathToFileURL(f));
}
export async function claves() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { VAPID_PRIVADA: JSON.stringify(await crypto.subtle.exportKey("jwk", k.privateKey)), CLAVE_VIGIA: "clave-de-prueba" };
}
