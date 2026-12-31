# Alerta Tormentas El Oro

Web app instalable (iPhone y Android) que avisa cuando una tormenta se acerca a una ciudad de El Oro, Ponce Enríquez o Cuenca (Ecuador).
**https://tormentasproyeccion.pages.dev** · versión beta

## Cómo funciona
1. `vigia/` (Python, GitHub Actions) lee cada 10 minutos la banda infrarroja 13 y los rayos (GLM) del satélite GOES-19.
2. Detecta las tormentas (topes de nube de −52 °C o menos), mide su movimiento y estima llegada, duración y probabilidad de lluvia para 11 ciudades.
3. `app/` (Cloudflare Workers) guarda el resultado, muestra el mapa, el pronóstico por horas y envía las notificaciones Web Push.
4. El teléfono interpola las imágenes con el movimiento medido, proyecta la tormenta y crea el informe en video para compartir.

## Fuentes que se comparan
- **Satélite GOES-19**: nubes (infrarrojo) y rayos (GLM), cada 10 minutos.
- **INAMHI**: advertencias oficiales vigentes por ciudad, desde su canal registrado en la OMM; también se envían como aviso.
- **Aeropuertos de Santa Rosa (SERO) y Cuenca (SECU)**: lluvia y temperatura observadas en tierra.
- **Estaciones del INAMHI en Huaquillas y Portovelo**: lluvia medida cada 5 minutos. La de Portovelo también sirve de referencia para Zaruma y Piñas, indicando la distancia. Machala, Pasaje, El Guabo y Arenillas no tienen una estación pública que informe al momento.
- **Reportes de la gente**: respuestas a "¿Está lloviendo?" desde la app o la notificación. Se pregunta como mucho una vez al día, con una tormenta sobre la ciudad y si no hay una estación que ya lo diga. Con el botón **Reportar lluvia** se puede informar en cualquier momento, una vez cada 15 minutos por persona.
- **10 modelos de pronóstico**: ECMWF, ECMWF AIFS, GFS, AIGFS, ICON, GEM, ARPEGE, UKMO, JMA y CMA, a través de Open-Meteo.

## Corrección automática
Cada respuesta y cada observación de aeropuerto se guarda junto con lo que veía el satélite en ese momento (`vigia/ajuste.py`):
- **Al instante:** las respuestas de los últimos 40 minutos cambian la estimación de la ciudad y se diluyen después. Si varias personas dicen que no llueve y no hay rayos a 15 km, no se avisa como tormenta.
- **A largo plazo:** con al menos 25 casos en 14 días se corrige la probabilidad de cada ciudad, solo si acierta más en días que no usó para aprender.
- Quien suele contradecir a los demás pesa menos. Hay un límite de ciudades por persona y de personas por red. No se guarda la dirección IP, solo una huella diaria que se borra a los dos días.

## La app se revisa sola
- **Marcador** (`vigia/marcador.py`): antes de cada día (7:00 a 20:00) y de cada noche (20:00 a 7:00) se anota qué probabilidad daban esta app, Open-Meteo y yr.no. Después se compara con lo observado en los aeropuertos y las estaciones. Solo cuentan las partes observadas ocho horas o más, haya llovido o no; contar las demás solo cuando llovió favorecería a quien siempre anuncia lluvia. Se muestra en la app con 14 días y 40 casos como mínimo. AccuWeather y otras apps comerciales no permiten leer sus datos y no entran.
- **¿Llovió hoy?** Desde las 18:00, en las ciudades sin estación, la app lo pregunta con un toque y sin notificación. Hacen falta dos personas para que cuente.
- **Ajuste semanal** (`vigia/calibrar.py`): con 60 casos en 3 semanas como mínimo, corrige la probabilidad del día y de la noche solo si se equivoca menos al predecir semanas que no usó para aprender. Con datos sin error simulados, no se activó en ninguno de 20 intentos.
- **Repaso diario:** a las 7:00 el servidor cuenta lo que pasó el día anterior (revisiones, lluvias con y sin aviso, avisos sin lluvia, fuentes caídas) y decide si funcionó bien. Una IA lo comenta en el panel del dueño, sin poder escribir cifras.
- **212 pronósticos:** cada día se guardan los de seis modelos que se calculan muchas veces con pequeños cambios (ECMWF, AIFS, GEFS, ICON, GEM y UKMO). Todavía no cambian ningún número: el ajuste semanal dirá si ayudan.

## Aviso por reportes y aciertos
- **Lluvia confirmada por personas:** si al menos cinco personas reportan lluvia fuerte en 40 minutos, desde tres redes distintas como mínimo y siendo mayoría, se avisa a quienes siguen esa ciudad aunque el satélite no detecte tormenta. Una vez cada 3 horas, nunca en horas de silencio ni a quien ya reportó, y no se acepta con cielo despejado.
- **Reporte del dueño:** si el dueño reporta lluvia fuerte y el satélite ve una tormenta encima de esa ciudad, basta con ese reporte para avisar como si fuera una tormenta fuerte. Si esa tormenta ya se avisó como fuerte, no se repite.
- **Lluvia en los alrededores:** cuando el aeropuerto la informa, no sube ni baja la probabilidad. En un año de datos, después llovió casi lo mismo que ya calculaba el satélite (19,5 % contra 17,6 %); con tiempo seco, solo 3 %.
- **Aciertos:** cada observación (aeropuertos y personas) guarda si la app avisaba en ese momento. La app muestra cuántas veces avisaba cuando llovió y cuántas llovió cuando avisaba, contando una hora por ciudad. Los reportes voluntarios llegan sobre todo cuando llueve, así que no es una muestra perfecta.

## Revisión con IA
Cuando los reportes no coinciden con el satélite, `vigia/revisor.py` junta la evidencia y un modelo de lenguaje abierto (gpt-oss-120b en Cloudflare Workers AI, dentro de la cuota gratuita) razona qué ocurre y decide: quitar la tormenta de esa ciudad, confirmar la lluvia o no cambiar nada.
- **Qué consulta:** reportes con su antigüedad y fiabilidad, satélite, rayos, aeropuertos de Santa Rosa, Cuenca, Tumbes y Guayaquil, Yr (Noruega), World Weather Online, Open-Meteo, INAMHI, reportes de ciudades vecinas y qué pasó antes con nubes parecidas.
- **Límites:** nunca quita un aviso con rayos a menos de 15 km ni con el reporte de una sola persona sin un aeropuerto que lo respalde; no afirma que llueve si la mayoría dice que no. Si la IA no responde, se usa la regla fija.
- **Prueba:** 14 situaciones escritas a mano con respuesta esperada; acertó 13 en la última pasada. No es una medición con tormentas reales.
- La decisión y su explicación se ven en la app. No lee los comentarios de las calificaciones.

## Inundaciones en Machala

- **Riesgo de inundación** (hoy y los dos días siguientes): lluvia acumulada en 12 horas, promedio de 8 modelos de Open-Meteo, más una décima parte de lo llovido en los 3 días anteriores. Bajo, Medio (10), Alto (16) y Muy alto (35). El aviso sale una vez por episodio, desde el nivel Alto y con un máximo de 12 horas de anticipación.
- **Cómo se ajustó:** con nueve inundaciones de 2026 publicadas en la prensa. El nivel Medio cubre las nueve (71 de 359 días marcados) y el Alto cubre cinco (34 días). Son pocos casos y los mismos que sirvieron para el ajuste, así que el acierto real puede ser menor.
- **Marea:** tabla oficial del INOCAR para Puerto Bolívar. Se informa cuando coincide con la lluvia, pero no sube el nivel, porque en esos nueve casos no mejoró el resultado.
- **Calles inundadas:** el vigía busca noticias de las últimas 24 horas en medios conocidos (Bing Noticias y titulares de Google Noticias) y una IA extrae las calles y barrios. Solo se aceptan lugares de la lista que aparecen escritos en la noticia. Se muestran aparte de los reportes de la gente.
- **Zonas que más se inundan** (`app/public/inundables.json`): 45 calles y barrios nombrados en noticias de 2024 y 2026, con sus fechas. Cuatro no tienen ubicación en OpenStreetMap y aparecen solo en la lista.
- **Reportes de la gente:** cada persona envía el suyo desde el celular, con el tramo de calle, la altura del agua y una foto tomada en el momento. Solo se puede si está cerca (300 m, o 600 m del centro de un barrio), con la ubicación activada. Se muestran durante 3 horas.
  - Un modelo de visión (Gemma 4 en Cloudflare Workers AI) revisa la foto antes de publicarla. Rechaza calles secas, mojadas o con charcos, ríos, mar, capturas de pantalla e imágenes con texto añadido. Si no responde, no se publica nada.
  - Se muestra con una sola persona si hubo señales de lluvia en Machala en las últimas 8 horas. Si no, hacen falta dos personas desde redes distintas.
  - Un reporte cada 15 minutos por persona y máximo 8 al día. Con tres fotos rechazadas no se puede reportar durante 24 horas.
  - **Prueba:** 57 fotos, 15 de calles inundadas y 42 que no debían pasar (entre ellas una captura, un rótulo de noticiero, la foto de un monitor y un texto con órdenes para la IA). Aceptó las 15 y ninguna de las otras. Las instrucciones se ajustaron con parte de esas mismas fotos, así que en la calle puede fallar más.
- **Todas las calles** (`app/public/calles.json`): unos 2 500 tramos y 146 barrios de OpenStreetMap, armados con `python herramientas/calles.py`. Las calles largas se parten en tramos ("Las Palmeras, entre Pichincha y 25 de Junio") y las que no tienen nombre se ubican por la calle o el barrio más cercano. Si se vuelve a armar la lista hay que subir `TRAMOS_V` en `app.js`.
- **Aviso de calle inundada:** sale cuando dos personas, desde dos redes distintas, reportan el mismo tramo con foto aceptada. Como mucho un aviso cada 20 minutos, con todas las calles nuevas juntas, y cada tramo una vez cada 6 horas. Respeta las horas de silencio y se puede apagar.
- **Mis lugares:** hasta cinco puntos guardados solo en el dispositivo. El servidor manda el mismo aviso a todos y el teléfono comprueba si alguna calle queda a 400 m o menos de un lugar guardado.
- **Ya bajó el agua:** quita la calle cuando lo confirman tres personas que están cerca, desde dos redes distintas como mínimo.
- **Historial:** días y calles con inundación publicada por la prensa o confirmada por la gente, con la lluvia estimada (promedio de 8 modelos en 12 horas). Se puede descargar para Excel. No guarda datos de las personas.
- **Redes sociales:** el vigía busca en Google las publicaciones públicas de X, Facebook e Instagram de las últimas 12 horas que hablan de inundaciones en Machala y nombran un barrio o calle. Una IA separa las inundaciones de los pronósticos, campañas y noticias de otras ciudades. No entra a las redes, no guarda quién publicó y se muestran como "sin confirmar", con el enlace. No envían avisos. Cada 30 minutos si llueve o hay inundación, cada 3 horas si no; tope propio de 2 000 neuronas de IA al día. Solo se ven las publicaciones que Google ya registró, así que pueden faltar o llegar tarde.
- **Informe en PDF** (`app/public/informe.js`): desde el historial, uno por fecha. Se arma en el propio dispositivo, sin bibliotecas, con texto que se puede copiar: resumen, tabla de datos, sectores con su fuente, mapa numerado y gráficos de lluvia y marea. La lluvia por hora es el promedio de 8 modelos y la marea es la del INOCAR. Las horas son las de publicación, no las de inicio y fin de la inundación. Las fechas anteriores a la app salen de `herramientas/jornadas.py`.
- **Mapa:** muestra en rojo lo reportado (prensa y redes, 12 horas; gente, 3 horas). Las calles que suelen inundarse se ven con un botón. La pestaña Inundaciones solo aparece con Machala elegida.
- **Límite:** no existe una fuente pública que informe calle por calle en tiempo real. Sin noticia, publicación ni reporte, la app no sabe qué calle está inundada.

## Resumen del día y preguntas

- **Hoy en Machala** (`vigia/resumen.py`): junta en un texto corto la lluvia que falta por caer, el riesgo de inundación, la marea alta si coincide con la lluvia, clases, cortes de luz, calles con agua y la advertencia del INAMHI. Lo que no tiene novedad se omite. Es también el texto de la notificación de la mañana. Lo arma el código: se probó a redactarlo con IA y no mejoraba.
- **Preguntar a la app** (`/api/preguntar`): una IA responde solo con los datos de la ciudad elegida, y se le envían nada más los del tema preguntado. El servidor descarta cualquier respuesta con un número que no esté en esos datos o que dé consejos. Si preguntan si algo es seguro, se muestran los datos sin opinar. Lo que significa cada nivel de tormenta se responde con un texto fijo, porque la IA cambiaba el sentido de las cifras.
- **Límites:** 10 preguntas al día por dispositivo y un tope diario común, aparte de la cuota de los avisos. Las preguntas no se guardan, solo cuántas hizo cada dispositivo ese día.

## Clases y luz en Machala

Aparece en la pestaña Ahora solo con Machala elegida. Código en `vigia/comunicados.py`.

- **Clases:** cada 30 minutos revisa las entradas e imágenes nuevas del sitio web de la UTMACH y las publicaciones públicas de prensa, X, Facebook e Instagram que Google tiene indexadas. Una IA extrae si las clases son virtuales, están suspendidas o vuelven a ser presenciales, con fechas y jornadas.
- **Confirmación:** un aviso queda confirmado cuando lo publica un medio conocido o el sitio de la UTMACH, o cuando coinciden dos publicaciones. Con una sola aparece "Sin confirmar" y no se notifica. Las suspensiones de escuelas por seguridad necesitan siempre dos.
- **Luz:** cada 30 minutos si llueve o hay un corte activo, y cada 2 horas si no. Los cortes en curso se muestran 6 horas y no se notifican. Solo se notifican los cortes programados que publica un medio conocido con sector.
- **Notificaciones:** una por aviso, se apagan por separado y respetan las horas de silencio: llegan cuando terminan.
- **Límite:** los comunicados que la UTMACH sube a Instagram son imágenes y no se leen directamente. Se detectan cuando un medio o una cuenta los copia en texto y Google los indexa, lo que puede tardar o no ocurrir. El comunicado oficial es el que vale.

## Privacidad y consumo
- La ubicación es opcional, se lee una vez al abrir la app o al tocar el botón, y no sale del teléfono. Al reportar una calle, el servidor solo recibe si la persona está cerca o no.
- A las fotos se les quitan los datos ocultos (lugar, equipo, fecha) y se borran a las 24 horas. Si se reconoce una cara de cerca, la foto no se muestra.
- Con la app cerrada no se ejecuta nada en el teléfono: las notificaciones las envía el servidor. Abierta, pide datos solo cuando puede haber una imagen nueva.
- Para contar entradas se usa un identificador al azar por dispositivo, sin nombre ni dirección IP (solo una huella diaria que se borra a los dos días).

## Precisión
**Probabilidad del día y de la noche.** Los modelos no valen lo mismo: pesan más los que más aciertan aquí (ECMWF, AIFS, UKMO y JMA). Los
pesos salen de un año (diciembre de 2025 a diciembre de 2026) de seis aeropuertos comparado con lo que cada modelo anunció el día anterior,
y se revisaron dejando fuera meses enteros: el error (Brier) bajó de 0,100 a 0,095 en la costa y de 0,169 a 0,160 en Cuenca. De día, en la
costa, cuando dice 29, 50 y 69 % llovió el 28, 49 y 68 % de las veces; cuando Open-Meteo decía cerca de 93 %, llovió el 38 %. De noche se
ajustó con 664 noches de Guayaquil y Manta (24, 44, 65 y 81 % anunciado; 25, 41, 60 y 90 % observado). **La noche no está comprobada en la
sierra** ni hay aeropuerto en Machala: el marcador lo dirá.

**Lluvia ahora y en la próxima hora.** Usa la temperatura de la nube, los rayos y las diferencias con otras dos bandas infrarrojas (8,4 y
12,3 µm), que separan mejor las nubes que llueven de las que solo tapan. Se ajustó con 4 326 observaciones de seis aeropuertos en un año.
Al predecir aeropuertos que no usó para aprender, distingue lluvia de no lluvia con un AUC de 0,86 (antes 0,83) y el error (Brier) baja de
0,079 a 0,074. Con 40 % o más en la próxima hora, llovió el 73 % de las veces (antes 69 %) y así anticipó el 80 % de las lluvias (antes 69 %),
en 772 lecturas.

**Proyección a 60 minutos.** Una regresión estima cómo crece o se disipa cada nube, además de desplazarla. En 12 casos de noviembre y
diciembre de 2026, con validación cruzada, el error dentro de las tormentas a 60 minutos bajó de 14,6 a 9,7 °C frente a solo desplazar
la imagen, y la coincidencia del área de tormenta subió de 0,50 a 0,62.

**Avisos de llegada.** Medida con 10 ventanas de 4 horas de 2026 y comparada con lo que el satélite mostró después (no con pluviómetros):
cuando avisa una llegada en menos de 60 min acierta cerca del 70 % en toda la zona, con 5 a 10 min de error típico.
Anticipa alrededor de la mitad de las llegadas; las demás se forman casi encima.

**Niveles.** Salen de la temperatura del tope de la nube: débil (−52 °C), moderada (−58), fuerte (−65) y extrema (−73). Los rayos a menos de
15 km lo suben. En 5 940 observaciones de ocho aeropuertos, llovió con cada nivel encima:

| Nivel | Llovió | Con lluvia fuerte o truenos |
|---|---|---|
| Sin tormenta | 6 % | 1 % |
| 1. Débil | 34 % | 3 % |
| 2. Moderada | 36 % | 18 % |
| 3. Fuerte | 59 % | 39 % |
| 4. Extrema | 89 % | 57 % |

Solo se dice "Tormenta en" una ciudad si tiene encima la zona activa. Si nada indica que moje, se dice "Nube de tormenta sobre" la ciudad, y
si va a llover sin tormenta, "Lluvia probable".

**Cuándo avisa.** Un aviso por tormenta, cuando está por llegar o empieza, y solo si la lluvia es probable: 40 % en la próxima hora (35 % si es
fuerte o extrema) o rayos a menos de 15 km. Sin tormenta a la vista, desde 60 % o si una estación mide lluvia fuerte. Se repite solo si se
vuelve más fuerte o si la lluvia para media hora y vuelve. Una tormenta débil o moderada a más de 30 minutos espera a verse en dos imágenes
seguidas. El final, el rayo cercano y la pregunta son opcionales. Con horas de silencio solo pasan las tormentas fuertes y las advertencias
del INAMHI.

Al repetir 185 lecturas del 28 al 30 de diciembre de 2026 en las 11 ciudades, con las preferencias reales de los suscriptores, los avisos
bajaron de 227 a 54. De los 15 reportes de lluvia de la gente, 13 tenían aviso con las dos reglas; los otros dos fueron lluvia débil de nubes
bajas, que el satélite infrarrojo no distingue. La lluvia más fuerte de Machala (28 de diciembre, 21:14) se habría avisado a las 21:04, y a las
21:14 a quien pidió solo las fuertes (antes, 21:34). Son tres días: hay que volver a medirlo con más lluvias.

**Probado y no usado.** La banda de vapor de agua (7,3 µm) quitaba avisos sin lluvia, pero habría atrasado media hora el de esa lluvia de
Machala. El pronóstico por horas del INAMHI solo cubre las ocho siguientes y no sirve para el día completo.

**No reemplaza las alertas oficiales del INAMHI ni del ECU 911.**

## Cambiar la app
La guía completa está en [AGENTS.md](AGENTS.md). En corto:
- **Pruebas:** `python pruebas/probar.py` revisa en unos segundos los avisos, los textos, el servidor y las pantallas en cuatro tamaños. Incluye
  la repetición de 185 lecturas reales y 7 680 combinaciones de título y porcentaje. No usa claves ni toca la app publicada.
- **Publicación:** al subir un cambio a `main`, GitHub repite las pruebas, publica en Cloudflare y compara lo publicado con el código. Si algo
  falla, no se publica o se vuelve a la versión anterior, y el dueño recibe una notificación.
- **Respaldos:** la revisión del cielo corre la última versión que pasó las pruebas (rama `estable`) y, si falla, la que funcionaba antes
  (rama `anterior`). Cada tarea de IA tiene un segundo modelo de otra empresa. Las versiones de las librerías van fijas.

## Instalar tu propia copia
- Servidor: en `app/`, crear `.dev.vars` con `VAPID_PRIVADA` (clave P-256 en formato JWK) y `CLAVE_VIGIA`, y ejecutar
  `wrangler deploy --secrets-file .dev.vars`. Antes, crear la base con `wrangler d1 create alerta-reportes`, poner su id en `wrangler.jsonc` y ejecutar `wrangler d1 execute alerta-reportes --remote --file reportes.sql`. Cambiar `ORIGEN` en `wrangler.jsonc`. El panel privado se activa guardando en KV la clave `dueno` con el id de tu suscripción (`sub:...`).
- Enlace corto (opcional): copiar `app/public/*`, `_worker.js` y `_routes.json` a `app/enlace/dist` y ejecutar `wrangler pages deploy` allí.
- Vigilante: guardar `CLAVE_VIGIA` como secreto del repositorio, cambiar `APP_URL` en `.github/workflows/vigia.yml` y crear las ramas `estable` y `anterior` desde `main`.
- Publicación automática: cambiar las direcciones en `herramientas/publicar.mjs` y guardar los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` en GitHub.
- Arranque cada 10 minutos: crear en GitHub un permiso (*fine-grained token*) solo para este repositorio, con *Actions: Read and write* y sin vencimiento, y guardarlo con `wrangler secret put GITHUB_TOKEN`.

**Cuidado automático.** GitHub apaga las tareas programadas de un proyecto público a los 60 días sin cambios; el servidor lo confirma encendido una vez al día y, si lo encuentra apagado, lo enciende y repite el arranque. Los equipos del dueño reciben una notificación, entre las 6:00 y las 22:00, si pasan más de 40 minutos sin revisión, si el permiso de GitHub deja de servir o si está por vencer (30, 14, 7, 3 y 1 días antes), y después del repaso diario si hubo un problema grave o el mismo tres días seguidos. Al tocarla se abre el panel, que copia una instrucción con los datos de la semana para que una IA busque la causa. Para detener la app a propósito, quitar `GITHUB_TOKEN` del servidor y luego apagar la tarea en GitHub.

## Datos y créditos
GOES-19 (NOAA, dominio público) · INAMHI · observaciones METAR (NOAA AWC) · [MET Norway / Yr](https://api.met.no/) (CC BY 4.0) · [wttr.in](https://wttr.in) (World Weather Online) · [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) · Blue Marble (NASA) · Natural Earth · cantones: INEC y OCHA ROLAC 2019, vía [geoBoundaries](https://www.geoboundaries.org) (CC BY 3.0 IGO), simplificados ·
[Sentinel-2 cloudless 2016](https://s2maps.eu) de EOX IT Services GmbH (contiene datos Copernicus Sentinel modificados, CC BY 4.0) ·
mareas: INOCAR · calles de Machala y rutas de Mi viaje: OpenStreetMap (ODbL), rutas con OSRM · MapLibre GL JS (BSD-3) · mp4-muxer (MIT) · fuente Barlow (OFL).
Hecho por @jandry.dsd3 con Claude. Licencia MIT.
