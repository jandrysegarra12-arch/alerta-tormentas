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

import fuentes
import comunicados
import inundacion
import ajuste
import resumen
import revisor
import satelite as sat
from analisis import EN_RUTA, LUGARES, a_pixel, evaluar, flujo, mm_hora, tormentas
from proyeccion import proyectar

EC = timezone(timedelta(hours=-5))
APP = os.environ.get("APP_URL", "").rstrip("/")
CLAVE = os.environ.get("CLAVE_VIGIA", "")
FORMATO = 5  # si cambia, no se reutiliza lo publicado antes
MODELOS = list(fuentes.MODELOS)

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
        m = m[:, 1:169]
        med, pr, _ = fuentes.comparar(m)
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


def mensaje(nombre, e, ahora, desde=None):
    """Situacion (tipo), titulo y texto en palabras simples para una ciudad. desde: hora en que empezo."""
    d = e.get("dura")
    ray = f" Rayo más cercano: a {max(1, round(e['rayo_km']))} km." if e["rayos30"] else ""
    if e.get("resto"):
        return "nada", f"Sin tormenta en {nombre}", "Nubosidad residual, con posible llovizna."
    if e["eta"] == 0:
        ini = f"Desde {reloj(desde or ahora, 0)}"
        if e.get("clase") == "exterior":
            cerca = f" Rayo más cercano: a {round(e['rayo_km'])} km." if (e.get("rayo_km") or 999) <= 100 else ""
            if e.get("activa"):
                e["frase"] = f"La zona activa llegaría a {reloj(ahora, e['activa'])} aproximadamente. Antes, posible lluvia."
                return "aqui", f"Tormenta en camino a {nombre}", e["frase"] + cerca
            e["frase"] = "Zona exterior de una tormenta, sin rayos cercanos."
            return "aqui", f"Posible lluvia en {nombre}", e["frase"] + cerca
        t = (f"{ini}. Aún no se puede estimar a qué hora termina." if e.get("brote") or not d
             else f"{ini}. Continuará al menos hasta {reloj(ahora, 120)}." if e.get("dura_min")
             else f"{ini} hasta {reloj(ahora, max(d, 20))} aproximadamente.")
        # el servidor usa estos datos para no repetir la misma frase cuando la tormenta cubre varias ciudades
        sin_fin = bool(e.get("brote") or not d)
        fin = None if sin_fin else ahora + timedelta(minutes=120 if e.get("dura_min") else max(d, 20))
        e.update(frase=t, ini=int((desde or ahora).timestamp()), fin=int(fin.timestamp()) if fin else None, abierto=bool(e.get("dura_min")) and not sin_fin)
        return "aqui", f"Tormenta en {nombre}", t + ray
    if e["eta"] and e.get("clase") == "exterior":
        e["frase"] = f"La zona exterior de una tormenta llegaría a {reloj(ahora, e['eta'])} aproximadamente. Está a {e['dist']} km."
        return "viene", f"Posible lluvia en camino a {nombre}", e["frase"] + ray
    if e["eta"] and (e.get("activa") or 0) > e["eta"] + 15:
        e["frase"] = f"La lluvia empezaría a {reloj(ahora, e['eta'])} y la zona activa llegaría a {reloj(ahora, e['activa'])} aproximadamente."
        return "viene", f"Tormenta en camino a {nombre}", e["frase"] + ray
    if e["eta"]:
        t = (f"Llegaría a {reloj(ahora, e['eta'])} y duraría hasta {reloj(ahora, e['eta'] + max(d, 20))} aproximadamente."
             if d and not e.get("brote") and not e.get("dura_min") else f"Llegaría a {reloj(ahora, e['eta'])} aproximadamente.")
        e["frase"] = f"{t} Está a {e['dist']} km."
        return "viene", f"Tormenta en camino a {nombre}", e["frase"] + ray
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


def lluvia_ahora(k, la, lo, ahora, tope, r15, r30, futuras, pron, corre, empuje):
    """Lectura que se guarda con cada respuesta, y probabilidad y milimetros por hora de ahora a 60 minutos."""
    p = (pron or {}).get(k)
    base = datetime.fromisoformat(p["desde"]).replace(tzinfo=EC) if p else ahora
    pm = [(p["prob"][min(int((ahora - base).total_seconds() / 3600 + i / 6), len(p["prob"]) - 1)] / 100 if p else 0.09) for i in range(7)]
    z = dict(tope=round(tope, 1), r15=int(r15), r30=int(r30), pm=round(pm[0], 2))
    if not futuras:
        return z, None, None
    c, f = a_pixel(la, lo)
    ci, fi = int(round(float(c) * sat.DETALLE + 0.5)), int(round(float(f) * sat.DETALLE + 0.5))
    topes = [tope] + [float(np.mean(im[max(0, fi - 3):fi + 3, max(0, ci - 3):ci + 3])) for im in futuras]
    return z, ajuste.proxima_hora(topes, r15, r30, pm, corre, empuje), [float(mm_hora(t)) for t in topes]


def frase_hora(p, ahora):
    """Resumen de la proxima hora a partir de las 7 probabilidades."""
    U = ajuste.LLUEVE
    s = [q >= U for q in p]
    en = lambda i: f"{(ahora + timedelta(minutes=10 * i)).astimezone(EC):%H:%M}"
    if all(s):
        return "Lluvia probable durante toda la hora."
    if not any(s):
        return "Poca probabilidad de lluvia." if max(p) < U / 2 else "Lluvia posible, sin confirmar."
    i = s.index(True)
    if i == 0:
        return f"Lluvia probable ahora. Terminaría cerca de las {en(s.index(False))}."
    j = next((q for q in range(i, 7) if not s[q]), None)
    return f"Empezaría cerca de las {en(i)}, en unos {i * 10} minutos" + (f", y terminaría cerca de las {en(j)}." if j else ".")


def analizar(ahora, con_pronostico=None, previo=None, filas=(), ia=None):
    lista = sat.lista_infrarrojo(ahora, 65)[-5:]
    if not lista:
        raise RuntimeError("no hay imagenes recientes del satelite")
    with ThreadPoolExecutor(5) as ex:
        leidas = list(ex.map(lambda x: sat.leer_infrarrojo(x[1], x[2]), lista))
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
    ap = ajuste.aprender(filas, LUGARES)
    lugares, empujes, gentes = {}, {}, {}
    for k, (n, la, lo) in LUGARES.items():
        e = evaluar(sts, imgs[-1][1], rayos, la, lo, edad, ok > 0.6 * max(total, 1))
        s = sts[e["tormenta"]] if "tormenta" in e else None
        # nube chica que crece de golpe: su velocidad y su final no son confiables
        e["brote"] = bool(s and s["crece"] and s["crece"] > 2 and s["area"] < 1500)
        # lo que se observa en tierra manda sobre lo que se estima desde la nube
        o = aer.get(k)
        if o and o["lluvia"] <= 1 and (ahora - datetime.fromisoformat(o["hora"])).total_seconds() < 3000:
            e["mmh"] = min(e["mmh"], 2.0)
        e["nombre"], e["lat"], e["lon"] = n, la, lo
        inicio = (((previo or {}).get("avisos") or {}).get(k) or {}).get("desde")
        e["tipo"], e["titulo"], e["texto"] = mensaje(n, e, ahora, inicio and datetime.fromisoformat(inicio))
        empujes[k], gentes[k] = ajuste.recientes(filas, k, ahora.timestamp(), ap["conf"])
        e["z"], p60, _ = lluvia_ahora(k, la, lo, ahora, e["tope"], e["rayos15"], e["rayos30"], futuras, con_pronostico, ap["corre"][k], 0.0)
        e["h60"] = [int(round(100 * q)) for q in p60] if p60 else None
        lugares[k] = e
    # si la gente no coincide con el satelite, la IA revisa todas las fuentes y decide
    revisiones = revisor.revisar_reportes(ia, lugares, filas, gentes, ap["conf"], ahora, (previo or {}).get("revisiones") or {}, adv)
    for k, (n, la, lo) in LUGARES.items():
        e, o, empuje, gente, rev = lugares[k], aer.get(k), empujes[k], gentes[k], revisiones.get(k)
        if rev:
            empuje = revisor.empuje(rev, empuje)
        _, p60, mm60 = lluvia_ahora(k, la, lo, ahora, e["tope"], e["rayos15"], e["rayos30"], futuras, con_pronostico, ap["corre"][k], empuje)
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
            e.update(h60=[int(round(100 * q)) for q in p60], mm60=[round(v, 1) for v in mm60], frase60=frase_hora(p60, ahora))
            if gente["si"] >= 2 and gente["si"] * 2 > gente["n"]:
                e["frase60"] = f"Lluvia confirmada por {gente['si']} personas. " + e["frase60"]
            # sin revision de la IA queda la regla fija: la gente o el aeropuerto dicen que no llueve y no hay rayos
            if not rev and e["tipo"] == "aqui" and empuje <= -1.8 and e["rayos15"] == 0 and p60[0] < 0.15:
                e.update(nivel=1, tipo="nada", mmh=0.0, titulo=f"Sin lluvia en {n}",
                         texto="Hay nube de tormenta, pero " + (f"{gente['n'] - gente['si']} personas reportan que no llueve." if gente["n"] - gente["si"] >= 2 else "en la ciudad no se observa lluvia."))
        else:
            e.pop("h60", None)
        if rev:
            revisor.aplicar(e, rev, n)
        # si la gente confirma, la lluvia deja de ser "posible"
        if e.get("clase") == "exterior" and e["tipo"] == "aqui" and not e.get("activa") and gente["si"] * 2 > gente["n"]:
            e["titulo"] = f"Lluvia{' fuerte' if gente['fuerte'] * 2 > gente['n'] else ''} en {n}"
        if e["tipo"] == "nada":
            e["grado"] = 0
        elif gente["n"] >= 2 and gente["fuerte"] * 2 > gente["n"]:
            e["grado"] = max(e.get("grado", 1), 3)
        else:
            e.setdefault("grado", 1)
        # cinco personas confirman lluvia fuerte y el satelite no la detecta: se dice y se avisa. Con cielo despejado no se acepta
        n3 = ajuste.confirmada(filas, k, ahora.timestamp(), ap["conf"])
        if n3 and e["nivel"] < 2 and e["tope"] < -5:
            e.update(confirma=n3, grado=3, titulo=f"Lluvia fuerte en {n}", texto=f"Confirmada por {n3} personas. El satélite todavía no detecta una tormenta.")
        e["z"]["av"] = int(e["nivel"] >= 2)
    ruta = {}
    for k, (n, la, lo) in EN_RUTA.items():
        c, f = (int(round(float(v))) for v in a_pixel(la, lo))
        km = np.hypot((rayos[:, 1] - la) * 110.6, (rayos[:, 2] - lo) * 111.1)
        _, p60, _ = lluvia_ahora(k, la, lo, ahora, float(imgs[-1][1][f - 1:f + 2, c - 1:c + 2].mean()), (km <= 15).sum(), (km <= 30).sum(), futuras, con_pronostico, 0.0, 0.0)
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


def lejos_de_todo(rayos):
    """Falso si el rayo cayo a menos de 120 km de alguna ciudad: esos van primero en la lista que recibe la app."""
    if not len(rayos):
        return np.zeros(0, bool)
    c = np.array([(la, lo) for _, la, lo in LUGARES.values()])
    return np.hypot((rayos[:, 1:2] - c[:, 0]) * 110.6, (rayos[:, 2:3] - c[:, 1]) * 111.1).min(1) > 120


def otras_fuentes(ahora, previo):
    """INAMHI y aeropuerto. Si una no responde se conserva lo ultimo que siga vigente."""
    previo = previo or {}
    try:
        adv, adv_ok = fuentes.inamhi(ahora, LUGARES), True
    except Exception as e:
        print("INAMHI no disponible:", repr(e))
        adv_ok = False
        adv = {k: a for k, a in (previo.get("inamhi") or {}).items() if datetime.fromisoformat(a["fin"]) > ahora}
    try:
        aer = fuentes.aeropuertos(ahora)
    except Exception as e:
        print("aeropuertos no disponibles:", repr(e))
        aer = {}
    return adv, adv_ok, aer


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


def decidir_avisos(estado, previo, ahora):
    """Que avisos salen ahora. Evita repetir: solo si sube el nivel, si sigue fuerte 3 horas despues o si termino.

    Una tormenta moderada a mas de 30 minutos tiene que verse en dos imagenes seguidas (tres si acaba de terminar otra):
    muchas se desmentian diez minutos despues. Si ya esta encima o por llegar se avisa al momento: el 28 de diciembre de
    2026, esperar habria hecho llegar el aviso de Machala con la lluvia fuerte ya empezada."""
    mem = dict((previo or {}).get("avisos") or {})
    envios = []
    for k, e in estado["lugares"].items():
        m = mem.get(k) or {"nivel": 0, "hora": None, "calma": 0, "encima": False}
        hace = 1e9 if not m["hora"] else (ahora - datetime.fromisoformat(m["hora"])).total_seconds() / 60
        if e["nivel"] >= 2:
            m = {**m, "vistas": m.get("vistas", 0) + 1}
            reciente = m.get("fin") and (ahora - datetime.fromisoformat(m["fin"])).total_seconds() < 7200
            if not m["nivel"]:
                cerca = e.get("eta") is None or e["eta"] <= 30
                sale = e["nivel"] >= 3 or e.get("confirma") or cerca or m["vistas"] >= (3 if reciente else 2)
            else:
                sale = e["nivel"] > m["nivel"] or (e["nivel"] >= 3 and hace >= 180)
            if sale:
                envios.append(dict(tipo="tormenta", lugar=k, nivel=e["nivel"], repite=e["nivel"] <= m["nivel"]))
                m = {**m, "nivel": e["nivel"], "hora": ahora.isoformat(timespec="seconds"), "calma": 0}
            else:
                m = {**m, "calma": 0}
            if e.get("eta") == 0:
                if e.get("clase") != "exterior":
                    m = {**m, "encima": True}
                m = {**m, "desde": m.get("desde") or ahora.isoformat(timespec="seconds"), "ultima": ahora.isoformat(timespec="seconds")}
        elif not m["nivel"]:
            m = {q: v for q, v in m.items() if q not in ("desde", "ultima", "vistas")}
        else:
            m = {**m, "calma": m.get("calma", 0) + 1, "vistas": 0}
            if m["calma"] >= 3:  # tres lecturas seguidas (media hora) sin tormenta: se avisa el final
                envios.append(dict(tipo="fin", lugar=k, nombre=LUGARES[k][0], nivel=m["nivel"], **final(LUGARES[k][0], m)))
                m = {"nivel": 0, "hora": None, "calma": 0, "encima": False, "fin": ahora.isoformat(timespec="seconds")}
        # para medir los aciertos cuenta solo lo que de verdad se aviso
        if e.get("z"):
            e["z"]["av"] = int(e["nivel"] >= 2 and m["nivel"] >= 2)
        mem[k] = m
    otros, local = dict((previo or {}).get("otros") or {}), ahora.astimezone(EC)
    lejos = lambda q, mins: not q or (ahora - datetime.fromisoformat(q)).total_seconds() >= mins * 60
    con_aviso = {x["lugar"] for x in envios if x["tipo"] == "tormenta"}
    for k, e in estado["lugares"].items():
        q = dict(otros.get(k) or {})
        if e.get("confirma") and lejos(q.get("gente"), 180):
            q["gente"] = ahora.isoformat(timespec="seconds")
            envios.append(dict(tipo="gente", lugar=k, nivel=3, titulo=e["titulo"], texto=e["texto"]))
        if e.get("rayos30") and e["rayo_km"] <= 5 and lejos(q.get("rayo"), 60):
            q["rayo"] = ahora.isoformat(timespec="seconds")
            if k not in con_aviso:  # si sale el de tormenta, ese ya dice a cuantos km cayo
                envios.append(dict(tipo="rayo", lugar=k, nivel=2, km=e["rayo_km"], titulo=f"Rayo a {max(1, round(e['rayo_km']))} km de {LUGARES[k][0]}",
                                   texto="Registrado por satélite en los últimos minutos. Conviene quedarse bajo techo, lejos de árboles y estructuras metálicas."))
        # se pregunta una sola vez por tormenta, a cualquier hora (respeta las horas de silencio de cada quien), cuando ya esta encima y diez minutos despues del aviso como minimo
        de = mem[k].get("desde")
        if e["nivel"] >= 2 and mem[k]["nivel"] >= 2 and e.get("eta") == 0 and de and q.get("preg_de") != de and k not in con_aviso:
            q["preg_de"] = de
            envios.append(dict(tipo="pregunta", lugar=k, nivel=0, desde=int(datetime.fromisoformat(de).timestamp()),
                               titulo=f"¿Está lloviendo justo ahora en {LUGARES[k][0]}?", texto="Toca y responde. Nos ayuda a mejorar el pronóstico."))
        otros[k] = q
    estado["otros"] = otros
    vistas = dict((previo or {}).get("inamhi_avisadas") or {})
    for k, a in (estado.get("inamhi") or {}).items():
        clave = f"{a['fin']}|{a['nivel']}"
        if a["nivel"] >= 2 and vistas.get(k) != clave:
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
                envios.append(dict(tipo="resumen", lugar=k, nivel=0, titulo=f"Hoy en {LUGARES[k][0]}: {cuanto(d['med'])}",
                                   texto=(f"Lluvia probable {' y '.join(tr)}, {d['med']:.0f} mm."
                                          if tr and d["med"] >= 1 else "No se espera lluvia importante.")))
                ri = next((x for x in inu.get("dias") or [] if x["fecha"] == hoy), None) if k == "machala" else None
                if ri and ri["nivel"] >= 2:
                    envios[-1]["texto"] += f" Riesgo {inundacion.NOMBRES[ri['nivel']].lower()} de inundación."
                # en Machala, el resumen completo: lluvia, marea, calles, clases y luz
                if k == "machala" and (estado.get("hoy") or {}).get("fecha") == hoy:
                    envios[-1].update(titulo=f"Hoy en Machala: {cuanto(estado['hoy']['mm'])}", texto=estado["hoy"]["texto"])
    estado["avisos"], estado["resumen"] = mem, dia
    return envios


def para(u, envios, hora):
    """Avisos que le tocan a una persona segun sus ciudades, opciones y horas de silencio."""
    suyos, s = set(u.get("lugares") or [u.get("lugar")]), u.get("silencio")
    callado = bool(s) and (s[0] <= hora < s[1] if s[0] < s[1] else hora >= s[0] or hora < s[1])
    minimo = 3 if callado else u.get("minimo", 2)
    mios = [e for e in envios if e["lugar"] in suyos]
    hay = lambda t, *c: any(e["tipo"] == t and all(q(e) for q in c) for e in mios)
    l = []
    if hay("tormenta", lambda e: e["nivel"] >= minimo, lambda e: not (callado and e.get("repite"))):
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
    if "tormenta" not in l and hay("fin", lambda e: e["nivel"] >= minimo):
        l.append("fin")
    if u.get("rayo", True) and hay("rayo"):
        l.append("rayo")
    if "tormenta" not in l and hay("gente"):
        l.append("gente")
    casa = u.get("casa") or (u.get("lugares") or [u.get("lugar")])[0]
    if u.get("preguntas", True) and not l and any(e["tipo"] == "pregunta" and e["lugar"] == casa for e in envios):
        l.append("pregunta")
    return l


def revisar():
    ahora = datetime.now(timezone.utc)
    previo = api("/api/vigia/estado")
    if previo and previo.get("imagen") and previo.get("formato") == FORMATO:
        ult = sat.lista_infrarrojo(ahora, 35)
        if ult and ult[-1][0].isoformat() == previo["imagen"]:
            print("sin imagen nueva"); return
    pron, hp = (previo or {}).get("pronostico"), (previo or {}).get("hora_pron")
    if pron:
        pron = {**pron, **{k: {q: v for q, v in p.items() if q != "h60"} for k, p in (previo.get("ruta") or {}).items()}}
    if (previo or {}).get("formato") != FORMATO:
        pron = None
    if not pron or not hp or (ahora - datetime.fromisoformat(hp)).total_seconds() > 1800:
        try:
            pron, hp = pronostico(), ahora.isoformat(timespec="seconds")
        except Exception as e:
            print("pronostico no disponible:", repr(e))
    try:
        filas = api("/api/vigia/reportes") or []
    except Exception as e:
        print("reportes no disponibles:", repr(e))
        filas = []
    estado, finas, futuras = analizar(ahora, pron, previo, filas, api)
    # la observacion de los aeropuertos se guarda junto con lo que veia el satelite: con eso se corrige sola la estimacion
    vistas = [dict(lugar=k, t=int(datetime.fromisoformat(a["hora"]).timestamp()), v=0 if a["texto"] == "Tormenta eléctrica" else (0, 1, 1, 2)[a["lluvia"]], z=dict(estado["lugares"][k]["z"], av=((((previo or {}).get("lugares") or {}).get(k) or {}).get("z") or {}).get("av", 0)))
              for k, a in estado["aeropuertos"].items() if (ahora - datetime.fromisoformat(a["hora"])).total_seconds() < 960]
    if vistas:
        try:
            api("/api/vigia/observar", vistas)
        except Exception as e:
            print("no se guardo la observacion:", repr(e))
    estado["hora_pron"] = hp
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
            lote += [dict(id=u["id"], tipo=t) for t in para(u, envios, ahora.astimezone(EC).hour)]
        lugares = {k: {q: e.get(q) for q in ("tipo", "clase", "activa", "nivel", "nombre", "titulo", "texto", "frase", "ini", "fin", "abierto", "rayos30", "rayo_km")} for k, e in estado["lugares"].items()}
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
