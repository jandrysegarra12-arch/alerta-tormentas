# Alerta Tormentas El Oro

Web app instalable (iPhone y Android) que avisa cuando una tormenta se acerca a una ciudad de El Oro, Ecuador.
**https://alerta-tormentas.eloro-ec.workers.dev** · versión beta

## Cómo funciona
1. `vigia/` (Python, GitHub Actions) lee cada 10 minutos la banda infrarroja 13 y los rayos (GLM) del satélite GOES-19.
2. Detecta las tormentas (topes de nube de −52 °C o menos), mide su movimiento y estima llegada y duración para 9 ciudades.
3. `app/` (Cloudflare Workers) guarda el resultado, muestra el mapa, el pronóstico por horas y envía las notificaciones Web Push.
4. El teléfono interpola las imágenes con el movimiento medido, proyecta la tormenta y crea el informe en video para compartir.

## Precisión
Medida con 10 ventanas de 4 horas de 2026, comparando con lo que el satélite mostró después (no con pluviómetros):
cuando avisa una llegada en menos de 60 min acierta cerca del 70 % en toda la zona, con 5 a 10 min de error típico.
Anticipa alrededor de la mitad de las llegadas; las demás se forman casi encima.

**No reemplaza las alertas oficiales del INAMHI ni del ECU 911.**

## Instalar tu propia copia
- Servidor: en `app/`, crear `.dev.vars` con `VAPID_PRIVADA` (clave P-256 en formato JWK) y `CLAVE_VIGIA`, y ejecutar
  `wrangler deploy --secrets-file .dev.vars`. Cambiar `ORIGEN` en `wrangler.jsonc`.
- Vigilante: guardar `CLAVE_VIGIA` como secreto del repositorio y cambiar `APP_URL` en `.github/workflows/vigia.yml`.

## Datos y créditos
GOES-19 (NOAA, dominio público) · [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) · Blue Marble (NASA) · Natural Earth ·
[Sentinel-2 cloudless 2016](https://s2maps.eu) de EOX IT Services GmbH (contiene datos Copernicus Sentinel modificados, CC BY 4.0) ·
contornos de edificios de Microsoft (ODbL) · MapLibre GL JS (BSD-3) · mp4-muxer (MIT) · fuente Barlow (OFL).
En "Tormenta 3D" la nube sale de la temperatura medida por el satélite; la altura vertical está exagerada y la ciudad es una maqueta ampliada.
Hecho por @jandry.dsd3 con Claude. Licencia MIT.
