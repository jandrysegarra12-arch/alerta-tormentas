"use strict";
// Informe de una inundación en PDF, hecho en el propio teléfono: texto que se puede copiar, mapa y gráficos en líneas. Se descarga solo al usarlo.
// Anchos de Times (normal y negrita), del código 32 al 255 de Windows-1252, en milésimas
const ANCHOS = { R: "6y99bcdwdwn5lm509999dwfo6y996y7qdwdwdwdwdwdwdwdwdwdw7q7qfofofoccplk2ijijk2gzfgk2k299atk2gzopk2k2fgk2ijfggzk2k2q8k2k2gz997q99d1dw99ccdwccdwcc99dwdw7q7qdw7qlmdwdwdwdw99at7qdwdwk2dwdwccdc5kdcf1dwdw9q99dwccrsdwdw99rsfg99op9qgz9q9q9999cccc9qdwrs99r8at99k29qcck26y99dwdwdwdw5kdw99l47odwfo99l499b4fodwdw99dwcl6y99dw8mdwkukukucck2k2k2k2k2k2opijgzgzgzgz99999999k2k2k2k2k2k2k2fok2k2k2k2k2k2fgdwccccccccccccijcccccccccc7q7q7q7qdwdwdwdwdwdwdwfodwdwdwdwdwdwdwdw", B: "6y99ffdwdwrsn57q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwpuk2ijk2k2ijgzlmlmatdwlmijq8k2lmgzlmk2fgijk2k2rsk2k2ij997q99g5dw99dwfgccfgcc99dwfg7q99fg7qn5fgdwfgfgccat99fgdwk2dwdwccay64ayegdwdw9q99dwdwrsdwdw99rsfg99rs9qij9q9q9999dwdw9qdwrs99rsat99k29qcck26y99dwdwdwdw64dw99kr8cdwfu99kr99b4fudwdw99fgf06y99dw96dwkukukudwk2k2k2k2k2k2rsk2ijijijijatatatatk2k2lmlmlmlmlmfulmk2k2k2k2k2gzfgdwdwdwdwdwdwk2cccccccccc7q7q7q7qdwfgdwdwdwdwdwfudwfgfgfgfgdwfgdw" }, ancho = {};
for (const k in ANCHOS) ancho[k] = ANCHOS[k].match(/.{2}/g).map((x) => parseInt(x, 36));
const RAROS = { "€": 128, "‚": 130, "„": 132, "…": 133, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151 };
const codigos = (t) => [...String(t).normalize("NFC").replace(/[\u00a0\u202f]/g, " ").replace(/[\u2010\u2011]/g, "-")].map((c) => { const n = RAROS[c] || c.codePointAt(0); return n >= 32 && n < 256 && !(n > 126 && n < 160 && !RAROS[c]) ? n : 63; });
const mide = (t, f, s) => (codigos(t).reduce((a, c) => a + ancho[f][c - 32], 0) * s) / 1000;
const n2 = (x) => String(Math.round(x * 100) / 100);

class Pdf {
  constructor() { this.W = 595.28; this.H = 841.89; this.mx = 62; this.pags = []; this.nueva(); }
  nueva() { this.p = { o: [], a: [] }; this.pags.push(this.p); this.y = 64; }
  cabe(h) { if (this.y + h > this.H - 62) this.nueva(); }
  op(s) { this.p.o.push(s); }
  // y se mide desde arriba, como en pantalla
  texto(t, x, y, { f = "R", s = 11, c = 0, al = 0 } = {}) {
    if (al) x -= mide(t, f, s) * al;
    this.op(`BT /${f} ${s} Tf ${c} g ${n2(x)} ${n2(this.H - y)} Td <${codigos(t).map((v) => v.toString(16).padStart(2, "0")).join("")}> Tj ET`);
  }
  partir(t, w, f, s) { const l = [""]; for (const p of String(t).split(/\s+/)) { const q = l.at(-1) ? `${l.at(-1)} ${p}` : p; if (mide(q, f, s) > w && l.at(-1)) l.push(p); else l[l.length - 1] = q; } return l; }
  parrafo(t, { f = "R", s = 11, w = this.W - 2 * this.mx, x = this.mx, alto = s * 1.36, tras = 8, just = true } = {}) {
    const l = this.partir(t, w, f, s);
    l.forEach((q, i) => {
      this.cabe(alto); this.y += alto; const huecos = q.split(" ").length - 1, falta = w - mide(q, f, s);
      if (just && i < l.length - 1 && huecos && falta / huecos < s * 0.8) { this.op(`${n2(falta / huecos)} Tw`); this.texto(q, x, this.y - alto * 0.24, { f, s }); this.op("0 Tw"); } else this.texto(q, x, this.y - alto * 0.24, { f, s });
    });
    this.y += tras;
  }
  titulo(t) { this.cabe(70); this.y += 8; this.parrafo(t, { f: "B", s: 13, tras: 4, just: false }); }
  linea(x1, y1, x2, y2, g = 0, w = 0.6) { this.op(`${g} G ${w} w ${n2(x1)} ${n2(this.H - y1)} m ${n2(x2)} ${n2(this.H - y2)} l S`); }
  caja(x, y, w, h, color) { this.op(`${color} rg ${n2(x)} ${n2(this.H - y - h)} ${n2(w)} ${n2(h)} re f`); }
  circulo(x, y, r, pinta) { const k = 0.5523 * r, Y = this.H - y, q = (...v) => v.map(n2).join(" "); this.op(`${q(x + r, Y)} m ${q(x + r, Y + k, x + k, Y + r, x, Y + r)} c ${q(x - k, Y + r, x - r, Y + k, x - r, Y)} c ${q(x - r, Y - k, x - k, Y - r, x, Y - r)} c ${q(x + k, Y - r, x + r, Y - k, x + r, Y)} c ${pinta}`); }
  enlace(x, y, w, h, url) { this.p.a.push([x, this.H - y - h, x + w, this.H - y, url]); }
  // tabla con encabezado que se repite en cada página
  tabla(cols, filas, s = 9.5) {
    const alto = s * 1.24, pad = 4, tot = cols.reduce((a, c) => a + c.w, 0), x0 = this.mx, fila = (v, f) => {
      const l = v.map((t, i) => this.partir(t, cols[i].w - 2 * pad, f, s)), h = Math.max(...l.map((q) => q.length)) * alto + 2 * pad;
      if (this.y + h > this.H - 62) { this.nueva(); if (f === "R") fila(cols.map((c) => c.t), "B"); }
      let x = x0; l.forEach((q, i) => { q.forEach((t, j) => this.texto(t, cols[i].c ? x + cols[i].w / 2 : x + pad, this.y + pad + alto * (j + 0.78), { f, s, al: cols[i].c ? 0.5 : 0 })); x += cols[i].w; });
      if (f === "B") this.linea(x0, this.y, x0 + tot, this.y, 0, 0.8);
      this.y += h; this.linea(x0, this.y, x0 + tot, this.y, f === "B" ? 0 : 0.75, f === "B" ? 0.8 : 0.4);
    };
    fila(cols.map((c) => c.t), "B"); for (const v of filas) fila(v, "R");
    this.linea(x0, this.y, x0 + tot, this.y, 0, 0.8); this.y += 6;
  }
  async archivo(titulo) {
    const te = new TextEncoder(), partes = [], pos = []; let n = 0;
    const pon = (x) => { const b = typeof x === "string" ? te.encode(x) : x; partes.push(b); n += b.length; }, obj = (i, x) => { pos[i] = n; pon(`${i} 0 obj\n`); for (const q of [].concat(x)) pon(q); pon("\nendobj\n"); };
    const hex = (t) => "<FEFF" + [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("") + ">";
    const apretar = async (b) => { if (typeof CompressionStream === "undefined") return null; try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()); } catch { return null; } };
    pon("%PDF-1.4\n"); pon(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const P = this.pags.length, id = (i) => 6 + i * 2;
    obj(1, "<</Type/Catalog/Pages 2 0 R/Lang(es-EC)>>"); obj(2, `<</Type/Pages/Count ${P}/Kids[${this.pags.map((_, i) => `${id(i)} 0 R`).join(" ")}]>>`);
    obj(3, "<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>"); obj(4, "<</Type/Font/Subtype/Type1/BaseFont/Times-Bold/Encoding/WinAnsiEncoding>>");
    obj(5, `<</Title${hex(titulo)}/Creator${hex("Alerta Tormentas El Oro")}>>`);
    for (let i = 0; i < P; i++) {
      const p = this.pags[i], crudo = te.encode(p.o.join("\n")), z = await apretar(crudo), b = z || crudo;
      obj(id(i), `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${this.W} ${this.H}]/Resources<</Font<</R 3 0 R/B 4 0 R>>>>/Contents ${id(i) + 1} 0 R${p.a.length ? `/Annots[${p.a.map(([a, c, d, e, u]) => `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${[a, c, d, e].map(n2).join(" ")}]/A<</S/URI/URI(${encodeURI(decodeURI(u)).replace(/[()\\]/g, "\\$&")})>>>>`).join("")}]` : ""}>>`);
      obj(id(i) + 1, [`<</Length ${b.length}${z ? "/Filter/FlateDecode" : ""}>>stream\n`, b, "\nendstream"]);
    }
    const x = n, T = 6 + P * 2; pon(`xref\n0 ${T}\n0000000000 65535 f \n`); for (let i = 1; i < T; i++) pon(String(pos[i]).padStart(10, "0") + " 00000 n \n");
    pon(`trailer\n<</Size ${T}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${x}\n%%EOF`);
    return new Blob(partes, { type: "application/pdf" });
  }
}

/* ---------- contenido ---------- */
const fLarga = (f) => new Date(f + "T12:00").toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }), relojDe = (h) => { const m = Math.round((((h % 24) + 24) % 24) * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const cuando = (h) => `${h < 0 ? "del día anterior" : h >= 24 ? "del día siguiente" : ""}`, conDia = (h) => `${relojDe(h)}${cuando(h) ? " " + cuando(h) : ""}`, rango = (a, b, m = "de", n = "a") => `${m} ${cuando(a) === cuando(b) || (a < 24 && b === 24) ? relojDe(a) : conDia(a)} ${n} ${a < 24 && a >= 0 && b === 24 ? "24:00" : conDia(b)}`, y_ = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l.at(-1)}`);
const FUENTE = { gente: "Reportes en la app", redes: "Redes sociales, sin confirmar", prensa: "Prensa" };
// filas: [{k, n, d, origen[], h, gente, ini, fin, fuentes[], antes}]; jor: {horas (42, desde el mediodia anterior), mareas}
async function informeInundacion(dia, filas, jor, geo) {
  const d = new Pdf(), A = d.W - 2 * d.mx, H = jor?.horas || [], suma = (a, b) => H.slice(Math.max(0, a + 12), b + 12).reduce((x, y) => x + y, 0), mm = (v) => `${coma(Math.round(v * 10) / 10, 1)} mm`;
  let doce = null; for (let i = -12; i <= 18 && H.length; i++) if (!doce || suma(i, i + 12) > doce.mm + 1e-6) doce = { a: i, mm: suma(i, i + 12) };
  // horas seguidas mas cortas que juntan el 70 % de esas 12 horas
  let fuerte = null; if (doce?.mm >= 1) for (let n = 1; n <= 12 && !fuerte; n++) { let m = null; for (let i = doce.a; i + n <= doce.a + 12; i++) if (!m || suma(i, i + n) > m.s) m = { a: i, b: i + n, s: suma(i, i + n) }; if (m.s >= 0.7 * doce.mm) fuerte = m; }
  const altas = (jor?.mareas || []).filter((x) => x.alta), alta = fuerte && altas.filter((x) => x.h >= fuerte.a - 1 && x.h <= fuerte.b + 1).sort((a, b) => b.m - a.m)[0], delDia = altas.filter((x) => x.h >= 0 && x.h < 24);
  const repite = filas.filter((x) => x.antes), sello = filas.filter((x) => x.ini), hEC = (t) => (t - 18000 - Date.parse(dia + "T00:00Z") / 1000) / 3600, ini = sello.length && Math.min(...sello.map((x) => hEC(x.ini))), fin = sello.length && Math.max(...sello.map((x) => hEC(x.fin)));
  const parcial = Date.now() < Date.parse(dia + "T00:00-05:00") + 30 * 36e5;
  const org = ["prensa", "redes", "gente"].map((o) => [o, filas.filter((x) => x.origen.includes(o)).length]).filter((x) => x[1]);
  d.parrafo("Informe de inundación en Machala", { f: "B", s: 18, tras: 2, just: false });
  d.parrafo(`${fLarga(dia)}. Elaborado con la app Alerta Tormentas El Oro el ${fLarga(new Date(Date.now() - 18e6).toISOString().slice(0, 10))}.`, { tras: 6, just: false }); d.linea(d.mx, d.y, d.W - d.mx, d.y, 0, 0.8); d.y += 6;

  d.titulo("1. Resumen");
  d.parrafo([`El ${fLarga(dia)} se ${filas.length === 1 ? "publicó o reportó 1 sector" : `publicaron o reportaron ${filas.length} sectores`} con agua en Machala.`,
    doce ? `La lluvia estimada fue de ${mm(doce.mm)} en las 12 horas más lluviosas, ${rango(doce.a, doce.a + 12, "entre las", "y las")}${fuerte ? `; la mayor parte cayó ${rango(fuerte.a, fuerte.b)}` : ""}.` : "No hay estimación de lluvia por hora para esta fecha.",
    alta ? `En ese período hubo una pleamar de ${coma(alta.m, 2)} m a las ${conDia(alta.h)} en Puerto Bolívar, condición que dificulta el desagüe por gravedad.` : fuerte && altas.length ? `Las horas de mayor lluvia no coincidieron con la pleamar${delDia.length ? `, que ese día fue a las ${y_(delDia.map((x) => relojDe(x.h))).replace(" y ", " y a las ")}` : ""}.` : "",
    repite.length ? `${repite.length === filas.length ? "Todos los sectores" : `${repite.length} de los ${filas.length} sectores`} ya ${repite.length === 1 && filas.length > 1 ? "tenía" : "tenían"} inundaciones anteriores en el historial de la app.` : "",
    parcial ? "Este informe es parcial: el evento no ha terminado y parte de la lluvia por hora es pronóstico." : ""].filter(Boolean).join(" "));

  d.titulo("2. Datos del evento");
  d.parrafo("Tabla 1. Lluvia, marea y reportes", { s: 10, tras: 3, just: false });
  d.tabla([{ t: "Dato", w: 190 }, { t: "Valor", w: A - 190 }], [
    ["Sectores con agua", ((q) => (org.length === 1 ? `${filas.length}, ${q[org[0][0]]}` : `${filas.length} (${org.map(([o, n]) => `${n} ${q[o]}`).join(", ")})`))({ prensa: "según la prensa", redes: "según redes sociales", gente: "según reportes en la app" })],
    ...(doce ? [["Lluvia máxima en 12 horas", `${mm(doce.mm)}, ${rango(doce.a, doce.a + 12)}`], ["Lluvia del día, de 00:00 a 24:00", mm(suma(0, 24))], ["Hora con más lluvia", (() => { const i = H.indexOf(Math.max(...H)); return `${mm(H[i])}, ${rango(i - 12, i - 11)}`; })()]] : [["Lluvia", "Sin dato"]]),
    ["Pleamares del día, Puerto Bolívar", delDia.length ? delDia.map((x) => `${coma(x.m, 2)} m a las ${relojDe(x.h)}`).join("; ") : "Sin dato"],
    ["Primera y última publicación", sello.length ? (Math.abs(fin - ini) < 0.02 ? conDia(ini) : `${conDia(ini)} y ${conDia(fin)}`) : "Sin registro de la hora"],
  ]);

  d.titulo("3. Sectores con agua");
  d.parrafo("Tabla 2. Sectores publicados o reportados. El número corresponde a la Figura 1", { s: 10, tras: 3, just: false });
  d.tabla([{ t: "N.º", w: 30, c: 1 }, { t: "Sector", w: 156 }, { t: "Fuente", w: 146 }, { t: "Altura del agua", w: 76 }, { t: "Fechas anteriores", w: A - 408, c: 1 }], filas.map((x, i) => [String(i + 1), x.n + (x.d === "Barrio" ? " (barrio)" : x.d ? `, ${x.d}` : "") + (x.geo ? "" : " (sin ubicación en el mapa)"), x.origen.map((o) => FUENTE[o] + (o === "gente" && x.gente ? ` (${x.gente} ${x.gente === 1 ? "persona" : "personas"})` : "")).join("; "), x.h ? ALTURAS[x.h] : "Sin dato", String(x.antes)]));

  await mapaPdf(d, filas, geo, A);
  if (H.length) graficos(d, H, jor.mareas || [], A);

  d.titulo("5. Fuentes y limitaciones");
  const F = [...new Map(filas.flatMap((x) => x.fuentes).map((x) => [x.url, x])).values()];
  if (F.length) { d.parrafo("Publicaciones consultadas:", { tras: 2 }); for (const x of F.slice(0, 20)) { d.cabe(16); d.y += 14; const t = `${x.de}, ${x.t ? conDia(hEC(x.t)) : "sin hora"}`; d.texto("•", d.mx + 6, d.y - 3); d.texto(t, d.mx + 18, d.y - 3); d.texto("Ver publicación", d.mx + 18 + mide(t + "  ", "R", 11), d.y - 3, { c: 0.35 }); d.enlace(d.mx + 18, d.y - 13, mide(t + "  Ver publicación", "R", 11), 14, x.url); } d.y += 8; }
  else d.parrafo("Los sectores de esta fecha se tomaron de noticias publicadas en la prensa digital, recopiladas antes de que la app guardara el enlace de cada una.");
  for (const t of ["Lluvia: promedio de 8 modelos meteorológicos de Open-Meteo para el centro de Machala. Es una estimación, no una medición. Machala no tiene un pluviómetro con datos públicos en línea, así que la lluvia real pudo ser distinta.",
    "Marea: tabla de predicción del INOCAR para Puerto Bolívar. No incluye el efecto del viento ni del oleaje.",
    "Sectores: provienen de publicaciones de prensa y redes, leídas con ayuda de una IA, y de fotos enviadas por usuarios. No es un levantamiento de campo: puede haber sectores inundados que nadie publicó, y la altura del agua es la que indicó cada persona.",
    "Horas: son las de publicación o reporte, no las de inicio y fin de la inundación.", "Calles del mapa: OpenStreetMap, licencia ODbL."]) d.parrafo(t, { tras: 4 });
  d.pags.forEach((p, i) => { d.p = p; d.texto("Alerta Tormentas El Oro, tormentaseloro.pages.dev", d.mx, d.H - 36, { s: 9, c: 0.35 }); d.texto(`${i + 1} de ${d.pags.length}`, d.W - d.mx, d.H - 36, { s: 9, c: 0.35, al: 1 }); });
  return d.archivo(`Informe de inundación en Machala, ${fLarga(dia)}`);
}

async function mapaPdf(d, filas, geo, A) {
  const con = filas.filter((x) => x.geo); if (con.length) d.cabe(400); d.titulo("4. Mapa, lluvia y marea"); if (!con.length) { d.parrafo("Las publicaciones no precisan sectores que se puedan ubicar en el mapa."); return; }
  const pts = con.flatMap((x) => (x.geo.p ? [x.geo.p] : x.geo.l.flat())), k = Math.cos((3.26 * Math.PI) / 180), h = 330;
  let [o, e, s, n] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  // margen de 400 m y ancho minimo de 4 km
  const cx = (o + e) / 2, cy = (s + n) / 2, gr = 1 / 111.32, w = Math.max((e - o) * k + 0.8 * gr, ((n - s + 0.8 * gr) * A) / h, 4 * gr), esc_ = A / w;
  d.cabe(h + 30); const y0 = d.y + 4, X = (p) => d.mx + A / 2 + (p[0] - cx) * k * esc_, Y = (p) => y0 + h / 2 - (p[1] - cy) * esc_, m = (p) => `${n2(X(p))} ${n2(d.H - Y(p))}`;
  const traza = (l) => l.map((p, i) => m(p) + (i ? " l" : " m")).join(" "), dentro = (l) => l.some((p) => X(p) > d.mx - 40 && X(p) < d.mx + A + 40 && Y(p) > y0 - 40 && Y(p) < y0 + h + 40);
  d.op(`q 0.985 g ${n2(d.mx)} ${n2(d.H - y0 - h)} ${n2(A)} ${n2(h)} re W n ${n2(d.mx)} ${n2(d.H - y0 - h)} ${n2(A)} ${n2(h)} re f 0.72 G ${w > 9 * gr ? 0.3 : 0.45} w 1 J 1 j`);
  let i = 0; for (const c of geo) { if (c.l) for (const l of c.l) if (dentro(l)) d.op(traza(l) + " S"); if (++i % 400 === 0) await new Promise((r) => setTimeout(r)); }
  d.op("0.82 0.1 0.16 RG 2.4 w"); for (const x of con) if (x.geo.l) for (const l of x.geo.l) d.op(traza(l) + " S");
  d.op("0.82 0.1 0.16 RG 1 w"); for (const x of con) if (x.geo.p) d.circulo(X(x.geo.p), Y(x.geo.p), Math.max(5, 0.15 * gr * esc_), "S");
  // numeros: si dos chocan, el segundo se corre
  const puestos = []; filas.forEach((x, q) => {
    if (!x.geo) return; const p = x.geo.p || medio(x.geo); let a = X(p), b = Y(p);
    for (let v = 0; v < 60 && (puestos.some(([u, w]) => Math.hypot(a - u, b - w) < 13.5) || a < d.mx + 8 || a > d.mx + A - 8 || b < y0 + 8 || b > y0 + h - 8); v++) { const r = 5 + v * 0.8, g = v * 2.4; a = X(p) + r * Math.cos(g); b = Y(p) + r * Math.sin(g); }
    puestos.push([a, b]); if (Math.hypot(a - X(p), b - Y(p)) > 7) d.op(`0.82 0.1 0.16 RG 0.6 w ${n2(X(p))} ${n2(d.H - Y(p))} m ${n2(a)} ${n2(d.H - b)} l S`);
    d.op("1 g 0 G 0.7 w"); d.circulo(a, b, 6.6, "B"); d.texto(String(q + 1), a, b + 2.9, { f: "B", s: 8.2, al: 0.5 });
  });
  d.op("Q");
  d.op(`0 G 0.7 w ${n2(d.mx)} ${n2(d.H - y0 - h)} ${n2(A)} ${n2(h)} re S`);
  // escala grafica y norte
  const km = [0.25, 0.5, 1, 2, 5].filter((v) => v * gr * esc_ < 120).at(-1) || 0.25, lx = km * gr * esc_, by = y0 + h - 14;
  d.caja(d.mx + 6, by - 14, lx + 16, 22, "1 1 1"); d.linea(d.mx + 14, by, d.mx + 14 + lx, by, 0, 1.4); d.linea(d.mx + 14, by - 3, d.mx + 14, by + 3, 0, 1); d.linea(d.mx + 14 + lx, by - 3, d.mx + 14 + lx, by + 3, 0, 1); d.texto(km < 1 ? `${km * 1000} m` : `${km} km`, d.mx + 14 + lx / 2, by - 4, { s: 8.5, al: 0.5 });
  const nx = d.mx + A - 18, ny = y0 + 16; d.caja(nx - 11, ny - 11, 22, 36, "1 1 1"); d.op(`0 g ${n2(nx)} ${n2(d.H - ny + 7)} m ${n2(nx + 5)} ${n2(d.H - ny - 9)} l ${n2(nx)} ${n2(d.H - ny - 5)} l ${n2(nx - 5)} ${n2(d.H - ny - 9)} l h f`); d.texto("N", nx, ny + 21, { f: "B", s: 10, al: 0.5 });
  d.y = y0 + h + 4; d.parrafo("Figura 1. Sectores con agua. En rojo, las calles y los barrios publicados o reportados; el círculo indica un barrio o un cruce", { s: 10, tras: 8, just: false });
}

function graficos(d, H, mar, A) {
  const izq = 34, an = A - izq, X = (h) => d.mx + izq + ((h + 12) / 42) * an, tope = Math.max(2, Math.ceil(Math.max(...H) * 1.1)), h1 = 118, h2_ = 78;
  d.cabe(h1 + h2_ + 84); let y0 = d.y + 18;
  const eje = (y, alto) => { for (const h of [-12, -6, 0, 6, 12, 18, 24, 30]) d.linea(X(h), y, X(h), y + alto, h % 24 ? 0.88 : 0.6, h % 24 ? 0.4 : 0.8); d.linea(d.mx + izq, y + alto, d.mx + A, y + alto, 0, 0.7); };
  d.texto("Lluvia por hora (mm)", d.mx, y0 - 8, { s: 9 }); eje(y0, h1);
  const paso = tope > 12 ? 5 : tope > 5 ? 2 : 1; for (let v = 0; v <= tope; v += paso) { const y = y0 + h1 - (v / tope) * h1; if (v) d.linea(d.mx + izq, y, d.mx + A, y, 0.88, 0.4); d.texto(String(v), d.mx + izq - 5, y + 3, { s: 8.5, al: 1 }); }
  H.forEach((v, i) => { if (v > 0.02) d.caja(X(i - 12) + 1, y0 + h1 - (v / tope) * h1, an / 42 - 2, (v / tope) * h1, "0.12 0.4 0.75"); });
  y0 += h1 + 26; d.texto("Marea (m)", d.mx, y0 - 8, { s: 9 }); eje(y0, h2_);
  const Ym = (m) => y0 + h2_ - (m / 3.6) * h2_; for (const v of [0, 1, 2, 3]) { if (v) d.linea(d.mx + izq, Ym(v), d.mx + A, Ym(v), 0.88, 0.4); d.texto(String(v), d.mx + izq - 5, Ym(v) + 3, { s: 8.5, al: 1 }); }
  const c = []; for (let i = 0; i < mar.length - 1; i++) { const a = mar[i], b = mar[i + 1]; for (let q = 0; q <= 12; q++) { const h = a.h + ((b.h - a.h) * q) / 12; if (h >= -12 && h <= 30) c.push([X(h), Ym(a.m + ((b.m - a.m) * (1 - Math.cos((Math.PI * q) / 12))) / 2)]); } }
  if (c.length) d.op(`0 0.45 0.4 RG 1.3 w ${c.map(([x, y], i) => `${n2(x)} ${n2(d.H - y)} ${i ? "l" : "m"}`).join(" ")} S`);
  for (const x of mar) if (x.alta && x.h > -10.5 && x.h < 28.5) d.texto(`${relojDe(x.h)}`, X(x.h), Ym(x.m) - 4, { s: 8, al: 0.5 });
  const ye = y0 + h2_ + 11; for (const h of [-12, -6, 0, 6, 12, 18, 24, 30]) d.texto(relojDe(h), X(h), ye, { s: 8.5, al: h === -12 ? 0.2 : h === 30 ? 0.8 : 0.5 });
  for (const [a, b, t] of [[-12, 0, "Día anterior"], [0, 24, "Día del evento"], [24, 30, "Día siguiente"]]) d.texto(t, X((a + b) / 2), ye + 12, { s: 8.5, al: 0.5 });
  d.y = ye + 18; d.parrafo("Figura 2. Lluvia estimada por hora en Machala y marea en Puerto Bolívar, con la hora de cada pleamar", { s: 10, tras: 8, just: false });
}
