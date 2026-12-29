"use strict";
/* Panel del dueño: se carga solo en su celular y pide los datos con la llave guardada ahi. */
async function abrirPanel() {
  const r = await fetch("/api/panel", { headers: { Authorization: "Bearer " + leer("panel"), "X-Dispositivo": dispositivo() } });
  if (r.status === 401) { guardar("panel", ""); verPanel(); throw new Error("este dispositivo ya no tiene acceso"); }
  if (!r.ok) throw new Error("sin conexión");
  const d = await r.json(), num = (v) => Math.round(v || 0).toLocaleString("es-EC");
  const dato = (a, v, s = "") => `<div><dt>${a}</dt><dd>${v}</dd>${s ? `<small>${s}</small>` : ""}</div>`;
  const cuando = (t) => new Date(t * 1000).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
  const nombre = (k) => LUGARES[k]?.[0] || k, c = (k, q = "n") => d.conteo[k]?.[q] || 0;
  // barras horizontales: nombre, barra y cantidad
  const filas = (l) => { const mx = Math.max(1, ...l.map((x) => x[1])); return l.length ? `<div class="filas">${l.map(([a, v]) => `<div><span>${a}</span><i><b style="width:${(v / mx) * 100}%"></b></i><span>${num(v)}</span></div>`).join("")}</div>` : "<p>Todavía sin datos.</p>"; };
  const orden = (o) => Object.entries(o).map(([k, v]) => [nombre(k), v]).sort((a, b) => b[1] - a[1]);

  const p = d.personas, por = Object.fromEntries(d.dias.map((x) => [x.dia, x])), dias = Array.from({ length: 14 }, (_, i) => { const n = d.hoy - 13 + i; return { f: new Date(n * 86400000), n: por[n]?.n || 0, v: por[n]?.v || 0 }; });
  const corta = (f) => f.toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "UTC" }), mx = Math.max(1, ...dias.map((x) => x.n));
  const horas = Object.entries(d.horas).sort((a, b) => b[1] - a[1])[0];
  const enviados = Object.entries({ tormenta: "Tormenta", fin: "Fin de tormenta", rayo: "Rayo cercano", pregunta: "Pregunta de lluvia", inamhi: "INAMHI", inunda: "Riesgo de inundación", gente: "Lluvia confirmada", calle: "Calle inundada", resumen: "Resumen de la mañana" }).map(([k, n]) => [n, c("aviso:" + k)]).filter((x) => x[1]);
  const total = enviados.reduce((s, x) => s + x[1], 0), s = d.sistema, min = s && Math.round((Date.now() - Date.parse(s.hora)) / MIN);
  const QUE = { no_llueve: "Quitó la tormenta", llueve: "Confirmó la lluvia", mantener: "No cambió nada" };

  hoja(`<h2 id="hojaTitulo">Panel</h2><p>El servidor entrega estos datos solo a tus equipos. Quien abra el mismo enlace no ve este botón ni puede pedirlos.</p>
    <h3>Personas</h3><p>Celulares que ya eligieron su ciudad, sin contar los tuyos.</p>
    <dl class="datos">${dato("Hoy", num(p.hoy), p.nuevasHoy ? `${num(p.nuevasHoy)} por primera vez` : "")}${dato("Últimos 7 días", num(p.semana), p.nuevasSemana ? `${num(p.nuevasSemana)} por primera vez` : "")}${dato("Últimos 30 días", num(p.mes))}${dato("Desde el inicio", num(p.total))}${dato("Entradas hoy", num(dias[13].v))}${dato("Hora con más uso", horas ? `${horas[0]}:00` : "Sin dato")}</dl>${p.soloMiraron ? `<p class="leyenda">Otros ${num(p.soloMiraron)} abrieron el enlace sin instalarla o sin elegir ciudad.</p>` : ""}
    <p class="leyenda" id="pDia">Personas por día, 14 días</p>
    <div class="barras dias">${dias.map((x, i) => `<button data-i="${i}" aria-label="${corta(x.f)}: ${x.n} personas, ${x.v} entradas"><i style="height:${x.n ? Math.max(4, (x.n / mx) * 100) : 0}%"></i></button>`).join("")}</div><div class="eje"><span>${corta(dias[0].f)}</span><span>Máximo ${num(mx === 1 && !dias.some((x) => x.n) ? 0 : mx)}</span><span>Hoy</span></div>
    <h3>Calificación</h3>
    ${d.nota.n ? `<dl class="datos">${dato("Promedio", `${d.nota.p.toLocaleString("es-EC", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} de 5`)}${dato("Calificaciones", num(d.nota.n))}</dl>${filas([5, 4, 3, 2, 1].map((n) => [`${n} ${n === 1 ? "estrella" : "estrellas"}`, d.nota.por[n] || 0]))}` : "<p>Nadie ha calificado todavía. Se pide a partir de la sexta entrada.</p>"}
    <h3>Comentarios</h3>
    ${d.nota.comentarios.length ? `<ul class="coment">${d.nota.comentarios.map((x) => `<li><small>${x.estrellas} de 5 · ${cuando(x.t)} · ${esc(x.equipo || "")}</small>${esc(x.texto)}</li>`).join("")}</ul>` : "<p>Sin comentarios.</p>"}
    <h3>Notificaciones</h3>
    <dl class="datos">${dato("Celulares activos", num(d.avisos.activos), "Con avisos, incluido el tuyo")}${dato("Enviadas, 7 días", num(total), c("aviso:error") ? `${num(c("aviso:error"))} fallaron` : "Sin fallos")}${dato("Abiertas, 7 días", num(c("aviso:abierto")))}</dl>${enviados.length ? filas(enviados) : ""}
    <h3>Ciudad principal de cada celular activo</h3>${filas(orden(d.avisos.viven))}
    <h3>Ciudades que siguen</h3><p>Cada celular puede seguir hasta 4.</p>${filas(orden(d.avisos.siguen))}
    <h3>Dispositivos, 30 días</h3>${filas(d.equipos.map((x) => [`${x.equipo}`, x.n]).sort((a, b) => b[1] - a[1]))}<p>Con la app instalada: ${num(d.equipos.reduce((q, x) => q + x.inst, 0))} de ${num(d.equipos.reduce((q, x) => q + x.n, 0))}.</p>
    <h3>Reportes de lluvia, 7 días</h3>
    <dl class="datos">${dato("Respuestas", num(d.reportes.n))}${dato("Personas", num(d.reportes.g))}${dato("Dijeron que sí", num(d.reportes.si))}</dl>
    <h3>Calles inundadas, 24 horas</h3>
    ${d.calles.length ? `<ul class="coment" id="pCalles">${d.calles.map((x) => `<li><small>${cuando(x.t)} · ${x.estado === 5 ? "Ya bajó el agua" : x.estado ? (x.seguro ? "Publicada" : "Se muestra con dos personas") : "Rechazada por la IA"}</small><b>${esc(x.lugar)}</b>, ${ALTURAS[x.h].toLowerCase()}. ${esc(x.nota || "")}${x.con ? `<img class="foto" src="/api/foto/${x.id}.jpg" alt="Foto enviada" loading="lazy">` : ""}<div class="dos"><button data-id="${x.id}">Borrar</button><button data-id="${x.id}" data-b="1">Borrar y bloquear</button></div></li>`).join("")}</ul>` : "<p>Sin reportes.</p>"}
    <h3>Revisiones de la IA</h3>
    <dl class="datos">${dato("Hoy", num(c("ia:revisiones", "hoy")))}${dato("Últimos 7 días", num(c("ia:revisiones")), c("ia:fallos") ? `${num(c("ia:fallos"))} fallaron` : "")}${dato("Cuota gratis de hoy", `${Math.min(100, Math.round(c("ia:neuronas", "hoy") / 100))} %`)}</dl>
    ${d.decisiones.length ? `<ul class="coment">${d.decisiones.map((x) => `<li><small>${esc(nombre(x.lugar))} · ${cuando(x.t)} · ${x.si} de ${x.n} dijeron que llueve</small><b>${QUE[x.decision] || ""} (seguridad ${x.confianza} %)</b> ${esc(x.texto)}<details><summary>Cómo lo pensó</summary>${esc(x.analisis || "")}</details></li>`).join("")}</ul>` : "<p>Aún no ha hecho falta ninguna.</p>"}
    <h3>Sistema</h3>
    ${s ? `<dl class="datos">${dato("Última revisión", `hace ${min} min`)}${dato("Imagen del satélite", hhmm(s.imagen))}${dato("Rayos", s.rayos ? "Bien" : "Sin dato")}${dato("INAMHI", s.inamhi ? "Bien" : "Sin conexión")}${dato("Aeropuertos", `${s.aeropuertos} de 2`)}${dato("Casos aprendidos", num(s.ajuste?.n))}</dl>` : "<p>Sin datos del servidor.</p>"}
    <button class="principal" id="hOk">Cerrar</button>`);
  $("hOk").onclick = cerrar;
  if ($("pCalles")) $("pCalles").onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.b && b.textContent !== "Toca otra vez para bloquear") { b.textContent = "Toca otra vez para bloquear"; return; }
    b.disabled = true;
    const r = await fetch("/api/moderar", { method: "POST", headers: { Authorization: "Bearer " + leer("panel"), "Content-Type": "application/json" }, body: JSON.stringify({ id: b.dataset.id, bloquear: !!b.dataset.b }) }).catch(() => null);
    if (r?.ok) { b.closest("li").innerHTML = `<small>${b.dataset.b ? "Borrado. Ese dispositivo ya no puede reportar durante 30 días." : "Borrado."}</small>`; leerCalles(); } else { b.disabled = false; b.textContent = "No se pudo. Reintentar"; }
  };
  document.querySelector(".barras.dias").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const x = dias[b.dataset.i];
    document.querySelectorAll(".barras.dias button").forEach((q) => q.classList.toggle("si", q === b));
    $("pDia").textContent = `${corta(x.f)}: ${num(x.n)} ${x.n === 1 ? "persona" : "personas"}, ${num(x.v)} ${x.v === 1 ? "entrada" : "entradas"}`;
  };
}
