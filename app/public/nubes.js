"use strict";
/* Dibuja las nubes del satelite con la GPU.
   Entre dos imagenes (cada 10 min) las nubes se desplazan con el campo de movimiento medido,
   asi la animacion es continua y el celular no procesa pixeles por su cuenta. */

// temperatura del tope de la nube (C) -> r, g, b, opacidad
// los cambios de color coinciden con los niveles: debil (-52), moderado (-58), fuerte (-65) y extremo (-73)
const ESCALA = [[-90, 255, 214, 130, 250], [-81, 250, 128, 70, 250], [-75, 230, 46, 78, 249], [-72, 176, 40, 150, 248], [-66, 122, 46, 178, 246], [-64, 40, 66, 186, 243], [-59, 28, 104, 208, 239],
  [-57, 88, 168, 226, 233], [-52, 150, 208, 238, 228], [-49, 226, 236, 244, 226], [-46, 246, 249, 252, 224], [-30, 244, 247, 250, 190], [-12, 230, 236, 243, 108], [4, 222, 230, 240, 34], [14, 220, 230, 240, 0]];

function tablaColor() {
  const d = new Uint8Array(256 * 4);
  for (let v = 0; v < 256; v++) {
    const t = (v / 255) * 105 - 90;
    let k = ESCALA.findIndex((p) => p[0] >= t);
    if (k < 0) k = ESCALA.length - 1;
    const b = ESCALA[k], a = ESCALA[Math.max(0, k - 1)], f = b === a ? 0 : Math.min(1, (t - a[0]) / (b[0] - a[0]));
    for (let q = 0; q < 4; q++) d[v * 4 + q] = Math.round(a[q + 1] + (b[q + 1] - a[q + 1]) * f);
  }
  return d;
}

const TABLA = tablaColor();
// la imagen se pasa a grises en el procesador: en varios Android la copia directa a la tarjeta grafica llega vacia
let lienzoGris = null;
function aGrises(im) {
  lienzoGris ||= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const w = im.width, h = im.height, g = lienzoGris;
  g.canvas.width = w; g.canvas.height = h; g.drawImage(im, 0, 0);
  const o = g.getImageData(0, 0, w, h).data, d = new Uint8Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = o[i * 4];
  im.close?.(); g.canvas.width = g.canvas.height = 1;
  return { w, h, d };
}

/* ---------- imagenes compartidas entre el mapa y el video ---------- */
class Cielo {
  constructor() { this.cuadros = []; this.pedidos = new Map(); }

  poner(estado) {
    const hora = (c) => Date.UTC(+c.slice(0, 4), +c.slice(4, 6) - 1, +c.slice(6, 8), +c.slice(8, 10), +c.slice(10, 12)) + 300000;
    const antes = new Map(this.cuadros.map((c) => [c.clave, c]));
    this.zona = estado.zona;
    this.cuadros = estado.cuadros.map((clave) => antes.get(clave) || { clave, t: hora(clave), imagen: null, flujo: this.leerFlujo(estado.flujos?.[clave]) });
    this.inicio = this.cuadros[0].t;
    this.ultimo = this.cuadros.at(-1).t;
    // imagenes proyectadas: siguen a la ultima observada y se mueven con el mismo campo
    const u = this.cuadros.at(-1);
    (estado.proyeccion || []).forEach((clave, i) => this.cuadros.push(antes.get(clave) || { clave, t: u.t + (i + 1) * 600000, imagen: null, flujo: u.flujo }));
  }

  leerFlujo(texto) {
    const s = texto ? atob(texto) : "", n = Math.round(Math.sqrt(s.length / 2)) || 1, d = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      d[i * 4] = ((s.charCodeAt(i) << 24) >> 24) + 128 || 128;
      d[i * 4 + 1] = ((s.charCodeAt(n * n + i) << 24) >> 24) + 128 || 128;
      d[i * 4 + 3] = 255;
    }
    return { n, d };
  }

  cargar(desde, hasta) {
    const l = this.cuadros.filter((c, i, a) => (a[i + 1]?.t ?? c.t) >= desde && (a[i - 1]?.t ?? c.t) <= hasta);
    // si falta alguna imagen vieja la animacion sigue con las demas
    return Promise.allSettled(l.map((c) => {
      if (c.imagen) return c;
      if (!this.pedidos.has(c.clave)) this.pedidos.set(c.clave, fetch(`/api/cuadro/${c.clave}.webp`).then((r) => { if (!r.ok) throw new Error("imagen no disponible"); return r.blob(); })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" })).then((im) => { c.imagen = aGrises(im); return c; })
        .catch((e) => { this.pedidos.delete(c.clave); throw e; }));
      return this.pedidos.get(c.clave);
    })).then((r) => { if (r.length && r.every((x) => x.status === "rejected")) throw r[0].reason; });
  }

  // las dos imagenes que rodean ese instante y cuanto hay que desplazar cada una (en horas)
  en(t) {
    const l = this.cuadros.filter((c) => c.imagen);
    if (!l.length) return null;
    const u = l.at(-1);
    if (t >= u.t) return { a: u, b: u, mezcla: 0, ha: (t - u.t) / 3600000, hb: 0 };
    let i = l.findIndex((c) => c.t > t);
    if (i <= 0) return { a: l[0], b: l[0], mezcla: 0, ha: 0, hb: 0 };
    const a = l[i - 1], b = l[i], f = (t - a.t) / (b.t - a.t);
    return { a, b, mezcla: f, ha: (t - a.t) / 3600000, hb: (b.t - t) / 3600000 };
  }
}

/* ---------- sombreadores ---------- */
const COMUN = `
precision highp float;
precision highp sampler2D;
uniform sampler2D uA, uB, uF, uL;
uniform float uMezcla, uHa, uHb;
uniform vec2 uKm;
varying vec2 vUv;
float temp(vec2 uv) {
  vec2 v = (texture2D(uF, uv).rg * 255.0 - 128.0) / uKm;
  v.y = -v.y;
  float a = texture2D(uA, uv - v * uHa).r;
  if (uMezcla <= 0.0) return a * 105.0 - 90.0;
  return mix(a, texture2D(uB, uv + v * uHb).r, uMezcla) * 105.0 - 90.0;
}
vec4 color(float t) { return texture2D(uL, vec2(clamp((t + 90.0) / 105.0, 0.002, 0.998), 0.5)); }
float borde(vec2 uv) { vec2 b = min(uv, 1.0 - uv) / 0.07; return clamp(min(b.x, b.y), 0.0, 1.0); }
`;
const VERTICE = `
attribute vec2 aPos;
uniform mat4 uM;
uniform vec4 uCaja;   // x0, y0, x1, y1 en coordenadas del destino
uniform vec4 uUv;     // el mismo recuadro dentro de la imagen
varying vec2 vUv;
void main() {
  vUv = mix(uUv.xy, uUv.zw, aPos);
  gl_Position = uM * vec4(mix(uCaja.xy, uCaja.zw, aPos), 0.0, 1.0);
}`;
const PLANO = COMUN + `
void main() {
  // promedio de cuatro puntos: borra los cuadritos de la compresion. Los mismos puntos dan el relieve (luz del noroeste)
  const vec2 p = vec2(0.0016, 0.0);
  float no = temp(vUv - p.xx), se = temp(vUv + p.xx), ne = temp(vUv + vec2(p.x, -p.x)), so = temp(vUv + vec2(-p.x, p.x)), c0 = temp(vUv);
  float borroso = (no + se + ne + so) * 0.25, t = mix(c0, borroso * 0.8 + c0 * 0.2, 1.0 - smoothstep(-48.0, -35.0, borroso));
  float r = (no - se) * 1.35;
  vec4 c = color(t);
  c.rgb *= clamp(1.0 + r * 0.013, 0.80, 1.10);
  c.a *= borde(vUv);
  gl_FragColor = vec4(min(c.rgb, 1.0) * c.a, c.a);
}`;
/* ---------- pintor: sirve para el mapa y para el video ---------- */
class Pintor {
  constructor(gl, cielo) {
    this.gl = gl; this.cielo = cielo; this.texturas = new Map();
    this.planas = null;
    this.vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.color = this.textura(256, 1, TABLA);
  }

  programa(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [tipo, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const q = gl.createShader(tipo);
      gl.shaderSource(q, s); gl.compileShader(q);
      if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q));
      gl.attachShader(p, q);
    }
    gl.linkProgram(p);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); }
    return { p, u, pos: gl.getAttribLocation(p, "aPos") };
  }

  textura(w, h, datos, gris) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (gris) {
      const dos = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
      gl.texImage2D(gl.TEXTURE_2D, 0, dos ? gl.R8 : gl.LUMINANCE, w, h, 0, dos ? gl.RED : gl.LUMINANCE, gl.UNSIGNED_BYTE, datos);
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, datos);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  de(c) {
    let t = this.texturas.get(c.clave);
    if (!t) {
      // las que ya no estan en la lista se liberan
      const vivas = new Set(this.cielo.cuadros.map((x) => x.clave));
      for (const [k, v] of this.texturas) if (!vivas.has(k)) { this.gl.deleteTexture(v.im); this.gl.deleteTexture(v.fl); this.texturas.delete(k); }
      t = { im: this.textura(c.imagen.w, c.imagen.h, c.imagen.d, true), fl: this.textura(c.flujo.n, c.flujo.n, c.flujo.d) };
      this.texturas.set(c.clave, t);
    }
    return t;
  }

  kilometros() { const [s, o, n, e] = this.cielo.zona; return [(e - o) * 111.2, (n - s) * 110.8]; }

  preparar(prog, m, t) {
    const gl = this.gl, q = this.cielo.en(t);
    if (!q) return false;
    const a = this.de(q.a), b = this.de(q.b), u = prog.u;
    gl.useProgram(prog.p);
    [a.im, b.im, b.fl, this.color].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); });
    ["uA", "uB", "uF", "uL"].forEach((x, i) => u[x] && gl.uniform1i(u[x], i));
    gl.uniform1f(u.uMezcla, q.mezcla); gl.uniform1f(u.uHa, q.ha); gl.uniform1f(u.uHb, q.hb);
    gl.uniform2fv(u.uKm, this.kilometros());
    gl.uniformMatrix4fv(u.uM, false, m);
    if (gl.bindVertexArray) gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
    gl.enableVertexAttribArray(prog.pos);
    gl.vertexAttribPointer(prog.pos, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  // caja: donde cae toda la zona en el destino [x0, y0 (norte), x1, y1 (sur)]
  plano(m, caja, t) {
    this.planas ||= this.programa(VERTICE, PLANO);
    if (!this.preparar(this.planas, m, t)) return;
    const gl = this.gl, u = this.planas.u;
    gl.uniform4fv(u.uCaja, caja); gl.uniform4f(u.uUv, 0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/* ---------- respaldo sin tarjeta grafica: colorea la imagen mas cercana en un lienzo ---------- */
class PintorSimple {
  constructor(cielo) { this.cielo = cielo; this.lienzo = document.createElement("canvas"); this.lienzo.width = this.lienzo.height = 617; this.g = this.lienzo.getContext("2d"); this.puesta = null; }
  // devuelve true si hubo que redibujar
  pintar(t) {
    const q = this.cielo.en(t), c = q && (q.mezcla > 0.5 ? q.b : q.a);
    if (!c || c.clave === this.puesta) return false;
    const n = 617, { w, h, d } = c.imagen, im = this.g.createImageData(n, n), o = im.data;
    for (let y = 0, i = 0; y < n; y++) {
      const f = Math.min(h - 2, Math.floor((y * h) / n)) * w, by = Math.min(y, n - 1 - y) / (n * 0.07);
      for (let x = 0; x < n; x++, i += 4) {
        const p = f + Math.min(w - 2, Math.floor((x * w) / n)), k = ((d[p] + d[p + 1] + d[p + w] + d[p + w + 1]) >> 2) * 4;
        o[i] = TABLA[k]; o[i + 1] = TABLA[k + 1]; o[i + 2] = TABLA[k + 2];
        o[i + 3] = TABLA[k + 3] * Math.min(1, by, Math.min(x, n - 1 - x) / (n * 0.07));
      }
    }
    this.g.putImageData(im, 0, 0); this.puesta = c.clave;
    return true;
  }
}
