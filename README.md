# Alerta Tormentas El Oro

Web app instalable (iPhone y Android) que avisa cuando una tormenta se acerca a una ciudad de El Oro, Ecuador.
**https://alerta-tormentas.eloro-ec.workers.dev** · versión beta

## Cómo funciona
1. `vigia/` (Python, GitHub Actions) lee cada 10 minutos la banda infrarroja 13 y los rayos (GLM) del satélite GOES-19.
2. Detecta las tormentas (topes de nube de −52 °C o menos), mide su movimiento y estima llegada y duración para 9 ciudades.
3. `app/` (Cloudflare Workers) guarda el resultado, muestra el mapa y envía las notificaciones Web Push.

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
MapLibre GL JS (BSD-3) · OpenFreeMap y OpenStreetMap (ODbL) · contornos de edificios de Microsoft (ODbL).
En "Ciudad 3D" las alturas y colores son decorativos.
Hecho por @jandry.dsd3 con Claude. Licencia MIT.
