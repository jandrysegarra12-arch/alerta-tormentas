# Alerta Tormentas El Oro

Web app instalable (iPhone y Android) que avisa cuando una tormenta se acerca a una ciudad de El Oro, Ecuador.
**https://tormentaseloro.pages.dev** · versión beta

## Cómo funciona
1. `vigia/` (Python, GitHub Actions) lee cada 10 minutos la banda infrarroja 13 y los rayos (GLM) del satélite GOES-19.
2. Detecta las tormentas (topes de nube de −52 °C o menos), mide su movimiento y estima llegada y duración para 9 ciudades.
3. `app/` (Cloudflare Workers) guarda el resultado, muestra el mapa, el pronóstico por horas y envía las notificaciones Web Push.
4. El teléfono interpola las imágenes con el movimiento medido, proyecta la tormenta y crea el informe en video para compartir.

## Fuentes que se comparan
- **Satélite GOES-19**: nubes (infrarrojo) y rayos (GLM), cada 10 minutos.
- **INAMHI**: advertencias oficiales vigentes por ciudad, desde su canal registrado en la OMM; también se envían como aviso.
- **Aeropuerto de Santa Rosa (SERO)**: lluvia y temperatura observadas en tierra.
- **10 modelos de pronóstico**: ECMWF, ECMWF AIFS, GFS, AIGFS, ICON, GEM, ARPEGE, UKMO, JMA y CMA, a través de Open-Meteo.

## Precisión
**Probabilidad de lluvia.** Se corrige con 1 014 horas observadas en el aeropuerto de Santa Rosa (octubre a diciembre de 2026). En
validación cruzada, cuando indica 10 a 20 % llovió el 18 % de las horas; con 20 a 35 %, el 23 %. En otras ciudades se usa el mismo ajuste.

**Proyección a 60 minutos.** Una regresión estima cómo crece o se disipa cada nube, además de desplazarla. En 12 casos de noviembre y
diciembre de 2026, con validación cruzada, el error dentro de las tormentas a 60 minutos bajó de 14,6 a 9,7 °C frente a solo desplazar
la imagen, y la coincidencia del área de tormenta subió de 0,50 a 0,62.

**Avisos de llegada.** Medida con 10 ventanas de 4 horas de 2026 y comparada con lo que el satélite mostró después (no con pluviómetros):
cuando avisa una llegada en menos de 60 min acierta cerca del 70 % en toda la zona, con 5 a 10 min de error típico.
Anticipa alrededor de la mitad de las llegadas; las demás se forman casi encima.

**No reemplaza las alertas oficiales del INAMHI ni del ECU 911.**

## Instalar tu propia copia
- Servidor: en `app/`, crear `.dev.vars` con `VAPID_PRIVADA` (clave P-256 en formato JWK) y `CLAVE_VIGIA`, y ejecutar
  `wrangler deploy --secrets-file .dev.vars`. Cambiar `ORIGEN` en `wrangler.jsonc`.
- Enlace corto (opcional): copiar `app/public/*`, `_worker.js` y `_routes.json` a `app/enlace/dist` y ejecutar `wrangler pages deploy` allí.
- Vigilante: guardar `CLAVE_VIGIA` como secreto del repositorio y cambiar `APP_URL` en `.github/workflows/vigia.yml`.

## Datos y créditos
GOES-19 (NOAA, dominio público) · INAMHI · observaciones METAR (NOAA AWC) · [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) · Blue Marble (NASA) · Natural Earth ·
[Sentinel-2 cloudless 2016](https://s2maps.eu) de EOX IT Services GmbH (contiene datos Copernicus Sentinel modificados, CC BY 4.0) ·
contornos de edificios de Microsoft (ODbL) · MapLibre GL JS (BSD-3) · mp4-muxer (MIT) · fuente Barlow (OFL).
En "Vista 3D" la nube sale de la temperatura medida por el satélite; la altura vertical está exagerada y la ciudad es una maqueta ampliada.
Hecho por @jandry.dsd3 con Claude. Licencia MIT.
