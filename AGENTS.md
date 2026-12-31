# Guía para cambiar esta app (personas o IA)

App web instalable que avisa de tormentas en nueve ciudades de El Oro, Ponce Enríquez y Cuenca (Ecuador). La usan estudiantes y no es
comercial. Importa, en este orden: avisar a tiempo cuando va a llover fuerte, dar porcentajes confiables y no molestar con avisos que no se
cumplen. El [README](README.md) explica cómo funciona y con qué datos se midió cada regla: léelo antes de tocar avisos o probabilidades.

Habla con el dueño siempre en español, en pocas líneas y sin palabras técnicas: no programa. Dile qué pasaba, qué cambiaste y si ya está
publicado. Si algo falló o no lo pudiste comprobar, díselo tal cual.

## Cómo hacer un cambio

1. Lee el código que vas a tocar y la prueba que lo cubre. Haz el cambio más pequeño que resuelva lo pedido, sin añadidos.
2. Agrega o ajusta una prueba en `pruebas/` que falle sin tu cambio.
3. Ejecuta `python pruebas/probar.py` (unos 10 segundos). Tiene que terminar en `TODO BIEN`. Si dice que omitió algo porque falta Node o el
   navegador, GitHub lo probará.
4. Haz el commit en español, con una sola línea que el dueño entienda: le llega como notificación. Luego `git push origin HEAD:main`.
5. GitHub (flujo **Probar y publicar**, unos 3 minutos) repite las pruebas, publica en Cloudflare, comprueba que los tres enlaces quedaron
   iguales, guarda la versión en la rama `estable` y avisa al dueño. Si algo falla, los teléfonos siguen con la versión de antes.
   Espera el resultado con `gh run list --workflow publicar.yml --limit 1` o en la pestaña Actions. No digas que está listo antes de verlo.

- Para probar sin publicar, súbelo a otra rama: ahí solo se ejecutan las pruebas.
- No borres ni aflojes una prueba para que pase. Si contradice lo que pide el dueño, explícaselo y pregunta.
- No muevas a mano las ramas `estable` y `anterior`, ni hagas `push --force` a `main`.
- Mira los cambios de pantalla antes de subirlos: `node pruebas/servidor.mjs 8080` abre la app con datos guardados, y
  `node pruebas/t_pantallas.mjs capturas` guarda imágenes en cuatro tamaños.

**Volver atrás:** `git revert --no-edit <commit>` y `git push origin HEAD:main`. Pasa por las mismas pruebas y se publica solo.

## Cómo está hecha

| Carpeta o rama | Qué hace |
|---|---|
| `vigia/` | Python. GitHub Actions lo ejecuta cada 10 minutos (`.github/workflows/vigia.yml`): lee el satélite, evalúa cada ciudad, publica el estado y decide los avisos. Empieza en `revisar()` de `vigia.py` |
| `app/src/worker.js` | Servidor (Cloudflare Worker `alerta-tormentas`): guarda el estado, envía las notificaciones, recibe reportes, llama a la IA y arranca `vigia` cada 10 minutos |
| `app/public/` | La página: `app.js` (principal), `nubes.js` (mapa de nubes), `calles.js` (inundaciones), `informe.js` (PDF), `video.js`, `panel.js` (solo el dueño), `sw.js` (notificaciones) |
| `app/enlace/` | Las dos direcciones cortas de Cloudflare Pages. Sirven la misma página y piden los datos al servidor |
| `app/reportes.sql` | Tablas de la base D1 `alerta-reportes`. Solo instrucciones `IF NOT EXISTS`: si el archivo cambia, el publicador lo aplica. Para guardar algo nuevo, crea otra tabla en vez de cambiar columnas |
| `herramientas/publicar.mjs` | Publica, comprueba y, si quedó mal, vuelve a la versión estable |
| Rama `main` | Lo último que se subió |
| Rama `estable` | Lo último que pasó las pruebas y se publicó. Es lo que ejecuta la revisión del cielo |
| Rama `anterior` | La revisión del cielo que funcionó antes durante más de un día. Entra sola si la estable falla, y el repaso diario lo cuenta |

Direcciones: `https://tormentasproyeccion.pages.dev`, `https://tormentaseloro.pages.dev` y `https://alerta-tormentas.eloro-ec.workers.dev`.

Los nombres, comentarios y textos del código van en español, sin tildes en el código y con tildes en lo que ve la gente. El estilo es
compacto: respeta el que ya tiene cada archivo.

## Cuando algo falla

1. **¿Está al día?** `https://alerta-tormentas.eloro-ec.workers.dev/api/estado` es público. `hora` es la última revisión (en UTC; Ecuador es
   UTC−5) y no debe tener más de 20 minutos. `fallas` lista las fuentes que no respondieron en esa revisión.
2. **¿Qué pasó en la revisión?** `gh run list --workflow vigia.yml --limit 10` y `gh run view <id> --log`.
3. **¿Qué dice la app de sí misma?** Cada mañana a las 7:00 hace un repaso que el dueño ve en su panel y puede copiar para ti.

| Señal | Causa probable | Qué hacer |
|---|---|---|
| `hora` vieja y ninguna ejecución nueva de `vigia.yml` | El permiso `GITHUB_TOKEN` venció | Guía al dueño con «Permisos» |
| Las ejecuciones fallan en «Revisar el cielo» | Error en el código nuevo, o la NOAA o Cloudflare no responden | Lee el registro. Si es el código, corrige o vuelve atrás. Si es de afuera, espera y dilo |
| Una fuente sale en `fallas` varios días | Cambió su dirección o su formato, o cerró | Abre su dirección a mano. Si cambió, adapta el lector en `fuentes.py`, `inundacion.py` o `comunicados.py`. Si cerró, quítala y avisa |
| La publicación dice que falta el permiso, o da error 10000 o 403 | `CLOUDFLARE_API_TOKEN` falta o venció | Guía al dueño con «Permisos» |
| La página se ve mal | Publicación incompleta | `node herramientas/publicar.mjs --comprobar` compara lo publicado con el código |
| La IA no responde | Se acabó la cuota del día (vuelve a las 19:00 de Ecuador) o Cloudflare retiró un modelo | La app sigue con reglas fijas. Si retiró el modelo, cambia `MODELO`, `OJO` y `GASTO_IA` en `worker.js` por otros de su lista y deja siempre dos de empresas distintas |

Una fuente que falla unas horas no es un problema: la app sigue con las demás. No cambies código por eso.

## Permisos

Ninguna clave está en el código. Nunca le pidas al dueño que pegue una clave en el chat ni la escribas en un archivo: guíalo para que la cree y
la guarde él en la página correspondiente.

| Clave | Dónde está | Si deja de servir |
|---|---|---|
| `GITHUB_TOKEN` | Cloudflare: Workers, `alerta-tormentas`, Settings, Variables and Secrets | GitHub: Settings, Developer settings, Fine-grained tokens. Solo este repositorio, permiso *Actions: Read and write*. Pegarla en Cloudflare con ese nombre |
| `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` | GitHub: el repositorio, Settings, Secrets and variables, Actions | Cloudflare: API Tokens, Create Token. Permisos de cuenta: *Workers Scripts, Workers KV Storage, D1 y Cloudflare Pages: Edit*; *Account Settings: Read*. Pegarla en GitHub con ese nombre |
| `CLAVE_VIGIA` | En los dos sitios, con el mismo valor | No la cambies salvo que se filtre: también da el acceso al panel del dueño y habría que rehacerlo |
| `VAPID_PRIVADA` | Cloudflare | **No la cambies nunca:** todos los teléfonos dejarían de recibir avisos |

## Reglas que no se rompen

**Avisos**
- Un solo aviso por tormenta, aunque la persona siga varias ciudades, y sin repetir el mismo texto por ciudad. En la ciudad principal llega
  toda tormenta con lluvia probable; en las demás, solo las fuertes.
- Solo si es verdad y sirve para algo. Si con un cambio `t_repeticion.py` da más avisos o pierde lluvias, no se publica. Llegar tarde a una
  lluvia fuerte es peor que un aviso de más.
- «Tormenta en» una ciudad solo si la zona activa está encima. El título, el porcentaje y el aviso nunca se contradicen: `t_titulos.py` revisa
  7 680 combinaciones. Pásala siempre que toques `rematar`, `mensaje` o `importancia`.
- Con la tormenta encima o ya lloviendo no va el porcentaje: van la hora en que termina y el rayo más cercano.
- «¿Está lloviendo?» sale como mucho una vez al día por persona, en su ciudad y con una tormenta encima.
- Se respetan las horas de silencio. Los mensajes de prueba van solo a los equipos del dueño (`avisarDueno`), nunca a la gente.

**Textos y diseño**
- Español profesional y corto. Sin emojis, sin frases de relleno y sin explicar lo obvio. Horas de 24 h, °C y mm.
- La tormenta, su hora de llegada y el mapa son el centro. Clases, luz e inundaciones son secundarias.
- La autoría es solo «Elaborado por Jandry», pequeño, en el pie.
- No propongas otra vez la vista 3D (se quitó por lenta), «mejor hora para salir» ni Telegram: ya se descartaron.
- Tiene que ser fluida en teléfonos modestos, Android y iPhone. Nada que se mueva sin parar ni que trabaje en segundo plano.
- La ubicación se lee solo con la app abierta y no sale del teléfono.

**Datos**
- El repositorio es público: nada de claves, direcciones de notificación, correos ni datos de personas. `t_privado.py` lo revisa.
- No inventes. Cada cifra sale de una fuente o de una medición, con su número de casos. Si no hay dato, se dice.
- La IA de la app nunca escribe cifras: las cuenta el código. Al probarla, las mezclaba.
- Consulta con moderación y no entres a sitios que lo prohíben (X, Instagram, Waze). Las estaciones del INAMHI se leen una vez por revisión.
- Todo es gratis. No agregues nada que cobre o pida tarjeta.

## Cosas que ya dieron problemas

- **Las ciudades** están en tres sitios: `LUGARES` en `vigia/analisis.py`, `app/src/worker.js` y `app/public/app.js`. Para agregar una, busca
  dónde aparece `ponce-enriquez` y repite todo.
- **Si cambias la forma de lo que `vigia` publica en `estado`**, sube `FORMATO` en `vigia.py`. Si vuelves a armar las calles, sube `TRAMOS_V`
  en `app.js`.
- **`maplibre/`, `fuentes/` y `mp4/` se guardan para siempre en los teléfonos:** si cambias un archivo de ahí, cámbiale el nombre.
- **iPhone:** las notificaciones solo llegan con la app instalada en la pantalla de inicio. Cada una que llega debe mostrarse, porque si no
  Apple quita el permiso. No permite sonido propio, y el «from» debajo del título lo pone Apple.
- **Las versiones de Python van fijas** en `vigia/requirements.txt`: una vez cambió numpy sola. Para subirlas, hazlo en otra rama.
- **GitHub apaga las tareas programadas** a los 60 días sin cambios. El servidor las vuelve a encender cada día; no hay que hacer nada.
- **Los avisos se deciden con lluvia medida**, no a ojo. Un filtro que quitaba avisos falsos también habría callado la lluvia más fuerte de
  Machala (28 de diciembre de 2026). Cualquier regla nueva se repite antes contra `pruebas/datos/momentos.json.gz`.
- **El satélite no ve la llovizna de nubes bajas.** No es un error que se pueda corregir con él.
- **En Windows**, si los acentos salen mal, usa `PYTHONUTF8=1`.

## Límites del plan gratis

| Servicio | Límite diario | Uso normal |
|---|---|---|
| Escrituras en KV | 1 000 | Unas 430. No agregues escrituras por revisión: usa la base D1 |
| Escrituras en D1 | 100 000 filas | Muy por debajo |
| IA de Cloudflare | 10 000 neuronas | El código se detiene en 7 000 y en 5 500 para fotos |
| Tiempo de cálculo por petición del servidor | 10 ms | Lo pesado va en `vigia/` o en el teléfono |
| GitHub Actions | Sin límite por ser un repositorio público | Una revisión tarda cerca de un minuto |
