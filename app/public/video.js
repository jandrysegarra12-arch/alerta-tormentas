"use strict";
/* Informe en video (MP4 vertical) para compartir. Se genera en el propio celular. */
const VIDEO = { w: 720, h: 1280, fps: 30, mapa: { x: 0, y: 196, w: 720, h: 700 } };

const cargarImagen = (u) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("no se pudo cargar el mapa")); i.src = u; });
const mercY = (la) => Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360));

async function crearInforme({ cielo, estado, lugar, lugares, mias, limites, desde, hasta, datos, avance, cancelado }) {
  const { w, h, fps, mapa: R } = VIDEO;
  await Promise.all([cielo.cargar(desde, hasta), document.fonts.load("600 40px Barlow"), document.fonts.load("600 90px 'Barlow Condensed'"), document.fonts.load("500 24px Barlow")]);
  const [fondo, eloro] = await Promise.all([cargarImagen("/fondo.webp"), cargarImagen("/fondo-eloro.webp")]);
  const [nombre, la0, lo0] = lugares[lugar];

  // encuadre: unos 400 km alrededor de la ciudad, algo corrido para que se vea lo que viene
  const anchoLon = 3.7, cx = lo0 + 0.15, cy = mercY(la0 + 0.15), rad = Math.PI / 180;
  const esc = R.w / (anchoLon * rad), X = (lo) => R.x + R.w / 2 + (lo - cx) * rad * esc, Y = (la) => R.y + R.h / 2 - (mercY(la) - cy) * esc;

  const base = document.createElement("canvas"); base.width = w; base.height = h;
  const b = base.getContext("2d");
  b.fillStyle = "#0f1113"; b.fillRect(0, 0, w, h);
  b.save(); b.beginPath(); b.rect(R.x, R.y, R.w, R.h); b.clip();
  b.fillStyle = "#0f2c52"; b.fillRect(R.x, R.y, R.w, R.h);
  const pegar = (im, [o, s, e, n]) => b.drawImage(im, X(o), Y(n), X(e) - X(o), Y(s) - Y(n));
  pegar(fondo, LIMITES.fondo); pegar(eloro, LIMITES.eloro);
  b.restore();

  const lineas = document.createElement("canvas"); lineas.width = w; lineas.height = h;
  const l = lineas.getContext("2d");
  l.beginPath(); l.rect(R.x, R.y, R.w, R.h); l.clip(); l.lineJoin = "round";
  for (const f of limites.features) {
    const p = f.properties.p;
    if (p !== "ECU" && p !== "PAIS" && p !== "CANTON") continue;
    l.beginPath();
    for (const pol of f.geometry.type === "MultiLineString" ? [f.geometry.coordinates] : f.geometry.coordinates) for (const an of pol) an.forEach(([lo, la], i) => (i ? l.lineTo(X(lo), Y(la)) : l.moveTo(X(lo), Y(la))));
    l.strokeStyle = p === "PAIS" ? "#fff" : p === "ECU" ? "rgba(255,255,255,.7)" : "rgba(255,255,255,.32)"; l.lineWidth = p === "PAIS" ? 2 : p === "ECU" ? 1.5 : 1; l.stroke();
  }
  l.textBaseline = "middle";
  const rotulo = (n, la, lo, mia, izq, dy = 0) => {
    const x = X(lo); let y = Y(la);
    l.beginPath(); l.arc(x, y, mia ? 8 : 4, 0, 7); l.fillStyle = mia ? "#ff6b4a" : "#fff"; l.fill();
    l.lineWidth = mia ? 3 : 1.5; l.strokeStyle = mia ? "#fff" : "#0f1113"; l.stroke();
    y += dy;
    l.font = mia ? "600 27px Barlow" : "500 20px Barlow"; l.textAlign = izq ? "right" : "left";
    l.lineWidth = 4; l.strokeStyle = "rgba(8,12,16,.85)"; l.strokeText(n, x + (izq ? -15 : 15), y); l.fillStyle = "#fff"; l.fillText(n, x + (izq ? -15 : 15), y);
  };
  for (const [n, la, lo] of REFERENCIA) if (![...mias, lugar].some((k) => lugares[k][0] === n) && X(lo) > 20 && X(lo) < w - 60 && Y(la) > R.y + 20 && Y(la) < R.y + R.h - 20) rotulo(n, la, lo, false, false);
  const vistas = [...new Set([...mias, lugar])].map((k) => ({ k, y: Y(lugares[k][1]), izq: k !== lugar && lugares[k][2] <= lo0 + 0.05 })), mover = separar(vistas, 27);
  for (const { k, izq } of vistas) rotulo(lugares[k][0], lugares[k][1], lugares[k][2], k === lugar, izq, mover[k]);

  const gc = document.createElement("canvas"); gc.width = R.w; gc.height = R.h;
  const gl = gc.getContext("webgl2", { premultipliedAlpha: true, preserveDrawingBuffer: true }) || gc.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error("este navegador no permite crear el video");
  const pintor = new Pintor(gl, cielo), [s, o, n, e] = cielo.zona;
  const nx = (lo) => ((X(lo) - R.x) / R.w) * 2 - 1, ny = (la) => 1 - ((Y(la) - R.y) / R.h) * 2;
  const caja = [nx(o), ny(n), nx(e), ny(s)], identidad = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  const lienzo = document.createElement("canvas"); lienzo.width = w; lienzo.height = h;
  const g = lienzo.getContext("2d", { alpha: false });
  const hora = (t) => new Date(t).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
  const fecha = new Date(desde).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Guayaquil" });

  // un titular largo baja de tamaño hasta que entra completo
  let tam = 38, titular; do { titular = `600 ${tam}px Barlow`; g.font = titular; } while (g.measureText(datos.titulo).width > w - 72 && --tam > 22);

  function dibujar(t) {
    gl.viewport(0, 0, R.w, R.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    pintor.plano(identidad, caja, t);
    g.drawImage(base, 0, 0); g.drawImage(gc, R.x, R.y); g.drawImage(lineas, 0, 0);
    const futuro = t > cielo.ultimo + 30000;
    if (Math.abs(t - cielo.ultimo) < 420000) {
      for (const [m, la, lo] of estado.rayos) {
        const x = X(lo), y = Y(la);
        if (x < 0 || x > w || y < R.y + 12 || y > R.y + R.h - 12) continue;
        const v = 1 - 0.6 * Math.min(1, m / 12), d = g.createRadialGradient(x, y, 0, x, y, 20);
        d.addColorStop(0, `rgba(255,255,255,${v})`); d.addColorStop(0.14, `rgba(255,232,140,${0.9 * v})`); d.addColorStop(1, "rgba(255,170,50,0)");
        g.fillStyle = d; g.fillRect(x - 20, y - 20, 40, 40);
      }
    }
    g.textBaseline = "alphabetic"; g.textAlign = "left";
    g.fillStyle = "#f2f3f1"; g.font = "600 46px Barlow"; g.fillText(nombre, 36, 78);
    g.fillStyle = "#9aa1a6"; g.font = "500 24px Barlow"; g.fillText(`${["ponce-enriquez", "cuenca"].includes(lugar) ? "Azuay" : "El Oro"}, Ecuador · ${fecha}`, 36, 116);
    g.fillStyle = futuro ? "#ffb59f" : "#9aa1a6"; g.fillText(futuro ? "Proyección" : "Observado por satélite", 36, 160);
    g.textAlign = "right"; g.fillStyle = "#f2f3f1"; g.font = "600 108px 'Barlow Condensed'"; g.fillText(hora(t), w - 34, 134);
    // linea de tiempo
    const y = R.y + R.h, f = (t - desde) / Math.max(1, hasta - desde), fu = Math.min(1, Math.max(0, (cielo.ultimo - desde) / Math.max(1, hasta - desde)));
    g.fillStyle = "#2a2f34"; g.fillRect(0, y, w, 6); g.fillStyle = "#ffb59f"; g.fillRect(w * fu, y, Math.max(0, w * (f - fu)), 6); g.fillStyle = "#f2f3f1"; g.fillRect(0, y, w * Math.min(f, fu), 6);
    // datos
    g.textAlign = "left"; g.fillStyle = datos.alerta ? "#ff7f61" : "#f2f3f1"; g.font = titular; g.fillText(datos.titulo, 36, y + 64);
    datos.filas.slice(0, 6).forEach(([a, v], i) => {
      const x = 36 + (i % 2) * 336, yy = y + 112 + Math.floor(i / 2) * 78;
      g.fillStyle = "#9aa1a6"; g.font = "500 22px Barlow"; g.fillText(a, x, yy);
      g.fillStyle = "#f2f3f1"; g.font = "600 32px Barlow"; g.fillText(v, x, yy + 34);
    });
    g.fillStyle = "#7d858b"; g.font = "500 19px Barlow"; g.fillText("GOES-19 (NOAA), INAMHI y Open-Meteo. Estimación automática.", 36, h - 26);
  }

  const total = Math.round(Math.min(14, Math.max(5, (hasta - desde) / 60000 / 13)) * fps), pausa = Math.round(1.6 * fps);
  const cuadroEn = (i) => desde + (hasta - desde) * Math.min(1, i / total);
  const soltar = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  try {
    const conf = { codec: "avc1.4d0028", width: w, height: h, bitrate: 3_200_000, framerate: fps };
    const puede = "VideoEncoder" in window && (await VideoEncoder.isConfigSupported(conf).catch(() => null))?.supported;
    if (puede) {
      const destino = new Mp4Muxer.ArrayBufferTarget();
      const mux = new Mp4Muxer.Muxer({ target: destino, video: { codec: "avc", width: w, height: h, frameRate: fps }, fastStart: "in-memory" });
      let fallo = null;
      const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (er) => (fallo = er) });
      enc.configure(conf);
      for (let i = 0; i <= total + pausa; i++) {
        if (cancelado()) { enc.close(); return null; }
        if (fallo) throw fallo;
        dibujar(cuadroEn(i));
        const v = new VideoFrame(lienzo, { timestamp: (i * 1e6) / fps, duration: 1e6 / fps });
        enc.encode(v, { keyFrame: i % 60 === 0 }); v.close();
        while (enc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
        if (i % 4 === 0) { avance(i / (total + pausa)); await new Promise((r) => setTimeout(r, 0)); }
      }
      await enc.flush(); enc.close(); mux.finalize();
      return new File([destino.buffer], nombreArchivo(nombre, desde, "mp4"), { type: "video/mp4" });
    }
    // navegadores sin codificador directo: se graba en tiempo real
    const tipo = ["video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported(t));
    if (!tipo) throw new Error("este navegador no permite crear el video");
    dibujar(desde);
    const rec = new MediaRecorder(lienzo.captureStream(fps), { mimeType: tipo, videoBitsPerSecond: 3_200_000 }), partes = [];
    rec.ondataavailable = (x) => x.data.size && partes.push(x.data);
    const fin = new Promise((r) => (rec.onstop = r)), t0 = performance.now();
    rec.start();
    for (;;) {
      const i = ((performance.now() - t0) / 1000) * fps;
      if (cancelado()) { rec.stop(); return null; }
      if (i > total + pausa) break;
      dibujar(cuadroEn(i)); avance(i / (total + pausa));
      await new Promise(requestAnimationFrame);
    }
    rec.stop(); await fin;
    const limpio = tipo.split(";")[0];
    return new File(partes, nombreArchivo(nombre, desde, limpio.endsWith("mp4") ? "mp4" : "webm"), { type: limpio });
  } finally { soltar(); }
}
const nombreArchivo = (n, t, ext) => `tormenta-${n.toLowerCase().normalize("NFD").replace(/[^a-z]+/g, "-")}-${new Date(t - 5 * 3600000).toISOString().slice(0, 16).replace(/[T:]/g, "-")}.${ext}`;
