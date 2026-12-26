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
from analisis import LUGARES, evaluar, flujo, tormentas

EC = timezone(timedelta(hours=-5))
APP = os.environ.get("APP_URL", "").rstrip("/")
CLAVE = os.environ.get("CLAVE_VIGIA", "")
FORMATO = 3  # si cambia, no se reutiliza lo publicado antes
MODELOS = ["ecmwf_ifs025", "gfs_seamless", "icon_seamless", "gem_seamless", "meteofrance_seamless"]

def api(ruta, datos=None):
    cuerpo = json.dumps(datos).encode() if datos is not None else None
    r = sat.pedir(APP + ruta, {"Authorization": "Bearer " + CLAVE, "Content-Type": "application/json"},
                  cuerpo, "POST" if cuerpo else "GET")
    return json.loads(r)


def imagen_webp(t):
    """Temperatura del tope en grises (-90 a 15 grados = 0 a 255); la app le pone los colores."""
    g = np.clip((t + 90) / 105 * 255, 0, 255).round().astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(g).convert("RGB").save(b, "WEBP", quality=82, method=5)
    return b.getvalue()


def ventanas(horas, prob):
    """Tramos del dia en que puede llover: [{ini, fin, mm}] con horas contadas desde las 00:00 de hoy."""
    moja = [v >= 0.3 or (v >= 0.1 and (p or 0) >= 70) for v, p in zip(horas, prob)]
    salida = []
    for d in range(7):
        tramos = []
        for h in range(d * 24, d * 24 + 24):
            if not moja[h]:
                continue
            if tramos and h - tramos[-1]["fin"] <= 1:
                tramos[-1]["fin"] = h + 1
            else:
                tramos.append(dict(ini=h, fin=h + 1))
        for x in tramos:
            x["mm"] = round(sum(horas[x["ini"]:x["fin"]]), 1)
        salida += sorted(sorted(tramos, key=lambda x: -x["mm"])[:2], key=lambda x: x["ini"])
    return salida


def pronostico():
    """Milimetros por ciudad segun varios modelos: se muestra el valor central y el rango."""
    lat = ",".join(str(v[1]) for v in LUGARES.values())
    lon = ",".join(str(v[2]) for v in LUGARES.values())
    base = (f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&timezone=America/Guayaquil&forecast_days=8")
    a = json.loads(sat.pedir(base + "&hourly=precipitation&models=" + ",".join(MODELOS)))
    b = json.loads(sat.pedir(base + "&hourly=precipitation_probability,temperature_2m,cloud_cover"
                                    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m"))
    salida = {}
    for clave, x, y in zip(LUGARES, a, b):
        h = x["hourly"]
        m = np.array([[np.nan if q is None else q for q in h[f"precipitation_{k}"]] for k in MODELOS], float)
        # la lluvia viene acumulada de la hora anterior: se corre para que h sea "de h a h+1"
        m = m[:, 1:169]
        m = m[np.isnan(m).mean(1) < 0.7]
        prob = [p or 0 for p in y["hourly"]["precipitation_probability"][1:169]]
        horas = [round(float(v), 1) for v in np.nan_to_num(np.nanmedian(m, 0))]
        dias = []
        temps = [round(v) if v is not None else None for v in y["hourly"]["temperature_2m"][:168]]
        for d in range(7):
            s = np.sort(np.nansum(m[:, d * 24:d * 24 + 24], 1))
            dias.append(dict(fecha=h["time"][d * 24][:10], min=round(float(s[0]), 1),
                             med=round(float(np.median(s)), 1), max=round(float(s[-1]), 1),
                             prob=max(prob[d * 24:d * 24 + 24]),
                             tmin=min(v for v in temps[d * 24:d * 24 + 24] if v is not None),
                             tmax=max(v for v in temps[d * 24:d * 24 + 24] if v is not None)))
        c = y["current"]
        salida[clave] = dict(
            desde=h["time"][0], dias=dias, horas=horas, prob=prob, ventanas=ventanas(horas, prob),
            temps=temps, nubes=y["hourly"]["cloud_cover"][:168],
            temp=c["temperature_2m"], sens=c["apparent_temperature"], hum=c["relative_humidity_2m"],
            viento=c["wind_speed_10m"])
    return salida


def cuanto(mm):
    return ("casi nada de lluvia" if mm < 1 else "poca lluvia" if mm < 5 else "lluvia moderada" if mm < 15
            else "va a llover harto" if mm < 35 else "lluvia muy fuerte")


def reloj(ahora, mins):
    """Hora local redondeada a 10 minutos."""
    t = ahora.astimezone(EC) + timedelta(minutes=mins + 5)
    return f"{'la' if t.hour == 1 else 'las'} {t.hour}:{t.minute // 10}0"


def mensaje(nombre, e, ahora):
    """Situacion (tipo), titulo y texto en palabras simples para una ciudad."""
    d = e.get("dura")
    ray = f" {e['rayos30']} rayo{'s' if e['rayos30'] > 1 else ''} cerca." if e["rayos30"] else ""
    if e.get("resto"):
        return "nada", f"Sin tormenta en {nombre}", "Nubosidad residual, con posible llovizna."
    if e["eta"] == 0:
        t = ("En desarrollo rápido, sin hora de fin estimable." if e.get("brote") or not d
             else "Sistema casi estacionario. Duración estimada: más de 2 h." if e.get("dura_min")
             else f"Fin estimado: antes de {reloj(ahora, 30)}." if d <= 20
             else f"Fin estimado: {reloj(ahora, d).split()[1]}.")
        return "aqui", f"Tormenta en {nombre}", t + ray
    if e["eta"]:
        t = (f"Lluvia probable entre {reloj(ahora, e['eta'])} y {reloj(ahora, e['eta'] + max(d, 20))}."
             if d and not e.get("brote") and not e.get("dura_min") else f"Llegada estimada: {reloj(ahora, e['eta']).split()[1]}.")
        return "viene", f"Tormenta en camino a {nombre}", f"{t} Está a {e['dist']} km.{ray}"
    if e["nivel"] == 3:
        return "aqui", f"Actividad eléctrica cerca de {nombre}", f"Rayo más cercano: {e['rayo_km']:.0f} km."
    if e["nivel"] == 1:
        return "nada", f"Sin tormenta en {nombre}", f"Tormenta a {e['dist']} km al {e['donde']}, sin trayectoria hacia la ciudad."
    return "nada", f"Sin tormenta en {nombre}", "Sin actividad en 120 km."


def analizar(ahora, con_pronostico=None):
    lista = sat.lista_infrarrojo(ahora, 65)[-5:]
    if not lista:
        raise RuntimeError("no hay imagenes recientes del satelite")
    with ThreadPoolExecutor(5) as ex:
        leidas = list(ex.map(lambda x: sat.leer_infrarrojo(x[1], x[2]), lista))
    imgs = [(x[0], r[0]) for x, r in zip(lista, leidas) if r[1] < 0.02]
    finas = {x[0]: r[2] for x, r in zip(lista, leidas) if r[1] < 0.02}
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
        e["tipo"], e["titulo"], e["texto"] = mensaje(n, e, ahora)
        lugares[k] = e
    ve, vn = flujo(imgs)
    estado = dict(
        formato=FORMATO, flujo=[np.clip(np.round(q), -120, 120).astype(int).ravel().tolist() for q in (ve, vn)],
        hora=ahora.isoformat(timespec="seconds"), imagen=imgs[-1][0].isoformat(),
        zona=[sat.SUR, sat.OESTE, sat.NORTE, sat.ESTE], lugares=lugares, rayos_ok=ok > 0.6 * max(total, 1),
        tormentas=[{q: (round(v, 2) if isinstance(v, float) else v) for q, v in s.items()
                    if q not in ("m", "dist")} for s in sts],
        rayos=[[round(float(a), 1), round(float(b), 3), round(float(c), 3)]
               for a, b, c in rayos[np.argsort(rayos[:, 0])][:500]],
        pronostico=con_pronostico)
    return estado, finas


def codigo(f):
    """Dos matrices de km/h (-120 a 120) como texto corto."""
    return base64.b64encode(np.array(f, np.int8).tobytes()).decode()


def decidir_avisos(estado, previo, ahora):
    """Que avisos salen ahora. Evita repetir: solo si sube el nivel o pasaron 3 horas."""
    mem = dict((previo or {}).get("avisos") or {})
    envios = []
    for k, e in estado["lugares"].items():
        m = mem.get(k) or {"nivel": 0, "hora": None, "calma": 0}
        hace = 1e9 if not m["hora"] else (ahora - datetime.fromisoformat(m["hora"])).total_seconds() / 60
        if e["nivel"] >= 2:
            if e["nivel"] > m["nivel"] or hace >= 180:
                envios.append(dict(tipo="tormenta", lugar=k, nivel=e["nivel"]))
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
                tr = [f"de {x['ini'] % 24}:00 a {x['fin'] % 24}:00" for x in p["ventanas"] if x["ini"] < 24]
                envios.append(dict(tipo="resumen", lugar=k, nivel=0, titulo=f"Hoy en {LUGARES[k][0]}: {cuanto(d['med'])}",
                                   texto=(f"Lluvia probable {' y '.join(tr)}, {d['med']:.0f} mm."
                                          if tr and d["med"] >= 1 else "No se espera lluvia importante.")))
    estado["avisos"], estado["resumen"] = mem, dia
    return envios


def revisar():
    ahora = datetime.now(timezone.utc)
    previo = api("/api/vigia/estado")
    if previo and previo.get("imagen") and previo.get("formato") == FORMATO:
        ult = sat.lista_infrarrojo(ahora, 35)
        if ult and ult[-1][0].isoformat() == previo["imagen"]:
            print("sin imagen nueva"); return
    pron, hp = (previo or {}).get("pronostico"), (previo or {}).get("hora_pron")
    if (previo or {}).get("formato") != FORMATO:
        pron = None
    if not pron or not hp or (ahora - datetime.fromisoformat(hp)).total_seconds() > 1800:
        try:
            pron, hp = pronostico(), ahora.isoformat(timespec="seconds")
        except Exception as e:
            print("pronostico no disponible:", repr(e))
    estado, finas = analizar(ahora, pron)
    estado["hora_pron"] = hp
    envios = decidir_avisos(estado, previo, ahora)
    # si cambia la zona del mapa, los cuadros anteriores ya no calzan
    tienen = set((previo or {}).get("cuadros") or []) if (previo or {}).get("zona") == estado["zona"] else set()
    nuevos = {h.strftime("%Y%m%d%H%M"): im for h, im in finas.items()}
    limite = (ahora - timedelta(hours=6)).strftime("%Y%m%d%H%M")
    estado["cuadros"] = sorted({c for c in tienen if c >= limite} | set(nuevos))
    # cada cuadro guarda el movimiento que tenian las nubes en su momento
    viejos = {k: v for k, v in ((previo or {}).get("flujos") or {}).items() if k in estado["cuadros"]}
    f = codigo(estado.pop("flujo"))
    estado["flujos"] = {**{k: f for k in nuevos}, **viejos, max(nuevos): f}
    api("/api/vigia/publicar", dict(
        estado=estado,
        cuadros={k: base64.b64encode(imagen_webp(im)).decode() for k, im in nuevos.items() if k not in tienen}))
    print(f"{ahora.astimezone(EC):%H:%M}", "tormentas:", len(estado["tormentas"]),
          {k: e["nivel"] for k, e in estado["lugares"].items()})
    if envios:
        # el servidor junta en un solo aviso las ciudades que sigue cada persona
        lote = []
        for u in api("/api/vigia/suscriptores"):
            suyos = set(u.get("lugares") or [u.get("lugar")])
            if any(e["tipo"] == "tormenta" and e["lugar"] in suyos and e["nivel"] >= u.get("minimo", 2) for e in envios):
                lote.append(dict(id=u["id"], tipo="tormenta"))
            if u.get("resumen") and any(e["tipo"] == "resumen" and e["lugar"] in suyos for e in envios):
                lote.append(dict(id=u["id"], tipo="resumen"))
        lugares = {k: {q: e[q] for q in ("tipo", "nivel", "nombre", "titulo", "texto")} for k, e in estado["lugares"].items()}
        resumen = {e["lugar"]: e for e in envios if e["tipo"] == "resumen"}
        for i in range(0, len(lote), 5):
            print("enviados:", api("/api/vigia/enviar", dict(lugares=lugares, resumen=resumen, lote=lote[i:i + 5])))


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
