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
  // repaso diario, marcador y ajuste automatico
  const ES = { bien: "Funcionó bien", vigilar: "Conviene vigilar", mal: "Hubo problemas" }, ma = d.marcador, ca = d.calibrado || {};
  const repaso = (x) => `<li><small>${new Date(x.dia + "T12:00").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" })} · ${ES[x.estado]}</small>${esc(x.texto)}${x.comentario ? `<p>Comentario de la IA: ${esc(x.comentario)}</p>` : x.motivos?.length ? `<p>Motivo: ${esc(x.motivos.join("; "))}.</p>` : ""}</li>`;
  const ajuste = (x) => (!x ? "Sin dato" : x.activo ? "Corrigiendo" : x.n < 60 || x.semanas < 3 ? "Faltan datos" : "No hace falta"), detalle = (x) => (!x ? "" : `${num(x.n)} casos en ${x.semanas} ${x.semanas === 1 ? "semana" : "semanas"}`);
  // lo que se pega en Gemini: los hechos de la semana y que hacer con ellos. Las reglas del proyecto estan en AGENTS.md
  const g = s?.guardia || {}, ahora = s ? `última revisión hace ${min} min, imagen del satélite de las ${hhmm(s.imagen)}, rayos ${s.rayos ? "bien" : "sin dato"}, INAMHI ${s.inamhi ? "bien" : "sin conexión"}, ${s.aeropuertos} de 6 aeropuertos y estaciones.${g.permiso ? " El permiso de GitHub ya no sirve (mira «Permisos» en AGENTS.md)." : g.plazo ? ` El permiso de GitHub vence en ${g.plazo} ${g.plazo === 1 ? "día" : "días o menos"} (mira «Permisos» en AGENTS.md).` : ""}` : "el servidor no devolvió datos.";
  const pedido = () => `Revisa la app de avisos de tormenta. Lee primero AGENTS.md y sigue sus reglas.\n\nEstado ahora (${cuando(Date.now() / 1000)}): ${ahora}\n\nRepasos de los últimos días:\n${d.repasos.slice(0, 7).map((x) => `- ${x.dia}, ${ES[x.estado].toLowerCase()}. ${x.texto}${x.motivos?.length ? ` Motivo: ${x.motivos.join("; ")}.` : ""}`).join("\n") || "- Todavía no hay ninguno."}\n\n1. Si hay un problema, busca la causa en el código y en los registros. Si no hay ninguno, dímelo y no cambies nada.\n2. Si la causa es una fuente externa que no responde, no cambies nada: dime cuál es y desde cuándo.\n3. Si es del código, haz el cambio más pequeño que lo arregle y agrega una prueba.\n4. Ejecuta python pruebas/probar.py. Si todo sale bien, súbelo a main: GitHub lo prueba otra vez y lo publica.\n5. Al final explícame en español, en pocas líneas y sin palabras técnicas, qué pasó y qué cambiaste.`;
  const QUE = { no_llueve: "Quitó la tormenta", llueve: "Confirmó la lluvia", mantener: "No cambió nada" };

  hoja(`<h2 id="hojaTitulo">Panel</h2><p>El servidor entrega estos datos solo a tus equipos. Quien abra el mismo enlace no ve este botón ni puede pedirlos.</p>
    <h3>Repaso diario</h3><p>La app se revisa sola cada mañana a las 7:00. El programa cuenta las cifras y la IA las comenta.</p>
    ${d.repasos.length ? `<ul class="coment">${repaso(d.repasos[0])}</ul>${d.repasos[1] ? `<details><summary>Días anteriores</summary><ul class="coment">${d.repasos.slice(1).map(repaso).join("")}</ul></details>` : ""}` : "<p>Todavía no hay ninguno. El primero sale después del primer día completo.</p>"}
    <button class="segundo" id="pGemini">Copiar revisión para Gemini</button><p>Pégala en Antigravity, en el proyecto de la app. Gemini busca la causa y la corrige; el cambio se publica solo si pasa las pruebas.</p>
    <h3>Marcador</h3><p>Quién anuncia mejor si va a llover, comprobado con los aeropuertos, las estaciones del INAMHI y las respuestas de la gente. Acierta quien anuncia 50 % o más y llueve, o menos y no llueve.</p>
    ${ma.casos ? `<dl class="datos">${dato("Esta app", `${ma.fuentes.app.bien} de ${ma.casos}`)}${dato("Open-Meteo", `${ma.fuentes.openmeteo.bien} de ${ma.casos}`)}${dato("yr.no", `${ma.fuentes.yr.bien} de ${ma.casos}`)}</dl><p class="leyenda">${ma.dias} ${ma.dias === 1 ? "día" : "días"}. Llovió en ${ma.llovio} de ${ma.casos}.${ma.dias < 14 ? " Los demás lo verán en la app cuando haya 14 días." : ""}</p>` : "<p>Aún sin días completos para comparar.</p>"}
    <h3>Ajuste automático</h3><p>Cada semana la app compara lo que anunció con lo que pasó y corrige sus porcentajes, solo si así se equivoca menos.</p>
    <dl class="datos">${dato("Lluvia de día", ajuste(ca.d), detalle(ca.d))}${dato("Lluvia de noche", ajuste(ca.n), detalle(ca.n))}${dato("Próxima hora", s?.ajuste?.activo ? "Corrigiendo" : (s?.ajuste?.n || 0) < 25 || (s?.ajuste?.dias || 0) < 6 ? "Faltan datos" : "No hace falta", `${num(s?.ajuste?.n)} casos en ${s?.ajuste?.dias || 0} días`)}</dl>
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
    <dl class="datos">${dato("Respuestas", num(d.reportes.n))}${dato("Personas", num(d.reportes.g))}${dato("Dijeron que sí", num(d.reportes.si))}${dato("¿Llovió hoy?", num(d.llovieron.n), `${num(d.llovieron.g)} ${d.llovieron.g === 1 ? "persona" : "personas"}`)}</dl>
    <h3>Calles inundadas, 24 horas</h3>
    ${d.calles.length ? `<ul class="coment" id="pCalles">${d.calles.map((x) => `<li><small>${cuando(x.t)} · ${x.estado === 5 ? "Ya bajó el agua" : x.estado ? (x.seguro ? "Publicada" : "Se muestra con dos personas") : "Rechazada por la IA"}</small><b>${esc(x.lugar)}</b>, ${ALTURAS[x.h].toLowerCase()}. ${esc(x.nota || "")}${x.con ? `<img class="foto" src="/api/foto/${x.id}.jpg" alt="Foto enviada" loading="lazy">` : ""}<div class="dos"><button data-id="${x.id}">Borrar</button><button data-id="${x.id}" data-b="1">Borrar y bloquear</button></div></li>`).join("")}</ul>` : "<p>Sin reportes.</p>"}
    <h3>Revisiones de la IA</h3>
    <dl class="datos">${dato("Hoy", num(c("ia:revisiones", "hoy")))}${dato("Últimos 7 días", num(c("ia:revisiones")), c("ia:fallos") ? `${num(c("ia:fallos"))} fallaron` : "")}${dato("Cuota gratis de hoy", `${Math.min(100, Math.round(c("ia:neuronas", "hoy") / 100))} %`)}</dl>
    ${d.decisiones.length ? `<ul class="coment">${d.decisiones.map((x) => `<li><small>${esc(nombre(x.lugar))} · ${cuando(x.t)} · ${x.si} de ${x.n} dijeron que llueve</small><b>${QUE[x.decision] || ""} (seguridad ${x.confianza} %)</b> ${esc(x.texto)}<details><summary>Cómo lo pensó</summary>${esc(x.analisis || "")}</details></li>`).join("")}</ul>` : "<p>Aún no ha hecho falta ninguna.</p>"}
    <h3>Sistema</h3>
    ${s ? `<dl class="datos">${dato("Última revisión", `hace ${min} min`)}${dato("Imagen del satélite", hhmm(s.imagen))}${dato("Rayos", s.rayos ? "Bien" : "Sin dato")}${dato("INAMHI", s.inamhi ? "Bien" : "Sin conexión")}${dato("Aeropuertos y estaciones", `${s.aeropuertos} de 6`)}${dato("Casos aprendidos", num(s.ajuste?.n))}</dl>` : "<p>Sin datos del servidor.</p>"}
    <button class="principal" id="hOk">Cerrar</button>`);
  $("hOk").onclick = cerrar;
  $("pGemini").onclick = async () => { try { await navigator.clipboard.writeText(pedido()); $("pGemini").textContent = "Copiado"; } catch { $("pGemini").textContent = "No se pudo copiar"; } };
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
