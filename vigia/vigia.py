"""Vigilante de tormentas para El Oro: lee GOES-19, evalua cada ciudad y publica en la app.

Uso:  python vigia.py            una revision
      python vigia.py --seguir   busca imagen nueva cada 2 minutos (para correrlo desde la PC)
Variables: APP_URL (direccion de la app) y CLAVE_VIGIA (clave compartida con el servidor).
"""
import base64
import io
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
from PIL import Image

import satelite as sat
from analisis import LUGARES, evaluar, tormentas

EC = timezone(timedelta(hours=-5))
APP = os.environ.get("APP_URL", "").rstrip("/")
CLAVE = os.environ.get("CLAVE_VIGIA", "")
MODELOS = ["ecmwf_ifs025", "gfs_seamless", "icon_seamless", "gem_seamless", "meteofrance_seamless"]

# temperatura del tope -> color (r, g, b, opacidad)
PALETA = [(-90, 255, 255, 255, 245), (-80, 255, 120, 220, 240), (-72, 200, 20, 60, 235),
          (-62, 255, 70, 30, 225), (-52, 255, 190, 30, 210), (-42, 60, 205, 120, 170),
          (-30, 40, 130, 220, 120), (-15, 120, 150, 190, 60), (5, 150, 170, 200, 0)]


def api(ruta, datos=None):
    cuerpo = json.dumps(datos).encode() if datos is not None else None
    r = sat.pedir(APP + ruta, {"Authorization": "Bearer " + CLAVE, "Content-Type": "application/json"},
                  cuerpo, "POST" if cuerpo else "GET")
    return json.loads(r)


def imagen_png(t):
    xs = [p[0] for p in PALETA]
    niveles = np.linspace(-90, 5, 64)
    tabla = np.stack([np.interp(niveles, xs, [p[k] for p in PALETA]) for k in range(1, 5)], 1).astype(np.uint8)
    idx = np.clip(np.round((t + 90) / 95 * 63), 0, 63).astype(np.uint8)
    im = Image.fromarray(idx, "P")
    im.putpalette(tabla[:, :3].tobytes(), "RGB")
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True, transparency=bytes(tabla[:, 3].tolist()))
    return b.getvalue()


def pronostico():
    """Milimetros por ciudad segun varios modelos: se muestra el rango, no una cifra unica."""
    lat = ",".join(str(v[1]) for v in LUGARES.values())
    lon = ",".join(str(v[2]) for v in LUGARES.values())
    base = f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&timezone=America/Guayaquil"
    a = json.loads(sat.pedir(base + "&hourly=precipitation&forecast_days=3&models=" + ",".join(MODELOS)))
    b = json.loads(sat.pedir(base + "&hourly=precipitation_probability&forecast_days=3"
                                    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m"))
    salida = {}
    for clave, x, y in zip(LUGARES, a, b):
        h = x["hourly"]
        m = np.array([[np.nan if q is None else q for q in h[f"precipitation_{k}"]] for k in MODELOS], float)
        m = m[~np.isnan(m).all(1)]
        dias = []
        for d in range(3):
            s = np.sort(np.nansum(m[:, d * 24:d * 24 + 24], 1))
            dias.append(dict(fecha=h["time"][d * 24][:10], min=round(float(s[0]), 1),
                             med=round(float(np.median(s)), 1), max=round(float(s[-1]), 1),
                             prob=max([p for p in y["hourly"]["precipitation_probability"][d * 24:d * 24 + 24]
                                       if p is not None] or [0])))
        salida[clave] = dict(
            desde=h["time"][0], dias=dias, horas=[round(float(v), 1) for v in np.nanmedian(m, 0)],
            prob=y["hourly"]["precipitation_probability"],
            temp=y["current"]["temperature_2m"], sens=y["current"]["apparent_temperature"], hum=y["current"]["relative_humidity_2m"],
            viento=y["current"]["wind_speed_10m"])
    return salida


def cuanto(mm):
    return ("casi nada" if mm < 1 else "poca lluvia" if mm < 5 else "lluvia moderada" if mm < 15
            else "va a llover harto" if mm < 35 else "lluvia muy fuerte")


def dura_txt(m):
    if m < 60:
        return f"{m} min"
    h, r = divmod(int(round(m / 10) * 10), 60)
    return f"{h} h" + (f" {r} min" if r else "")


def mensaje(nombre, e):
    """Titulo y texto del aviso para una ciudad."""
    d = e.get("dura")
    if e.get("brote"):
        d = None
    dur = " Está creciendo rápido." if e.get("brote") else ("" if not d else " Podría durar más de 3 h." if e.get("dura_min")
           else " Podría terminar en menos de 30 min." if d <= 20 and e["eta"] == 0 else f" Duraría aprox. {dura_txt(d)}.")
    ray = f" {e['rayos30']} rayo{'s' if e['rayos30'] > 1 else ''} a menos de 30 km." if e["rayos30"] else ""
    if e.get("resto"):
        return f"🌥️ Resto de nube sobre {nombre}", "Sin rayos cerca. Puede quedar llovizna o nada."
    if e["eta"] == 0:
        t = f"⛈️ Tormenta en curso en {nombre}" if e["nivel"] == 3 else f"🌧️ Nube de tormenta sobre {nombre}"
        return t, (ray + dur).strip() or "Toca para ver el satélite."
    if e["eta"]:
        t = f"{'⛈️' if e['nivel'] == 3 else '🌩️'} Tormenta hacia {nombre}: ~{dura_txt(e['eta'])}"
        return t, f"Está a {e['dist']} km al {e['donde']}, acercándose.{ray}{dur}"
    if e["nivel"] == 3:
        return f"⚡ Rayos cerca de {nombre}", f"El más cercano cayó a {e['rayo_km']} km.{ray}"
    if e["nivel"] == 1:
        return f"👀 Tormenta a {e['dist']} km de {nombre}", f"Al {e['donde']}. Por ahora no viene hacia acá."
    return f"✅ {nombre} tranquilo", "Sin tormentas cerca por ahora."


def analizar(ahora, con_pronostico=None):
    lista = sat.lista_infrarrojo(ahora, 65)[-5:]
    if not lista:
        raise RuntimeError("no hay imagenes recientes del satelite")
    with ThreadPoolExecutor(5) as ex:
        leidas = list(ex.map(lambda x: sat.leer_infrarrojo(x[1], x[2]), lista))
    imgs = [(x[0], r[0]) for x, r in zip(lista, leidas) if r[1] < 0.02]
    if not imgs:
        raise RuntimeError("las imagenes recientes llegaron incompletas")
    rayos, ok, total = sat.leer_rayos(ahora - timedelta(minutes=12), ahora)
    sts = tormentas(imgs, rayos)
    # el barrido dura 10 min y pasa por Ecuador hacia la mitad
    edad = max(0, (ahora - imgs[-1][0]).total_seconds() / 60 - 5)
    lugares = {}
    for k, (n, la, lo) in LUGARES.items():
        e = evaluar(sts, imgs[-1][1], rayos, la, lo, edad, ok > 0.6 * max(total, 1))
        s = sts[e["tormenta"]] if "tormenta" in e else None
        # nube chica que crece de golpe: su velocidad y su final no son confiables
        e["brote"] = bool(s and s["crece"] and s["crece"] > 2 and s["area"] < 1500)
        e["nombre"], e["lat"], e["lon"] = n, la, lo
        e["titulo"], e["texto"] = mensaje(n, e)
        lugares[k] = e
    estado = dict(
        hora=ahora.isoformat(timespec="seconds"), imagen=imgs[-1][0].isoformat(),
        zona=[sat.SUR, sat.OESTE, sat.NORTE, sat.ESTE], lugares=lugares, rayos_ok=ok > 0.6 * max(total, 1),
        tormentas=[{q: (round(v, 2) if isinstance(v, float) else v) for q, v in s.items()
                    if q not in ("m", "dist")} for s in sts],
        rayos=[[round(float(a), 1), round(float(b), 3), round(float(c), 3)]
               for a, b, c in rayos[np.argsort(rayos[:, 0])][:500]],
        pronostico=con_pronostico)
    return estado, imgs


def decidir_avisos(estado, previo, ahora):
    """Que avisos salen ahora. Evita repetir: solo si sube el nivel o pasaron 3 horas."""
    mem = dict((previo or {}).get("avisos") or {})
    envios = []
    for k, e in estado["lugares"].items():
        m = mem.get(k) or {"nivel": 0, "hora": None, "calma": 0}
        hace = 1e9 if not m["hora"] else (ahora - datetime.fromisoformat(m["hora"])).total_seconds() / 60
        if e["nivel"] >= 2:
            if e["nivel"] > m["nivel"] or hace >= 180:
                envios.append(dict(tipo="tormenta", lugar=k, nivel=e["nivel"], titulo=e["titulo"], texto=e["texto"]))
                m = {"nivel": e["nivel"], "hora": ahora.isoformat(timespec="seconds"), "calma": 0}
            else:
                m = {**m, "calma": 0}
        elif m["nivel"]:
            m = {**m, "calma": m.get("calma", 0) + 1}
            if m["calma"] >= 6:  # una hora sin tormenta: la siguiente vuelve a avisar
                m = {"nivel": 0, "hora": None, "calma": 0}
        mem[k] = m
    local = ahora.astimezone(EC)
    dia = (previo or {}).get("resumen")
    if estado.get("pronostico") and local.hour in (6, 7, 8) and dia != f"{local:%Y-%m-%d}":
        dia = f"{local:%Y-%m-%d}"
        for k, p in estado["pronostico"].items():
            d = next((x for x in p["dias"] if x["fecha"] == dia), None)
            if d:
                envios.append(dict(tipo="resumen", lugar=k, nivel=0,
                                   titulo=f"☁️ Hoy en {LUGARES[k][0]}: {cuanto(d['med'])}",
                                   texto=f"Entre {d['min']:.0f} y {d['max']:.0f} mm según 5 modelos. "
                                         f"Probabilidad máxima {d['prob']} %."))
    estado["avisos"], estado["resumen"] = mem, dia
    return envios


def revisar():
    ahora = datetime.now(timezone.utc)
    previo = api("/api/vigia/estado")
    if previo and previo.get("imagen"):
        ult = sat.lista_infrarrojo(ahora, 35)
        if ult and ult[-1][0].isoformat() == previo["imagen"]:
            print("sin imagen nueva"); return
    pron, hp = (previo or {}).get("pronostico"), (previo or {}).get("hora_pron")
    if not pron or not hp or (ahora - datetime.fromisoformat(hp)).total_seconds() > 1800:
        try:
            pron, hp = pronostico(), ahora.isoformat(timespec="seconds")
        except Exception as e:
            print("pronostico no disponible:", repr(e))
    estado, imgs = analizar(ahora, pron)
    estado["hora_pron"] = hp
    envios = decidir_avisos(estado, previo, ahora)
    tienen = set((previo or {}).get("cuadros") or [])
    nuevos = {h.strftime("%Y%m%d%H%M"): im for h, im in imgs}
    limite = (ahora - timedelta(hours=2)).strftime("%Y%m%d%H%M")
    estado["cuadros"] = sorted({c for c in tienen if c >= limite} | set(nuevos))
    api("/api/vigia/publicar", dict(
        estado=estado,
        cuadros={k: base64.b64encode(imagen_png(im)).decode() for k, im in nuevos.items() if k not in tienen}))
    print(f"{ahora.astimezone(EC):%H:%M}", "tormentas:", len(estado["tormentas"]),
          {k: e["nivel"] for k, e in estado["lugares"].items()})
    if envios:
        subs = api("/api/vigia/suscriptores")
        lote = []
        for s in subs:
            for e in envios:
                if e["lugar"] != s["lugar"]:
                    continue
                if e["tipo"] == "resumen" and not s.get("resumen"):
                    continue
                if e["tipo"] == "tormenta" and e["nivel"] < s.get("minimo", 2):
                    continue
                lote.append(dict(id=s["id"], aviso=e))
        for i in range(0, len(lote), 5):
            print("enviados:", api("/api/vigia/enviar", lote[i:i + 5]))


if __name__ == "__main__":
    if not APP or not CLAVE:
        sys.exit("Faltan APP_URL y CLAVE_VIGIA")
    if "--seguir" not in sys.argv:
        revisar()
    while "--seguir" in sys.argv:
        try:
            revisar()
        except Exception as e:
            print("error:", repr(e))
        sys.stdout.flush()
        time.sleep(120)
