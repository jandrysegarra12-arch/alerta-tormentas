// abre Chrome o Edge sin ventana y sin sonido para las pruebas de pantalla. puppeteer-core se busca en MODULOS, en .herramientas o aqui
// SwiftShader dibuja el mapa en las maquinas sin tarjeta grafica, como las de GitHub
import fs from "fs"; import path from "path"; import { createRequire } from "module";
export async function navegador(...mas) {
  const omite = (x) => { console.log("OMITIDA:", x); process.exit(0); };
  const nav = [process.env.CHROME, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((x) => x && fs.existsSync(x));
  if (!nav) omite("no hay Chrome ni Edge");
  let p; try { const q = createRequire(path.resolve(process.env.MODULOS || (fs.existsSync(".herramientas/node_modules") ? ".herramientas" : "."), "x.js"))("puppeteer-core"); p = q.default || q; } catch { omite("falta puppeteer-core (npm install --no-save puppeteer-core)"); }
  return p.launch({ executablePath: nav, headless: true, args: ["--mute-audio", "--no-sandbox", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", ...(process.platform === "linux" ? ["--use-angle=swiftshader"] : []), ...mas] });
}
