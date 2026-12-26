"use strict";
/* Dibuja las nubes del satelite con la GPU.
   Entre dos imagenes (cada 10 min) las nubes se desplazan con el campo de movimiento medido,
   asi la animacion es continua y el celular no procesa pixeles por su cuenta. */

// temperatura del tope de la nube (C) -> r, g, b, opacidad
const ESCALA = [[-90, 236, 222, 240, 250], [-83, 168, 128, 190, 248], [-76, 96, 70, 152, 246], [-69, 48, 62, 146, 243], [-62, 38, 94, 176, 238],
  [-56, 84, 150, 206, 232], [-51, 180, 210, 230, 226], [-46, 246, 249, 252, 224], [-30, 244, 247, 250, 190], [-12, 230, 236, 243, 108], [4, 222, 230, 240, 34], [14, 220, 230, 240, 0]];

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
    return Promise.all(l.map((c) => {
      if (c.imagen) return c;
      if (!this.pedidos.has(c.clave)) this.pedidos.set(c.clave, fetch(`/api/cuadro/${c.clave}.webp`).then((r) => { if (!r.ok) throw new Error("imagen no disponible"); return r.blob(); })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" })).then((im) => { c.imagen = im; return c; })
        .catch((e) => { this.pedidos.delete(c.clave); throw e; }));
      return this.pedidos.get(c.clave);
    }));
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
uniform sampler2D uA, uB, uF, uL, uN;
uniform float uMezcla, uHa, uHb;
uniform vec2 uKm;
varying vec2 vUv;
varying float vH;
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
uniform float uZ, uAlto;
varying vec2 vUv;
varying float vH;
void main() {
  vUv = mix(uUv.xy, uUv.zw, aPos);
  vH = uAlto;
  gl_Position = uM * vec4(mix(uCaja.xy, uCaja.zw, aPos), uZ, 1.0);
}`;
const PLANO = COMUN + `
void main() {
  // promedio de cuatro puntos: borra los cuadritos de la compresion. Los mismos puntos dan el relieve (luz del noroeste)
  const vec2 p = vec2(0.0016, 0.0);
  float no = temp(vUv - p.xx), se = temp(vUv + p.xx), ne = temp(vUv + vec2(p.x, -p.x)), so = temp(vUv + vec2(-p.x, p.x)), c0 = temp(vUv);
  float borroso = (no + se + ne + so) * 0.25, t = mix(c0, borroso * 0.8 + c0 * 0.2, smoothstep(-35.0, -48.0, borroso));
  float r = (no - se) * 1.35;
  vec4 c = color(t);
  c.rgb *= clamp(1.0 + r * 0.013, 0.80, 1.10);
  c.a *= borde(vUv);
  gl_FragColor = vec4(min(c.rgb, 1.0) * c.a, c.a);
}`;
// Vista 3D, paso 1: temperatura y relieve de la nube en una textura pequeña, una sola vez por cuadro
const MAPA3D = COMUN + `
uniform vec2 uCentro;
uniform float uTiempo;
float bulto(vec2 km) {
  return texture2D(uN, km / 74.0 + vec2(uTiempo * 0.0012, 0.0)).r * 0.62 + texture2D(uN, km / 31.0 - vec2(0.0, uTiempo * 0.0018)).r * 0.38;
}
void main() {
  vec2 km = (vUv - uCentro) * uKm;
  gl_FragColor = vec4((temp(vUv) + 90.0) / 105.0, bulto(km), bulto(km + vec2(1.7, 1.7)), 1.0);
}`;
// paso 2: cada capa lee esa textura una vez
const VERTICE_CAPA = `
attribute vec2 aPos;
uniform mat4 uM;
uniform vec4 uCaja;
uniform float uZ;
uniform vec2 uLado;
varying vec2 vPos, vKm;
void main() {
  vPos = aPos;
  vKm = (aPos - 0.5) * uLado;
  gl_Position = uM * vec4(mix(uCaja.xy, uCaja.zw, aPos), uZ, 1.0);
}`;
const CAPA = `
precision highp float;
uniform sampler2D uT, uL, uN;
uniform vec2 uHaciaCamara;
uniform float uTiempo, uPaso, uAlto;
uniform vec3 uCamara;  // km este, km sur, km de altura
uniform vec3 uRayo;  // km este, km sur, brillo
varying vec2 vPos, vKm;
void main() {
  float d = length(vKm), lejos = 1.0 - smoothstep(58.0, 78.0, d);
  // cada pixel toma la muestra un poco mas arriba o abajo sobre su linea de vision: sin rayas entre capas
  float azar = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5, alto = uAlto;
  vec2 pos = vPos;
  if (uAlto > 4.2) { alto = max(4.21, uAlto + azar * uPaso * 0.86); pos += (uCamara.xy - vKm) / max(uCamara.z - uAlto * 0.55, 1.0) * (alto - uAlto) * 0.55 / 160.0; }
  vec4 m = texture2D(uT, pos);
  float t = m.r * 105.0 - 90.0, n = m.g;
  float profunda = smoothstep(-34.0, -52.0, t);
  // corte frente a la camara, para que la ciudad siempre se vea
  float al = dot(vKm, uHaciaCamara), la = length(vKm - al * uHaciaCamara);
  float corte = 1.0 - 0.93 * smoothstep(-4.0, 3.0, al) * (1.0 - smoothstep(8.0 + al * 0.28, 15.0 + al * 0.38, la));
  vec3 rgb; float a;
  if (uAlto < 0.05) {                         // sombra en el suelo
    rgb = vec3(0.02, 0.03, 0.06); a = 0.46 * smoothstep(-46.0, -60.0, t) * (1.0 - 0.8 * exp(-d * d / 42.0)); corte = 1.0;
  } else if (uAlto < 4.2) {                   // cortina de lluvia
    float hilo = texture2D(uN, vKm / 9.0 + vec2(uAlto * 0.012 + uTiempo * 0.03, 0.0)).r;
    rgb = vec3(0.56, 0.68, 0.82); a = 0.30 * uPaso * smoothstep(-53.0, -64.0, t) * smoothstep(0.42, 0.80, hilo) * (1.0 - 0.75 * exp(-d * d / 60.0)); corte = max(corte, 0.22);
  } else {
    float comun = (1.0 - profunda) * smoothstep(8.0, -4.0, t);  // nube normal: baja y suelta
    float tope = clamp((20.0 - t) / 6.2, 0.0, 16.5) + 2.6 * comun;
    float cuerpo = smoothstep(0.0, 2.2, tope - alto + (n - mix(0.52, 0.66, profunda)) * 10.0) * smoothstep(3.6, 5.4, alto + (n - 0.5) * 2.4);
    // la tormenta tiene la base oscura; la nube comun es clara y mas transparente
    float luz = clamp(mix(mix(0.74, 0.20, profunda), 0.98, smoothstep(3.8, max(tope - 1.0, 7.5), alto + (n - 0.5) * 4.0)) + (n - m.b) * 1.9, 0.14, 1.10);
    rgb = mix(vec3(0.93, 0.95, 0.98), texture2D(uL, vec2(clamp(m.r, 0.002, 0.998), 0.5)).rgb, 0.34 * smoothstep(-50.0, -62.0, t)) * luz;
    a = 0.62 * uPaso * cuerpo * max(profunda, 0.75 * smoothstep(8.0, -10.0, t));
    vec2 q = vKm - uRayo.xy;
    rgb += vec3(0.85, 0.88, 1.0) * uRayo.z * exp(-dot(q, q) / 55.0) * (1.2 - alto / 20.0);
  }
  a = min(a, 1.0) * lejos * corte;
  gl_FragColor = vec4(min(rgb, 1.0) * a, a);
}`;

/* ---------- pintor: sirve para el mapa y para el video ---------- */
class Pintor {
  constructor(gl, cielo) {
    this.gl = gl; this.cielo = cielo; this.texturas = new Map();
    this.planas = null; this.volumen = null;
    this.vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.color = this.textura(256, 1, tablaColor());
    this.ruido = null;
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

  textura(w, h, datos, repetir) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (datos instanceof ImageBitmap) {
      const dos = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
      gl.texImage2D(gl.TEXTURE_2D, 0, dos ? gl.R8 : gl.LUMINANCE, dos ? gl.RED : gl.LUMINANCE, gl.UNSIGNED_BYTE, datos);
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, datos);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, repetir ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  }

  de(c) {
    let t = this.texturas.get(c.clave);
    if (!t) {
      // las que ya no estan en la lista se liberan
      const vivas = new Set(this.cielo.cuadros.map((x) => x.clave));
      for (const [k, v] of this.texturas) if (!vivas.has(k)) { this.gl.deleteTexture(v.im); this.gl.deleteTexture(v.fl); this.texturas.delete(k); }
      t = { im: this.textura(0, 0, c.imagen), fl: this.textura(c.flujo.n, c.flujo.n, c.flujo.d) };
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
    [a.im, b.im, b.fl, this.color, this.ruido || this.color].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); });
    ["uA", "uB", "uF", "uL", "uN"].forEach((x, i) => u[x] && gl.uniform1i(u[x], i));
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
    gl.uniform4fv(u.uCaja, caja); gl.uniform4f(u.uUv, 0, 0, 1, 1); gl.uniform1f(u.uZ, 0); gl.uniform1f(u.uAlto, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // o.ancho, o.alto: tamaño del lienzo propio de la vista 3D
  tresD(m, caja, t, o) {
    const gl = this.gl, LADO = 176;
    if (!this.volumen) {
      this.mapa3D = this.programa(VERTICE, MAPA3D); this.volumen = this.programa(VERTICE_CAPA, CAPA);
      this.ruido = this.textura(256, 256, ruidoNube(256), true);
      this.previa = this.textura(LADO, LADO, null);
      this.marco = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.marco);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.previa, 0);
    }
    const km = this.kilometros(), r = [80 / km[0], 80 / km[1]];
    const uv = [o.centro[0] - r[0], o.centro[1] - r[1], o.centro[0] + r[0], o.centro[1] + r[1]];
    if (!this.preparar(this.mapa3D, [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1], t)) return;
    let u = this.mapa3D.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.marco); gl.viewport(0, 0, LADO, LADO); gl.disable(gl.BLEND);
    gl.uniform4f(u.uCaja, 0, 0, 1, 1); gl.uniform4fv(u.uUv, uv); gl.uniform1f(u.uZ, 0);
    gl.uniform2fv(u.uCentro, o.centro); gl.uniform1f(u.uTiempo, o.tiempo);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, o.ancho, o.alto); gl.enable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const v = this.volumen; u = v.u;
    gl.useProgram(v.p);
    [[this.previa, u.uT], [this.color, u.uL], [this.ruido, u.uN]].forEach(([x, q], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(q, i); });
    gl.enableVertexAttribArray(v.pos); gl.vertexAttribPointer(v.pos, 2, gl.FLOAT, false, 0, 0);
    const x = (q) => caja[0] + (caja[2] - caja[0]) * q, y = (q) => caja[1] + (caja[3] - caja[1]) * q;
    gl.uniformMatrix4fv(u.uM, false, m); gl.uniform4f(u.uCaja, x(uv[0]), y(uv[1]), x(uv[2]), y(uv[3])); gl.uniform2f(u.uLado, 160, 160);
    gl.uniform2fv(u.uHaciaCamara, o.haciaCamara); gl.uniform1f(u.uTiempo, o.tiempo); gl.uniform1f(u.uPaso, 20 / o.capas); gl.uniform3fv(u.uCamara, o.camara);
    gl.uniform3f(u.uRayo, (o.rayo[0] - o.centro[0]) * km[0], (o.rayo[1] - o.centro[1]) * km[1], o.rayo[2]);
    const capa = (h) => { gl.uniform1f(u.uAlto, h); gl.uniform1f(u.uZ, h * o.escalaZ); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    capa(0);
    for (let i = 0; i < o.capas; i++) capa(0.3 + (i / (o.capas - 1)) * 17.2);
  }
}

// ruido que se repite sin costuras, para la textura de las nubes en volumen
function ruidoNube(n) {
  let s = 7;
  const azar = () => (s = (s * 16807) % 2147483647) / 2147483647, suma = new Float32Array(n * n);
  let peso = 0;
  for (const [g, w] of [[6, 1], [12, 0.6], [24, 0.36], [48, 0.2]]) {
    const v = Float32Array.from({ length: g * g }, azar);
    peso += w;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = (x / n) * g, fy = (y / n) * g, i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b), i1 = (i + 1) % g, j1 = (j + 1) % g;
      suma[y * n + x] += w * ((v[j * g + i] * (1 - sa) + v[j * g + i1] * sa) * (1 - sb) + (v[j1 * g + i] * (1 - sa) + v[j1 * g + i1] * sa) * sb);
    }
  }
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { d[i * 4] = Math.max(0, Math.min(255, (suma[i] / peso - 0.5) * 400 + 128)); d[i * 4 + 3] = 255; }
  return d;
}
