"""Vigilante de tormentas para El Oro: lee GOES-19, evalua cada ciudad y publica en la app.

Uso:  python vigia.py            una revision
      python vigia.py --seguir   busca imagen nueva cada 2 minutos (para correrlo desde la PC)
Variables: APP_URL (direccion de la app) y CLAVE_VIGIA (clave compartida con el servidor).
"""
import base64
import io
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

import fuentes
import comunicados
import inundacion
import ajuste
import marcador
import calibrar
import resumen
import revisor
import satelite as sat
from analisis import EN_RUTA, LUGARES, a_pixel, evaluar, flujo, mm_hora, tormentas
from proyeccion import proyectar

EC = timezone(timedelta(hours=-5))
APP = os.environ.get("APP_URL", "").rstrip("/")
CLAVE = os.environ.get("CLAVE_VIGIA", "")
FORMATO = 6  # si cambia, no se reutiliza lo publicado antes
MODELOS = list(fuentes.MODELOS)
FALLAS = []  # fuentes que no respondieron en esta revision: quedan contadas para el repaso diario


def falla(que, e):
    print(que, "no disponible:", repr(e)[:160])
    FALLAS.append(que)


def api(ruta, datos=None):
    cuerpo = json.dumps(datos).encode() if datos is not None else None
    r = sat.pedir(APP + ruta, {"Authorization": "Bearer " + CLAVE, "Content-Type": "application/json"},
                  cuerpo, "POST" if cuerpo else "GET")
    return json.loads(r)


def imagen_webp(t):
    """Temperatura del tope en grises (-90 a 15 grados = 0 a 255); la app le pone los colores."""
    g = np.clip((t + 90) / 105 * 255, 0, 255).round().astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(g).convert("RGB").save(b, "WEBP", quality=91, method=5)
    return b.getvalue()


def ventanas(horas, prob):
    """Tramos del dia en que puede llover: [{ini, fin, mm}] con horas contadas desde las 00:00 de hoy."""
    # 15 % en una hora ya es el doble de lo normal; en dias muy lluviosos se dejan solo las horas mas probables
    tope = [max(15, 0.6 * max(prob[d * 24:d * 24 + 24])) for d in range(7)]
    moja = [v >= 0.1 and p >= tope[h // 24] for h, (v, p) in enumerate(zip(horas, prob))]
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
    todos = {**LUGARES, **EN_RUTA}
    lat = ",".join(str(v[1]) for v in todos.values())
    lon = ",".join(str(v[2]) for v in todos.values())
    base = (f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&timezone=America/Guayaquil&forecast_days=8")
    a = json.loads(sat.pedir(base + "&hourly=precipitation&models=" + ",".join(MODELOS)))
    b = json.loads(sat.pedir(base + "&hourly=temperature_2m,cloud_cover"
                                    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m"))
    salida = {}
    for clave, x, y in zip(todos, a, b):
        h = x["hourly"]
        m = np.array([[np.nan if q is None else q for q in h[f"precipitation_{k}"]] for k in MODELOS], float)
        # la lluvia viene acumulada de la hora anterior: se corre para que h sea "de h a h+1"
        m = m[:, 1:180]  # siete dias y la noche del ultimo
        med, pr, _ = fuentes.comparar(m[:, :168])
        horas, prob = [round(float(v), 1) for v in med], [int(round(100 * float(v))) for v in pr]
        if clave in EN_RUTA:
            salida[clave] = dict(desde=h["time"][0], prob=prob[:60])
            continue
        dias = []
        temps = [round(v) if v is not None else None for v in y["hourly"]["temperature_2m"][:168]]
        for d in range(7):
            dias.append(dict(fecha=h["time"][d * 24][:10], **fuentes.dia(m, d, clave),
                             tmin=min(v for v in temps[d * 24:d * 24 + 24] if v is not None),
                             tmax=max(v for v in temps[d * 24:d * 24 + 24] if v is not None)))
        c = y["current"]
        salida[clave] = dict(
            desde=h["time"][0], dias=dias, horas=horas, prob=prob, ventanas=ventanas(horas, prob),
            temps=temps, nubes=y["hourly"]["cloud_cover"][:168],
            temp=c["temperature_2m"], sens=c["apparent_temperature"], hum=c["relative_humidity_2m"],
            viento=c["wind_speed_10m"],
            modelos={n: [None if np.isnan(t).any() else round(float(t.sum()), 1) for t in m[i, :168].reshape(7, 24)]
                     for i, n in enumerate(fuentes.MODELOS.values())})
    return salida


def cuanto(mm):
    return ("sin lluvia importante" if mm < 1 else "lluvia débil" if mm < 5 else "lluvia moderada" if mm < 15
            else "lluvia fuerte" if mm < 35 else "lluvia muy fuerte")


def reloj(ahora, mins):
    """Hora local redondeada a 10 minutos."""
    t = ahora.astimezone(EC) + timedelta(minutes=mins + 5)
    return f"{'la' if t.hour == 1 else 'las'} {t.hour or '00'}:{t.minute // 10}0"


GRADO = {1: "débil", 2: "moderada", 3: "fuerte", 4: "extrema"}


def mensaje(nombre, e, ahora, desde=None):
    """Situacion (tipo), titulo y texto en palabras simples para una ciudad. desde: hora en que empezo."""
    d, g = e.get("dura"), GRADO.get(e.get("grado"), "")
    tormenta = f"Tormenta {g}".strip()
    ray = f" Rayo más cercano: a {max(1, round(e['rayo_km']))} km." if e["rayos30"] else ""
    if e.get("resto"):
        return "nada", f"Sin tormenta en {nombre}", "Nubosidad residual, con posible llovizna."
    if e["eta"] == 0:
        ini = f"Desde {reloj(desde or ahora, 0)}"
        if e.get("clase") == "exterior":
            cerca = f" Rayo más cercano: a {round(e['rayo_km'])} km." if (e.get("rayo_km") or 999) <= 100 else ""
            if e.get("activa"):
                e["frase"] = f"La zona activa llegaría a {reloj(ahora, e['activa'])} aproximadamente. Antes, posible lluvia."
                return "aqui", f"{tormenta} en camino a {nombre}", e["frase"] + cerca
            e["frase"] = "Zona exterior de una tormenta, sin rayos cercanos."
            return "aqui", f"Posible lluvia en {nombre}", e["frase"] + cerca
        t = (f"{ini}. Aún no se puede estimar a qué hora termina." if e.get("brote") or not d
             else f"{ini}. Continuará al menos hasta {reloj(ahora, 120)}." if e.get("dura_min")
             else f"{ini} hasta {reloj(ahora, max(d, 20))} aproximadamente.")
        # el servidor usa estos datos para no repetir la misma frase cuando la tormenta cubre varias ciudades
        sin_fin = bool(e.get("brote") or not d)
        fin = None if sin_fin else ahora + timedelta(minutes=120 if e.get("dura_min") else max(d, 20))
        e.update(frase=t, ini=int((desde or ahora).timestamp()), fin=int(fin.timestamp()) if fin else None, abierto=bool(e.get("dura_min")) and not sin_fin)
        return "aqui", f"{tormenta} en {nombre}", t + ray
    if e["eta"] and e.get("clase") == "exterior":
        e["frase"] = f"La zona exterior de una tormenta llegaría a {reloj(ahora, e['eta'])} aproximadamente. Está a {e['dist']} km."
        return "viene", f"Posible lluvia en camino a {nombre}", e["frase"] + ray
    if e["eta"] and (e.get("activa") or 0) > e["eta"] + 15:
        e["frase"] = f"La lluvia empezaría a {reloj(ahora, e['eta'])} y la zona activa llegaría a {reloj(ahora, e['activa'])} aproximadamente."
        return "viene", f"{tormenta} en camino a {nombre}", e["frase"] + ray
    if e["eta"]:
        t = (f"Llegaría a {reloj(ahora, e['eta'])} y duraría hasta {reloj(ahora, e['eta'] + max(d, 20))} aproximadamente."
             if d and not e.get("brote") and not e.get("dura_min") else f"Llegaría a {reloj(ahora, e['eta'])} aproximadamente.")
        e["frase"] = f"{t} Está a {e['dist']} km."
        return "viene", f"{tormenta} en camino a {nombre}", e["frase"] + ray
    if e["nivel"] == 3:
        return "aqui", f"Actividad eléctrica cerca de {nombre}", f"Rayo más cercano: {e['rayo_km']:.0f} km."
    if e["nivel"] == 1:
        return "nada", f"Sin tormenta en {nombre}", f"Tormenta a {e['dist']} km al {e['donde']}, sin trayectoria hacia la ciudad."
    return "nada", f"Sin tormenta en {nombre}", "Sin actividad en 120 km."


def contar_rayos(previo, rayos, desde, ahora):
    """Rayos a menos de 30 km de cada ciudad, en tramos de 10 minutos, durante 24 horas."""
    limite = int(ahora.timestamp() // 600) - 144
    hist = {k: {b: n for b, n in ((previo or {}).get("rayos_hist") or {}).get(k, {}).items() if int(b) >= limite} for k in LUGARES}
    nuevos = rayos[rayos[:, 0] < (ahora - desde).total_seconds() / 60]
    for k, (_, la, lo) in LUGARES.items():
        cerca = nuevos[np.hypot((nuevos[:, 1] - la) * 110.6, (nuevos[:, 2] - lo) * 111.1) <= 30]
        for m in cerca[:, 0]:
            b = str(int((ahora.timestamp() - m * 60) // 600))
            hist[k][b] = hist[k].get(b, 0) + 1
    # desde cuando hay conteo, para no llamar "24 horas" a menos tiempo
    ini = (previo or {}).get("rayos_inicio")
    ini = max(datetime.fromisoformat(ini), ahora - timedelta(hours=24)) if ini else desde
    ini, antes = ini.isoformat(timespec="seconds"), (previo or {}).get("rayos_hist") or {}
    nuevas = {k: q for k, q in ((previo or {}).get("rayos_desde") or {}).items() if q > ini}
    if antes:
        nuevas.update({k: desde.isoformat(timespec="seconds") for k in LUGARES if k not in antes})
    return hist, ini, nuevas


def detalle(campo, la, lo):
    """Los cinco detalles de la nube (ajuste.campos) sobre un lugar, o None si no se pudieron leer."""
    if campo is None:
        return None
    c, f = (float(q) for q in a_pixel(la, lo))
    x = np.array([ndi.map_coordinates(q, [[f], [c]], order=1, mode="nearest")[0] for q in campo])
    return None if np.isnan(x).any() else x


def lluvia_ahora(k, la, lo, ahora, tope, r15, r30, futuras, pron, corre, empuje, nube=None):
    """Lectura que se guarda con cada respuesta, y probabilidad y milimetros por hora de ahora a 60 minutos."""
    p = (pron or {}).get(k)
    base = datetime.fromisoformat(p["desde"]).replace(tzinfo=EC) if p else ahora
    pm = [(p["prob"][min(int((ahora - base).total_seconds() / 3600 + i / 6), len(p["prob"]) - 1)] / 100 if p else 0.09) for i in range(7)]
    z = dict(tope=round(tope, 1), r15=int(r15), r30=int(r30), pm=round(pm[0], 2))
    if nube is not None:
        z["nube"] = [round(float(q), 1) for q in nube]
    if not futuras:
        return z, None, None
    c, f = a_pixel(la, lo)
    ci, fi = int(round(float(c) * sat.DETALLE + 0.5)), int(round(float(f) * sat.DETALLE + 0.5))
    topes = [tope] + [float(np.mean(im[max(0, fi - 3):fi + 3, max(0, ci - 3):ci + 3])) for im in futuras]
    return z, ajuste.proxima_hora(topes, r15, r30, pm, corre, empuje, nube), [float(mm_hora(t)) for t in topes]


def frase_hora(p, ahora, ya=None):
    """Resumen de la proxima hora a partir de las 7 probabilidades. Solo da horas si el cambio es claro.

    ya: quien dice que en este momento llueve. Entonces no se habla de si puede llover, sino de cuanto seguiria."""
    p = [round(float(q), 2) for q in p]  # las mismas cifras que se muestran: 49,7 % se ve como 50 %
    U, mx = ajuste.LLUEVE, max(p)
    s, es = [q >= U for q in p], "probable" if mx >= 0.5 else "posible"  # con menos de 50 % no se dice "probable"
    en = lambda i: f"{(ahora + timedelta(minutes=10 * i)).astimezone(EC):%H:%M}"
    if ya:
        fin = next((i for i in range(1, 7) if not any(s[i:])), None)
        sigue = ("El satélite no la detecta con claridad, pero vale más lo que se observa en la ciudad." if not any(s) else "Seguiría durante toda la hora." if fin is None
                 else f"Terminaría cerca de las {en(fin)}." if p[-1] < U / 2 else f"Bajaría desde las {en(fin)}.")
        return f"Ya llueve, {ya}. {sigue}"
    if not any(s):
        return "Lluvia poco probable en la próxima hora." if mx < U / 2 else "Puede llover en la próxima hora, aunque lo más probable es que no."
    if s[0]:
        fin = next((i for i in range(1, 7) if not any(s[i:])), None)
        return (f"Lluvia {es} durante toda la hora." if fin is None
                else f"Lluvia {es} ahora. Terminaría cerca de las {en(fin)}." if p[-1] < U / 2
                else f"Lluvia {es} ahora, y menos desde las {en(fin)}.")
    i = s.index(True)
    return f"La lluvia empezaría cerca de las {en(i)}." if p[0] < U / 2 and mx >= 0.5 else f"Lluvia {es} desde las {en(i)}."


def ya_moja(t):
    """Quita de la frase lo que solo vale antes de que llueva: cuando empezaria la lluvia y como estaria antes de la zona activa."""
    return re.sub(r"La lluvia empezaría a las? \d+:\d+ y la", "La", t).replace(" Antes, posible lluvia.", "")


def rematar(e, n, o, gente, ahora):
    """Ultimo paso: junta la tormenta, la probabilidad y lo observado en tierra para que titulo, texto y cifras digan lo mismo."""
    pm, hace = max(e["h60"]) if e.get("h60") else None, (ahora - datetime.fromisoformat(o["hora"])).total_seconds() / 60 if o else 999
    e["llueve"] = None
    if o and o["lluvia"] and hace <= (25 if o.get("fuente") else 50):
        e["llueve"] = dict(de=o.get("fuente") or "aeropuerto", hora=o["hora"], fuerte=o["lluvia"] == 3)
    elif gente["si"] >= (1 if e["tipo"] == "aqui" else 2) and gente["si"] * 2 > gente["n"]:
        e["llueve"] = dict(de="gente", n=gente["si"], fuerte=gente["fuerte"] * 2 >= gente["n"])
    if e["llueve"]:
        q = e["llueve"]
        quien = (f"según {q['n']} persona{'s' if q['n'] > 1 else ''}" if q["de"] == "gente" else f"según la estación del INAMHI, {datetime.fromisoformat(q['hora']).astimezone(EC):%H:%M}" if q["de"] == "INAMHI"
                 else f"según el aeropuerto, {datetime.fromisoformat(q['hora']).astimezone(EC):%H:%M}")
        como = "Llueve fuerte" if q["fuerte"] else "Llueve"
        if e.get("h60"):
            e["frase60"] = frase_hora([x / 100 for x in e["h60"]], ahora, quien)
        if e["tipo"] == "nada":
            e.update(titulo=f"{como} en {n}", texto=f"Lluvia {quien}. Sin tormenta sobre la ciudad.")
        elif e.get("clase") == "exterior" and not (e["tipo"] == "aqui" and e.get("activa")):
            e.update(titulo=f"{como} en {n}", texto=f"Lluvia {quien}. {e['texto']}")
        else:
            e.update({q: ya_moja(e[q]) for q in ("texto", "frase") if e.get(q)})
            e["texto"] = f"Ya llueve, {quien}. {e['texto']}"
        if e.get("frase"):
            e["frase"] = f"Ya llueve. {e['frase']}"
    elif e["tipo"] == "nada" and pm is not None and pm >= 100 * ajuste.LLUEVE and (e.get("revision") or {}).get("decision") != "no_llueve":
        e.update(titulo=f"{'Lluvia probable' if pm >= 50 else 'Posible lluvia'} en {n}", texto="Lluvia de nubes bajas o de los bordes de una tormenta cercana, sin tormenta sobre la ciudad.")
    elif e.get("clase") == "exterior" and e["tipo"] != "nada" and pm is not None:
        # solo el borde de la tormenta cubre la ciudad o va hacia ella: lo que se dice depende de la probabilidad, igual que en las demas
        if e["tipo"] == "aqui" and e.get("activa"):
            antes = "lluvia probable" if e["h60"][0] >= 50 else "posible lluvia" if e["h60"][0] >= 100 * ajuste.LLUEVE else "poca probabilidad de lluvia"
            e.update({q: e[q].replace("Antes, posible lluvia.", f"Antes, {antes}.") for q in ("texto", "frase") if e.get(q)})
        elif pm >= 100 * ajuste.LLUEVE:
            e["titulo"] = f"{'Lluvia probable' if pm >= 50 else 'Posible lluvia'} en {n}"
        else:
            e.update(titulo=f"Nube de tormenta {'sobre' if e['tipo'] == 'aqui' else 'en camino a'} {n}", texto=f"Por ahora con poca probabilidad de lluvia. {e['texto']}")
    elif e["tipo"] == "viene" and e.get("h60") and e["h60"][0] >= 50 and e.get("clase") != "exterior":
        # el centro no ha llegado, pero los bordes ya mojan: asi la hora de llegada no contradice la probabilidad de ahora
        e.update({q: "Ya puede estar lloviendo. " + ya_moja(e[q]).replace("Llegaría a", "El centro de la tormenta llegaría a", 1) for q in ("texto", "frase") if e.get(q)})
    elif e["tipo"] == "aqui" and e.get("eta") == 0 and pm is not None and not importancia(e) and not e["rayos15"] and not e.get("activa") and e.get("clase") != "exterior":
        # la nube esta encima, pero nada indica que moje: se dice asi y no "tormenta en la ciudad"
        e.update(titulo=f"Nube de tormenta sobre {n}", texto=f"Por ahora con poca probabilidad de lluvia. {e['texto']}")


def confirmar(e, k, n, gente, filas, conf, ahora):
    """Lluvia fuerte que se avisa por lo que dice la gente: cinco personas, o el dueño si hay una tormenta encima."""
    n3 = ajuste.confirmada(filas, k, ahora.timestamp(), conf)
    if n3 and e["nivel"] < 2 and e["tope"] < -5:
        # cinco personas y el satelite no la detecta. Con cielo despejado no se acepta
        e.update(confirma=n3, grado=3, titulo=f"Lluvia fuerte en {n}", texto=f"Confirmada por {n3} personas. El satélite todavía no detecta una tormenta.")
    elif e["nivel"] >= 2 and e["tipo"] == "aqui" and e.get("eta") == 0 and ajuste.del_dueno(filas, k, ahora.timestamp()):
        # con la tormenta encima basta el reporte del dueño: el 31 de diciembre de 2026 llovio fuerte en Santa Rosa con 8 % calculado
        if not e.get("llueve"):
            e.update(llueve=dict(de="gente", n=max(1, gente["si"]), fuerte=True), texto=f"Lluvia reportada en la ciudad. {e['texto']}")
            if e.get("frase"):
                e["frase"] = f"Ya llueve. {e['frase']}"
        e["segura"] = True  # se avisa como una tormenta fuerte: una vez por tormenta, y tambien a quien pidio solo las fuertes
        if e["grado"] < 3:  # si ya se anunciaba una tormenta fuerte, ese titulo dice mas
            e["titulo"] = f"Llueve fuerte en {n}"


def analizar(ahora, con_pronostico=None, previo=None, filas=(), ia=None):
    lista = sat.lista_infrarrojo(ahora, 65)[-5:]
    if not lista:
        raise RuntimeError("no hay imagenes recientes del satelite")
    with ThreadPoolExecutor(6) as ex:
        otras = ex.submit(sat.leer_bandas, lista[-1][0])
        leidas = list(ex.map(lambda x: sat.leer_infrarrojo(x[1], x[2]), lista))
        otras = otras.result()
    if not otras:
        FALLAS.append("bandas")
    imgs = [(x[0], r[0]) for x, r in zip(lista, leidas) if r[1] < 0.02]
    finas = {x[0]: r[2] for x, r in zip(lista, leidas) if r[1] < 0.02}
    if not imgs:
        raise RuntimeError("las imagenes recientes llegaron incompletas")
    # se leen los rayos desde la ultima revision, para que el conteo del dia no tenga huecos ni repetidos
    antes = (previo or {}).get("rayos_hasta")
    desde = max(datetime.fromisoformat(antes), ahora - timedelta(minutes=60)) if antes else ahora - timedelta(minutes=60)
    todos, ok, total = sat.leer_rayos(min(desde, ahora - timedelta(minutes=12)), ahora)
    rayos = todos[todos[:, 0] <= 12]
    sts = tormentas(imgs, rayos)
    adv, adv_ok, aer = otras_fuentes(ahora, previo)
    # el barrido dura 10 min y pasa por Ecuador hacia la mitad
    edad = max(0, (ahora - imgs[-1][0]).total_seconds() / 60 - 5)
    ve, vn = flujo(imgs)
    local = imgs[-1][0].astimezone(EC)
    futuras = proyectar(imgs, finas[imgs[-1][0]], ve, vn, local.hour + local.minute / 60)
    campo = ajuste.campos(imgs[-1][1], *otras) if otras and imgs[-1][0] == lista[-1][0] else None
    nubes = {k: detalle(campo, la, lo) for k, (_, la, lo) in {**LUGARES, **EN_RUTA}.items()}
    ap = ajuste.aprender(filas, LUGARES)
    lugares, empujes, gentes = {}, {}, {}
    for k, (n, la, lo) in LUGARES.items():
        e = evaluar(sts, imgs[-1][1], rayos, la, lo, edad, ok > 0.6 * max(total, 1))
        s = sts[e["tormenta"]] if "tormenta" in e else None
        # nube chica que crece de golpe: su velocidad y su final no son confiables
        e["brote"] = bool(s and s["crece"] and s["crece"] > 2 and s["area"] < 1500)
        # lo que se observa en tierra manda sobre lo que se estima desde la nube
        o = propia(aer, k)
        if o and o["lluvia"] <= 1 and (ahora - datetime.fromisoformat(o["hora"])).total_seconds() < 3000:
            e["mmh"] = min(e["mmh"], 2.0)
        e["nombre"], e["lat"], e["lon"] = n, la, lo
        inicio = (((previo or {}).get("avisos") or {}).get(k) or {}).get("desde")
        e["tipo"], e["titulo"], e["texto"] = mensaje(n, e, ahora, inicio and datetime.fromisoformat(inicio))
        # la observacion oficial de este momento cuenta desde ya, no en la siguiente revision
        viva = [dict(lugar=k, origen="aeropuerto", quien="inamhi" if o.get("fuente") else "aeropuerto", t=datetime.fromisoformat(o["hora"]).timestamp(), v=int(o["lluvia"] > 0 and o["texto"] not in fuentes.CERCA), cerca=o["texto"] in fuentes.CERCA, z=None)] if o else []
        empujes[k], gentes[k] = ajuste.recientes([*filas, *viva], k, ahora.timestamp(), ap["conf"])
        e["z"], p60, _ = lluvia_ahora(k, la, lo, ahora, e["tope"], e["rayos15"], e["rayos30"], futuras, con_pronostico, ap["corre"][k], 0.0, nubes[k])
        e["h60"] = [int(round(100 * q)) for q in p60] if p60 else None
        lugares[k] = e
    # si la gente no coincide con el satelite, la IA revisa todas las fuentes y decide
    revisiones = revisor.revisar_reportes(ia, lugares, filas, gentes, ap["conf"], ahora, (previo or {}).get("revisiones") or {}, adv)
    for k, (n, la, lo) in LUGARES.items():
        e, o, empuje, gente, rev = lugares[k], propia(aer, k), empujes[k], gentes[k], revisiones.get(k)
        if rev:
            empuje = revisor.empuje(rev, empuje)
        _, p60, mm60 = lluvia_ahora(k, la, lo, ahora, e["tope"], e["rayos15"], e["rayos30"], futuras, con_pronostico, ap["corre"][k], empuje, nubes[k])
        if p60:
            if e["rayos15"] == 0:
                mm60 = [min(v, 6.0) for v in mm60]
            fuerte = gente["n"] >= 1 and gente["fuerte"] * 2 >= gente["n"]
            if e.get("clase") == "exterior" and e["tipo"] == "aqui" and not fuerte:
                mm60 = [min(v, 2.4) if not e.get("activa") or i * 10 < e["activa"] else v for i, v in enumerate(mm60)]
            if gente["n"] >= 2 and gente["fuerte"] * 2 >= gente["n"]:
                mm60 = [max(v, 10.0) if i < 3 else v for i, v in enumerate(mm60)]
                e["mmh"] = max(e["mmh"], 10.0) if e["tipo"] == "aqui" else e["mmh"]
            elif o and o["lluvia"] <= 1 and (ahora - datetime.fromisoformat(o["hora"])).total_seconds() < 3000:
                mm60 = [min(v, 2.0) if i < 3 else v for i, v in enumerate(mm60)]
            elif o and o.get("mm"):  # la estacion mide la lluvia: vale mas que la estimada desde la nube
                mm60 = [o["mm"] if i < 2 else max(v, o["mm"] / 2) if i < 4 else v for i, v in enumerate(mm60)]
                e["mmh"] = o["mm"]
            e.update(h60=[int(round(100 * q)) for q in p60], mm60=[round(v, 1) for v in mm60], frase60=frase_hora(p60, ahora))
            # sin revision de la IA queda la regla fija: la gente o el aeropuerto dicen que no llueve y no hay rayos
            if not rev and e["tipo"] == "aqui" and empuje <= -1.8 and e["rayos15"] == 0 and p60[0] < 0.15:
                e.update(nivel=1, tipo="nada", mmh=0.0, titulo=f"Sin lluvia en {n}",
                         texto="Hay nube de tormenta, pero " + (f"{gente['n'] - gente['si']} personas reportan que no llueve." if gente["n"] - gente["si"] >= 2 else "en la ciudad no se observa lluvia."))
        else:
            e.pop("h60", None)
        if rev:
            revisor.aplicar(e, rev, n)
        if e["tipo"] == "nada":
            e["grado"] = 0
        elif gente["n"] >= 2 and gente["fuerte"] * 2 > gente["n"] and e["grado"] < 3:
            e["grado"] = 3
            e["tipo"], e["titulo"], e["texto"] = mensaje(n, e, ahora, datetime.fromtimestamp(e["ini"], timezone.utc) if e.get("ini") else None)
        rematar(e, n, o, gente, ahora)
        confirmar(e, k, n, gente, filas, ap["conf"], ahora)
    ruta = {}
    for k, (n, la, lo) in EN_RUTA.items():
        c, f = (int(round(float(v))) for v in a_pixel(la, lo))
        km = np.hypot((rayos[:, 1] - la) * 110.6, (rayos[:, 2] - lo) * 111.1)
        _, p60, _ = lluvia_ahora(k, la, lo, ahora, float(imgs[-1][1][f - 1:f + 2, c - 1:c + 2].mean()), (km <= 15).sum(), (km <= 30).sum(), futuras, con_pronostico, 0.0, 0.0, nubes[k])
        ruta[k] = dict((con_pronostico or {}).get(k) or {}, h60=[int(round(100 * q)) for q in p60] if p60 else None)
    hist, ini, nuevas = contar_rayos(previo, todos, desde, ahora)
    estado = dict(
        formato=FORMATO, flujo=[np.clip(np.round(q), -120, 120).astype(int).ravel().tolist() for q in (ve, vn)],
        hora=ahora.isoformat(timespec="seconds"), imagen=imgs[-1][0].isoformat(),
        zona=[sat.SUR, sat.OESTE, sat.NORTE, sat.ESTE], lugares=lugares, rayos_ok=ok > 0.6 * max(total, 1),
        tormentas=[{q: (round(v, 2) if isinstance(v, float) else v) for q, v in s.items()
                    if q not in ("m", "dist", "nucleo")} for s in sts],
        rayos=[[round(float(a), 1), round(float(b), 3), round(float(c), 3)]
               for a, b, c in rayos[np.lexsort((rayos[:, 0], lejos_de_todo(rayos)))][:500]], revisiones=revisiones,
        pronostico={k: p for k, p in con_pronostico.items() if k in LUGARES} if con_pronostico else None, ruta=ruta,
        inamhi=adv, inamhi_ok=adv_ok, aeropuertos=aer, ajuste={q: ap[q] for q in ("activo", "n", "dias", "gente")},
        rayos_hist=hist, rayos_inicio=ini, rayos_desde=nuevas, rayos_hasta=ahora.isoformat(timespec="seconds"))
    return estado, finas, futuras


def propia(aer, k):
    """La observacion oficial de la misma ciudad, no la de una estacion vecina."""
    o = aer.get(k)
    return o if o and not o.get("de") else None


def lejos_de_todo(rayos):
    """Falso si el rayo cayo a menos de 120 km de alguna ciudad: esos van primero en la lista que recibe la app."""
    if not len(rayos):
        return np.zeros(0, bool)
    c = np.array([(la, lo) for _, la, lo in LUGARES.values()])
    return np.hypot((rayos[:, 1:2] - c[:, 0]) * 110.6, (rayos[:, 2:3] - c[:, 1]) * 111.1).min(1) > 120


def otras_fuentes(ahora, previo):
    """INAMHI (advertencias y estaciones) y aeropuertos. Si una no responde se conserva lo ultimo que siga vigente."""
    previo = previo or {}
    try:
        adv, adv_ok = fuentes.inamhi(ahora, LUGARES), True
    except Exception as e:
        falla("inamhi", e)
        adv_ok = False
        adv = {k: a for k, a in (previo.get("inamhi") or {}).items() if datetime.fromisoformat(a["fin"]) > ahora}
    try:
        aer = fuentes.aeropuertos(ahora)
    except Exception as e:
        falla("aeropuertos", e)
        aer = {}
    est = fuentes.estaciones_inamhi(ahora)
    FALLAS.extend(k for k in fuentes.EST_INAMHI if k not in est)
    return adv, adv_ok, {**est, **aer}


def codigo(f):
    """Dos matrices de km/h (-120 a 120) como texto corto."""
    return base64.b64encode(np.array(f, np.int8).tobytes()).decode()


def final(nombre, m):
    """Aviso de cierre: distingue la tormenta que paso por la ciudad de la que nunca llego."""
    if not m.get("desde"):
        return dict(titulo=f"{nombre}: la tormenta no llegó", texto="Se debilitó o cambió de dirección. Se avisará si hay otra.")
    a, b = (datetime.fromisoformat(m[q]).astimezone(EC) for q in ("desde", "ultima"))
    d = round((b - a).total_seconds() / 600) * 10
    dura = "" if d < 20 else f" Duró {d} min." if d < 60 else f" Duró {d // 60} h{f' {d % 60} min' if d % 60 else ''}."
    # si solo paso la zona exterior no se habla de tormenta (los registros anteriores a este dato si lo eran)
    que = "tormenta" if m.get("encima", True) else "lluvia"
    return dict(titulo=f"Terminó la {que} en {nombre}", texto=f"Sin actividad desde las {b:%H:%M}.{dura} Puede quedar llovizna.")


AVISA = 40         # % de lluvia en la proxima hora desde el que se avisa una tormenta debil o moderada
FUERTE = 35        # el mismo limite para las fuertes y extremas, que rara vez llegan sin lluvia
SIN_TORMENTA = 60  # % desde el que se avisa la lluvia aunque el satelite no vea tormenta
PAUSA = {1: 180, 2: 90}  # minutos sin repetir en la misma ciudad, segun la importancia


def importancia(e):
    """0 no se avisa, 1 tormenta con lluvia probable, 2 tormenta fuerte o extrema.

    Con 5 940 observaciones de ocho aeropuertos, una tormenta debil o moderada dejo lluvia en una de cada tres ocasiones;
    una fuerte, en seis de cada diez, y una extrema, en nueve. Por eso las dos primeras necesitan ademas la probabilidad."""
    pm = max(e["h60"]) if e.get("h60") else None
    if e.get("confirma") or e.get("segura") or ((e.get("llueve") or {}).get("fuerte") and e["llueve"]["de"] != "gente"):
        return 2
    if e["nivel"] < 2:  # si la revision concluyo que no llueve, el titulo lo dice y no se avisa
        return int(pm is not None and pm >= SIN_TORMENTA and not e.get("titulo", "").startswith("Sin "))
    if (e.get("eta") or 0) > 60 and not e["rayos15"]:
        return 0  # falta mas de una hora: todavia puede cambiar de rumbo o deshacerse
    if not (pm is None or pm >= AVISA or e["rayos15"] or (e.get("grado", 0) >= 3 and pm >= FUERTE)):
        return 0
    return 2 if e.get("grado", 0) >= 3 else 1


def decidir_avisos(estado, previo, ahora):
    """Que avisos salen ahora: uno por tormenta y ciudad. Solo se repite si sube de nivel, o si la lluvia deja de ser
    probable durante media hora y vuelve a serlo (el 28 de diciembre, Santa Rosa tuvo dos lluvias con la misma nube).

    Una tormenta debil o moderada a mas de 30 minutos tiene que verse en dos imagenes seguidas: muchas se desmentian diez
    minutos despues. Si es fuerte, si ya esta encima o si esta por llegar se avisa al momento: el 28 de diciembre de 2026,
    esperar habria hecho llegar el aviso de Machala con la lluvia fuerte ya empezada."""
    mem = dict((previo or {}).get("avisos") or {})
    envios, iso = [], ahora.isoformat(timespec="seconds")
    for k, e in estado["lugares"].items():
        m = {"nivel": 0, "hora": None, "calma": 0, **(mem.get(k) or {})}
        hace = 1e9 if not m["hora"] else (ahora - datetime.fromisoformat(m["hora"])).total_seconds() / 60
        imp = e["avisa"] = importancia(e)
        antes = m.get("imp", 2 if m["nivel"] >= 3 else 1 if m["nivel"] else 0)
        # la tormenta: cuando empezo y cuando termino
        if e["nivel"] >= 2:
            m["quieta"] = 0
            if e.get("eta") == 0:
                m.update(encima=m.get("encima", False) or e.get("clase") != "exterior", desde=m.get("desde") or iso, ultima=iso)
        else:
            m["quieta"] = m.get("quieta", 0) + 1
            if m["quieta"] >= 3:  # tres lecturas seguidas (media hora) sin tormenta: termino. Se avisa solo a quien lo pidio
                if m.get("avisada", m["nivel"] > 0):
                    envios.append(dict(tipo="fin", lugar=k, nombre=LUGARES[k][0], imp=antes, **final(LUGARES[k][0], m)))
                m = {q: v for q, v in m.items() if q not in ("desde", "ultima", "encima")} | {"avisada": False}
        # el aviso
        if imp:
            m.update(calma=0, vistas=m.get("vistas", 0) + 1)
            if not m["nivel"]:
                firme = imp == 2 or e.get("eta") is None or e["eta"] <= 30 or m["vistas"] >= 2
                sale = firme and (imp > antes or hace >= PAUSA[imp])
            else:
                sale = imp > antes
            if sale:
                if not e.get("confirma"):  # esa lluvia tiene su propio aviso, que no le llega a quien la reporto
                    envios.append(dict(tipo="tormenta", lugar=k, nivel=imp + 1, imp=imp))
                m.update(nivel=imp + 1, hora=iso, imp=imp, avisada=True)
        else:
            m.update(calma=m["calma"] + 1, vistas=0)
            if m["calma"] >= 3:
                m["nivel"] = 0
        # para medir los aciertos cuenta solo lo que de verdad se aviso
        if e.get("z"):
            e["z"]["av"] = int(bool(imp) and m["nivel"] >= 2)
        mem[k] = m
    otros, local = dict((previo or {}).get("otros") or {}), ahora.astimezone(EC)
    lejos = lambda q, mins: not q or (ahora - datetime.fromisoformat(q)).total_seconds() >= mins * 60
    for k, e in estado["lugares"].items():
        q = dict(otros.get(k) or {})
        if e.get("confirma") and lejos(q.get("gente"), 180):
            q["gente"] = iso
            envios.append(dict(tipo="gente", lugar=k, nivel=3, titulo=e["titulo"], texto=e["texto"]))
        if e.get("rayos30") and e["rayo_km"] <= 5 and lejos(q.get("rayo"), 180):
            q["rayo"] = iso
            envios.append(dict(tipo="rayo", lugar=k, nivel=2, km=e["rayo_km"], titulo=f"Rayo a {max(1, round(e['rayo_km']))} km de {LUGARES[k][0]}",
                               texto="Registrado por satélite en los últimos minutos. Conviene quedarse bajo techo, lejos de árboles y estructuras metálicas."))
        # se pregunta como mucho una vez al dia, con la tormenta ya encima y si no hay una estacion oficial que lo diga
        de, o = mem[k].get("desde"), propia(estado.get("aeropuertos") or {}, k)
        if mem[k]["nivel"] and mem[k]["hora"] != iso and e.get("eta") == 0 and de and lejos(q.get("preg"), 1200) and not (o and not lejos(o["hora"], 90)):
            q["preg"] = iso
            envios.append(dict(tipo="pregunta", lugar=k, nivel=0, desde=int(datetime.fromisoformat(de).timestamp()),
                               titulo=f"¿Está lloviendo justo ahora en {LUGARES[k][0]}?", texto="Toca y responde. Nos ayuda a mejorar el pronóstico."))
        otros[k] = q
    estado["otros"] = otros
    vistas = dict((previo or {}).get("inamhi_avisadas") or {})
    for k, a in (estado.get("inamhi") or {}).items():
        clave = f"{a['fin']}|{a['nivel']}"
        if a["nivel"] >= 3 and vistas.get(k) != clave:  # las menores y moderadas salen casi a diario: se ven en la app
            f = lambda q: datetime.fromisoformat(q).astimezone(EC)
            envios.append(dict(tipo="inamhi", lugar=k, nivel=2, titulo=f"INAMHI: advertencia {a['grado'].lower()}",
                               texto=f"{a['evento']}. Vigente del {f(a['ini']):%d/%m %H:%M} al {f(a['fin']):%d/%m %H:%M}."))
        vistas[k] = clave
    estado["inamhi_avisadas"] = vistas
    inu = estado.get("inundacion") or {}
    av, mem_inu = inundacion.aviso(inu, (previo or {}).get("inunda_avisada"), ahora)
    if av:
        envios.append(av)
    estado["inunda_avisada"] = mem_inu
    # clases suspendidas y cortes de luz programados
    com = estado.get("comunicados") or {}
    nuevos_com, mem_com = comunicados.avisos(com, (previo or {}).get("com_avisados"), ahora)
    envios += nuevos_com
    # al empezar cada hora, lo de la noche va a quien acaba de salir de sus horas de silencio
    if (previo or {}).get("com_hora") not in (None, local.hour):
        envios += comunicados.pendientes((previo or {}).get("com_avisados"), ahora)
    estado["com_avisados"], estado["com_hora"] = mem_com, local.hour
    dia = (previo or {}).get("resumen")
    # sale a las 6, o a las 7 u 8 para quien tiene silencio hasta esa hora
    if estado.get("pronostico") and local.hour in (6, 7, 8) and dia != f"{local:%Y-%m-%d %H}":
        dia = f"{local:%Y-%m-%d %H}"
        hoy = dia[:10]
        for k, p in estado["pronostico"].items():
            d = next((x for x in p["dias"] if x["fecha"] == hoy), None)
            if d:
                tr = [f"de {x['ini'] % 24}:00 a {x['fin'] % 24}:00" for x in p["ventanas"] if x["ini"] < 24]
                titulo = f"Hoy en {LUGARES[k][0]}: " + (cuanto(d["med"]) if d.get("prob") is None else f"{d['prob']} % de lluvia")
                envios.append(dict(tipo="resumen", lugar=k, nivel=0, titulo=titulo,
                                   texto=(f"Más probable {' y '.join(tr)}, {d['med']:.0f} mm." if tr and d["med"] >= 1 else "No se espera una lluvia importante.")
                                   + (f" De noche, {d['noche']} %." if d.get("noche") is not None else "")))
                ri = next((x for x in inu.get("dias") or [] if x["fecha"] == hoy), None) if k == "machala" else None
                if ri and ri["nivel"] >= 2:
                    envios[-1]["texto"] += f" Riesgo {inundacion.NOMBRES[ri['nivel']].lower()} de inundación."
                # en Machala, el resumen completo: lluvia, marea, calles, clases y luz
                if k == "machala" and (estado.get("hoy") or {}).get("fecha") == hoy:
                    envios[-1]["texto"] = estado["hoy"]["texto"]
    estado["avisos"], estado["resumen"] = mem, dia
    return envios


def para(u, envios, hora, mem=None, ahora=None):
    """Avisos que le tocan a una persona segun sus ciudades, opciones y horas de silencio.

    En la ciudad donde vive recibe toda tormenta con lluvia probable; en las demas, solo las fuertes, y no si en la ultima
    hora ya le llego un aviso, que nombra todas sus ciudades con tormenta."""
    suyos, s = set(u.get("lugares") or [u.get("lugar")]), u.get("silencio")
    casa = u.get("casa") or (u.get("lugares") or [u.get("lugar")])[0]
    callado = bool(s) and (s[0] <= hora < s[1] if s[0] < s[1] else hora >= s[0] or hora < s[1])
    minimo = 2 if callado or u.get("minimo", 2) == 3 else 1
    pide = lambda k: minimo if k == casa else 2

    def avisado(k, mins):
        """Si a esta persona ya le llego el aviso de tormenta de esa ciudad hace menos de esos minutos (sin contar los de ahora)."""
        m = (mem or {}).get(k) or {}
        return bool(ahora and m.get("hora")) and m.get("imp", 2) >= pide(k) and 0 < (ahora - datetime.fromisoformat(m["hora"])).total_seconds() < mins * 60
    mios = [e for e in envios if e["lugar"] in suyos]
    hay = lambda t, *c: any(e["tipo"] == t and all(q(e) for q in c) for e in mios)
    l = []
    if hay("tormenta", lambda e: e["imp"] >= pide(e["lugar"]),
           lambda e: e["lugar"] == casa or not any(avisado(k, 60) for k in suyos - {e["lugar"]})):
        l.append("tormenta")
    if hay("inamhi"):
        l.append("inamhi")
    if hay("inunda", lambda e: e["nivel"] >= (3 if callado else 2)):  # "solo tormentas fuertes" no lo filtra: es otra escala
        l.append("inunda")
    for t in ("clases", "luz"):
        # lo que llego durante el silencio se manda cuando termina
        if u.get(t, True) and not callado and (hay(t, lambda e: "repite" not in e) or (s and s[1] == hora and hay(t, lambda e: "repite" in e and (s[0] <= e["repite"] < s[1] if s[0] < s[1] else e["repite"] >= s[0] or e["repite"] < s[1])))):
            l.append(t)
    if u.get("resumen") and hora == min(max(s[1] if s else 6, 6), 8) and hay("resumen"):
        l.append("resumen")
    if callado:
        return l
    if u.get("fin") and "tormenta" not in l and hay("fin", lambda e: e["imp"] >= pide(e["lugar"])):
        l.append("fin")
    # el aviso de tormenta ya dice a cuantos km cayo: el de rayo queda para quien no lo recibio
    if u.get("rayo", True) and "tormenta" not in l and hay("rayo", lambda e: e["lugar"] == casa and not avisado(casa, 180)):
        l.append("rayo")
    if "tormenta" not in l and hay("gente"):
        l.append("gente")
    if u.get("preguntas", True) and not l and any(e["tipo"] == "pregunta" and e["lugar"] == casa for e in envios):
        l.append("pregunta")
    return l


def calibracion(previo, ahora):
    """La correccion de las probabilidades del dia y de la noche: se vuelve a calcular una vez por semana, y mientras tanto se conserva."""
    c, l = (previo or {}).get("calibrado"), ahora.astimezone(EC)
    semana = "%d-%02d" % l.isocalendar()[:2]
    if (c or {}).get("semana") != semana and l.hour >= 3:
        try:
            c = dict(calibrar.calibrar(api("/api/vigia/verdad") or [], LUGARES), semana=semana, hecho=ahora.isoformat(timespec="seconds"))
        except Exception as e:
            falla("calibrar", e)
    for q in "dn":
        fuentes.CORRE[q] = ((c or {}).get(q) or {}).get("corre") or {}
    return c


def revisar():
    ahora = datetime.now(timezone.utc)
    FALLAS.clear()
    if os.environ.get("RESPALDO"):  # fallo la ultima version y esta corriendo la anterior
        FALLAS.append("version")
    previo = api("/api/vigia/estado")
    if previo and previo.get("imagen") and previo.get("formato") == FORMATO:
        ult = sat.lista_infrarrojo(ahora, 35)
        if ult and ult[-1][0].isoformat() == previo["imagen"]:
            print("sin imagen nueva"); return
    pron, hp = (previo or {}).get("pronostico"), (previo or {}).get("hora_pron")
    calib = calibracion(previo, ahora)
    if pron:
        pron = {**pron, **{k: {q: v for q, v in p.items() if q != "h60"} for k, p in (previo.get("ruta") or {}).items()}}
    if (previo or {}).get("formato") != FORMATO:
        pron = None
    if not pron or not hp or (ahora - datetime.fromisoformat(hp)).total_seconds() > 1800:
        try:
            pron, hp = pronostico(), ahora.isoformat(timespec="seconds")
        except Exception as e:
            falla("pronostico", e)
    try:
        filas = api("/api/vigia/reportes") or []
    except Exception as e:
        print("reportes no disponibles:", repr(e))
        filas = []
    estado, finas, futuras = analizar(ahora, pron, previo, filas, api)
    # lo que observan los aeropuertos y las estaciones se guarda junto con lo que veia el satelite: con eso la estimacion se corrige sola
    antes = lambda k: ((((previo or {}).get("lugares") or {}).get(k) or {}).get("z") or {}).get("av", 0)
    vistas = [dict(lugar=k, t=int(datetime.fromisoformat(a["hora"]).timestamp()), v=0 if a["texto"] == "Tormenta eléctrica" else (0, 1, 1, 2)[a["lluvia"]],
                   quien="inamhi" if a.get("fuente") else "aeropuerto", z=dict(estado["lugares"][k]["z"], av=antes(k), **({"cerca": 1} if a["texto"] in fuentes.CERCA else {})))
              for k, a in estado["aeropuertos"].items() if not a.get("de") and (ahora - datetime.fromisoformat(a["hora"])).total_seconds() < (1500 if a.get("fuente") else 960)]
    if vistas:
        try:
            api("/api/vigia/observar", vistas)
        except Exception as e:
            print("no se guardo la observacion:", repr(e))
    # lo que anuncia cada fuente se anota antes de que empiece el dia y antes de la noche
    toca, estado["marcado"] = marcador.toca(ahora), (previo or {}).get("marcado")
    if pron and toca and estado["marcado"] != " ".join(toca):
        try:
            api("/api/vigia/marcar", marcador.anotar(LUGARES, pron, ahora))
            estado["marcado"] = " ".join(toca)
        except Exception as e:
            falla("marcador", e)
    estado["hora_pron"], estado["fallas"], estado["calibrado"] = hp, sorted(set(FALLAS)), calib
    estado["aciertos"] = ajuste.aciertos(filas)
    # ultima señal de lluvia en Machala: sin ella, una sola foto de calle inundada no basta
    m = estado["lugares"]["machala"]
    estado["mojada"] = int(ahora.timestamp()) if m["tope"] < -20 or m["rayos30"] or (m.get("h60") or [0])[0] >= 20 or any(f["lugar"] == "machala" and f["v"] and f["t"] > ahora.timestamp() - 2400 for f in filas) else (previo or {}).get("mojada", 0)
    estado["inundacion"] = inundacion.actualizar(ahora, (previo or {}).get("inundacion"), api, ahora.timestamp() - estado["mojada"] < 6 * 3600)
    # las consultas a Google se reparten: si en esta vuelta ya se leyeron las redes, los comunicados esperan a la siguiente
    ya = (previo or {}).get("inundacion") or {}
    estado["comunicados"] = comunicados.actualizar(ahora, (previo or {}).get("comunicados"), api, ahora.timestamp() - estado["mojada"] < 12 * 3600,
                                                   libre=all(ya.get(h) == estado["inundacion"].get(h) for h in ("h_redes", "h_noticias")))
    try:
        estado["hoy"] = resumen.actualizar(estado, ahora)
    except Exception as e:
        print("resumen no disponible:", repr(e))
    envios = decidir_avisos(estado, previo, ahora)
    # si cambia la zona del mapa, los cuadros anteriores ya no calzan
    tienen = set((previo or {}).get("cuadros") or []) if (previo or {}).get("zona") == estado["zona"] else set()
    nuevos = {h.strftime("%Y%m%d%H%M"): im for h, im in finas.items()}
    limite = (ahora - timedelta(hours=12)).strftime("%Y%m%d%H%M")
    estado["cuadros"] = sorted({c for c in tienen if c >= limite} | set(nuevos))
    # cada cuadro guarda el movimiento que tenian las nubes en su momento
    viejos = {k: v for k, v in ((previo or {}).get("flujos") or {}).items() if k in estado["cuadros"]}
    f = codigo(estado.pop("flujo"))
    estado["flujos"] = {**{k: f for k in nuevos}, **viejos, max(nuevos): f}
    ultimo = max(nuevos)
    estado["proyeccion"] = [f"{ultimo}p{n + 1}" for n in range(len(futuras))]
    with ThreadPoolExecutor(3) as ex:
        proy = [base64.b64encode(x).decode() for x in ex.map(imagen_webp, futuras)]
    api("/api/vigia/publicar", dict(
        estado=estado, proyeccion={ultimo: proy} if proy else {},
        cuadros={k: base64.b64encode(imagen_webp(im)).decode() for k, im in nuevos.items() if k not in tienen}))
    print(f"{ahora.astimezone(EC):%H:%M}", "tormentas:", len(estado["tormentas"]),
          {k: e["nivel"] for k, e in estado["lugares"].items()})
    if envios:
        # el servidor junta en un solo aviso las ciudades que sigue cada persona
        lote = []
        for u in api("/api/vigia/suscriptores"):
            lote += [dict(id=u["id"], tipo=t) for t in para(u, envios, ahora.astimezone(EC).hour, estado["avisos"], ahora)]
        lugares = {k: {q: e.get(q) for q in ("tipo", "nivel", "clase", "activa", "avisa", "grado", "h60", "llueve", "nombre", "titulo", "texto", "frase", "ini", "fin", "abierto", "rayos30", "rayo_km")} for k, e in estado["lugares"].items()}
        del_dia = {e["lugar"]: e for e in envios if e["tipo"] == "resumen"}
        inamhi = {e["lugar"]: e for e in envios if e["tipo"] == "inamhi"}
        fin = {e["lugar"]: e for e in envios if e["tipo"] == "fin"}
        rayo, pregunta, inunda, gente = ({e["lugar"]: e for e in envios if e["tipo"] == t} for t in ("rayo", "pregunta", "inunda", "gente"))
        for i in range(0, len(lote), 5):
            print("enviados:", api("/api/vigia/enviar", dict(clases=[e for e in envios if e["tipo"] == "clases"], luz=[e for e in envios if e["tipo"] == "luz"], lugares=lugares, resumen=del_dia, inamhi=inamhi, fin=fin, rayo=rayo, pregunta=pregunta, inunda=inunda, gente=gente, lote=lote[i:i + 5])))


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
