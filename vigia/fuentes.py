"""Fuentes que se comparan con el satelite: INAMHI (advertencias oficiales), aeropuertos y modelos."""
import json
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np

import satelite as sat

EC = timezone(timedelta(hours=-5))
INAMHI = "https://cap-sources.s3.amazonaws.com/ec-inamhi-es/rss.xml"  # canal oficial registrado en la OMM
CAP = "{urn:oasis:names:tc:emergency:cap:1.2}"
GRAVEDAD = {"Minor": 1, "Moderate": 2, "Severe": 3, "Extreme": 4}
NIVEL = {1: "Menor", 2: "Moderada", 3: "Severa", 4: "Extrema"}


# ---------- advertencias del INAMHI ----------
def _advertencia(url):
    info = ET.fromstring(sat.pedir(url)).find(CAP + "info")
    raiz = lambda k: (info.findtext(CAP + k) or "").strip()
    zonas = []
    for p in info.iter(CAP + "polygon"):
        zonas.append([[float(v) for v in q.split(",")] for q in (p.text or "").split()])
    return dict(evento=raiz("headline") or raiz("event"), nivel=GRAVEDAD.get(raiz("severity"), 1),
                ini=raiz("onset") or raiz("effective"), fin=raiz("expires"), zonas=zonas)


def dentro(la, lo, z):
    """Punto dentro del poligono [[lat, lon], ...]."""
    si = False
    for (a1, o1), (a2, o2) in zip(z, z[1:] + z[:1]):
        if (a1 > la) != (a2 > la) and lo < (o2 - o1) * (la - a1) / (a2 - a1) + o1:
            si = not si
    return si


def inamhi(ahora, lugares):
    """{ciudad: advertencia vigente o proxima mas grave}. Lanza error si el canal no responde."""
    rss = sat.pedir(INAMHI).decode("utf-8")
    enlaces = []
    for i in ET.fromstring(rss).iter("item"):
        u = i.findtext("link") or ""
        m = re.search(r"/(\d{4}-\d\d-\d\d)-[\d-]+\.xml$", u)
        if m and u.startswith("https://cap-sources.s3.amazonaws.com/") and ahora.date() - datetime.fromisoformat(m[1]).date() < timedelta(days=12):
            enlaces.append(u)
    with ThreadPoolExecutor(6) as ex:
        todas = [a for a in ex.map(_advertencia, enlaces[:40]) if a["ini"] and a["fin"]]
    salida = {}
    for k, (_, la, lo) in lugares.items():
        l = [a for a in todas if datetime.fromisoformat(a["fin"]) > ahora and any(dentro(la, lo, z) for z in a["zonas"])]
        if l:
            a = max(l, key=lambda q: (q["nivel"], q["fin"]))
            salida[k] = dict(evento=a["evento"].capitalize(), nivel=a["nivel"], grado=NIVEL[a["nivel"]], ini=a["ini"], fin=a["fin"])
    return salida


# ---------- observacion real de los aeropuertos ----------
AEROPUERTOS = {"SERO": "santa-rosa", "SECU": "cuenca"}
CERCA = ("Lluvia en los alrededores", "Tormenta eléctrica")  # no llueve en la pista, pero si al lado: no es lo mismo que tiempo seco


def _tiempo(cod):
    if not cod:
        return "Sin lluvia", 0
    fuerte, debil = "+" in cod, "-" in cod
    if "TS" in cod and "RA" in cod:
        return "Tormenta con lluvia" + (" fuerte" if fuerte else " débil" if debil else ""), 3
    if "TS" in cod:
        return "Tormenta eléctrica", 2
    if "RA" in cod and "SH" not in cod.replace("SHRA", ""):
        return "Lluvia" + (" fuerte" if fuerte else " débil" if debil else ""), 3 if fuerte else 1 if debil else 2
    if "DZ" in cod:
        return "Llovizna", 1
    if "VCSH" in cod:
        return "Lluvia en los alrededores", 0
    if "FG" in cod or "BR" in cod:
        return "Neblina", 0
    return "Sin lluvia", 0


def aeropuertos(ahora):
    """{ciudad: ultima observacion}, si tiene menos de 90 minutos."""
    d = json.loads(sat.pedir(f"https://aviationweather.gov/api/data/metar?ids={','.join(AEROPUERTOS)}&format=json&hours=3") or b"[]")
    salida = {}
    for m in sorted(d, key=lambda x: x["obsTime"]):
        t = datetime.fromtimestamp(m["obsTime"], timezone.utc)
        if (ahora - t).total_seconds() <= 5400 and m["icaoId"] in AEROPUERTOS:
            txt, n = _tiempo(m.get("wxString") or "")
            salida[AEROPUERTOS[m["icaoId"]]] = dict(hora=t.isoformat(), texto=txt, lluvia=n, temp=m.get("temp"))
    return salida


# ---------- estaciones automaticas del INAMHI: lluvia cada cinco minutos ----------
EST_INAMHI = {"huaquillas": ("M5135", -3.476, -80.231), "portovelo": ("M5136", -3.716, -79.619)}
VECINAS = {"zaruma": ("portovelo", 3), "pinas": ("portovelo", 8)}  # sin estacion propia: se muestra la vecina, pero no cuenta como lluvia de la ciudad


def estaciones_inamhi(ahora):
    """{ciudad: ultima observacion}, con el mismo formato que la de los aeropuertos. La que no responde se omite."""
    def una(x):
        k, (cod, la, lo) = x
        try:
            d = json.loads(sat.pedir(f"https://servicios.inamhi.gob.ec/wp-json/inamhi/v1/tiempo-real/{la}/{lo}", intentos=1, espera=12))
            e = next(q for q in d["stations"] if q["codigo"] == cod)
            t, v = datetime.fromisoformat(e["observado_local"]).replace(tzinfo=EC), float(e["mm_h"] or 0)
            if not 0 <= (ahora - t).total_seconds() <= 2400 or not 0 <= v < 400:
                return k, None
            n = 0 if v < 0.1 else 1 if v < 2.5 else 2 if v < 8 else 3
            return k, dict(hora=t.astimezone(timezone.utc).isoformat(), texto=("Sin lluvia", "Lluvia débil", "Lluvia moderada", "Lluvia fuerte")[n], lluvia=n, mm=round(v, 1), fuente="INAMHI")
        except Exception as x:
            print("estacion de", k, "no disponible:", repr(x)[:90])
            return k, None
    with ThreadPoolExecutor(2) as ex:
        r = {k: v for k, v in ex.map(una, EST_INAMHI.items()) if v}
    for k, (de, km) in VECINAS.items():
        if de in r:
            r[k] = dict(r[de], de=de, km=km)
    return r


ESTACIONES = {"SERO": "Santa Rosa", "SECU": "Cuenca", "SPME": "Tumbes (Peru)", "SEGU": "Guayaquil"}


def estaciones(ahora):
    """Las dos ultimas observaciones de cada aeropuerto cercano, para la revision de reportes."""
    d = json.loads(sat.pedir(f"https://aviationweather.gov/api/data/metar?ids={','.join(ESTACIONES)}&format=json&hours=3") or b"[]")
    salida = {}
    for m in sorted(d, key=lambda x: -x["obsTime"]):
        l = salida.setdefault(ESTACIONES.get(m["icaoId"], "otro"), [])
        if len(l) < 2:
            l.append(dict(hora=f"{datetime.fromtimestamp(m['obsTime'], EC):%H:%M}", hace_min=round((ahora.timestamp() - m["obsTime"]) / 60), observado=_tiempo(m.get("wxString") or "")[0]))
    return salida


# ---------- pronostico: 10 modelos comparados ----------
MODELOS = {"ecmwf_ifs025": "ECMWF", "ecmwf_aifs025_single": "ECMWF AIFS", "gfs_seamless": "GFS", "ncep_aigfs025": "AIGFS",
           "icon_seamless": "ICON", "gem_seamless": "GEM", "meteofrance_seamless": "ARPEGE", "ukmo_seamless": "UKMO",
           "jma_seamless": "JMA", "cma_grapes_global": "CMA"}
# Los modelos anuncian de 3 a 4 veces mas horas de lluvia que las reales. Estos pesos corrigen la probabilidad con
# 1 014 horas del aeropuerto de Santa Rosa (octubre a diciembre de 2026) y el pronostico del dia anterior.
PESOS_HORA = (-3.921, 2.319, 0.703)
# Probabilidad del dia: ajustada con un año (diciembre de 2025 a diciembre de 2026) de seis aeropuertos y lo que cada
# modelo habia anunciado el dia anterior. Pesan mas los que mas aciertan aqui (ECMWF, AIFS, UKMO y JMA).
PESO_MODELO = {"ecmwf_ifs025": 3, "ecmwf_aifs025_single": 3, "ncep_aigfs025": 0, "ukmo_seamless": 2, "jma_seamless": 2}
PESOS_DIA = {"costa": (-4.013, 2.338, 0.969), "sierra": (-4.875, 1.681, 2.33), "media": (-4.049, 2.521, 1.019)}
# La noche (20:00 a 07:00) se ajusto aparte con 664 noches de Guayaquil y Manta, los aeropuertos que observan toda la noche.
PESOS_NOCHE = (-4.145, 1.801, 1.203)
ZONA = {"cuenca": "sierra", "pinas": "media", "portovelo": "media", "zaruma": "media", "ponce-enriquez": "media"}
_s = lambda z: 1 / (1 + np.exp(-z))


def comparar(m):
    """m: modelos x horas (mm de h a h+1, con nan). Devuelve mm, probabilidad por hora y modelos que coinciden."""
    q = np.concatenate([m[:, :1], m, m[:, -1:]], 1)
    w = (q[:, :-2] + 2 * q[:, 1:-1] + q[:, 2:]) / 4
    hay = ~np.isnan(w)
    n = np.maximum(hay.sum(0), 1)
    votos = (np.where(hay, w, 0) >= 0.2).sum(0) / n
    media = np.where(hay, w, 0).sum(0) / n
    a, b, c = PESOS_HORA
    return np.nan_to_num(np.nanmedian(m, 0)), _s(a + b * votos + c * np.log1p(media * 4)), votos


CORRE = {"d": {}, "n": {}}  # correccion aprendida por ciudad (calibrar.py): la pone vigia.py en cada revision


def _parte(m, ini, fin, pesos, corre=0.0):
    """Probabilidad de que llueva entre dos horas, con los modelos que las cubren completas."""
    x = m[:, ini:fin]
    hay = ~np.isnan(x).any(1)
    if x.shape[1] < fin - ini or not hay.any():
        return None
    w = np.array([PESO_MODELO.get(k, 1) for k in MODELOS], float)[hay]
    if not w.sum():
        w = np.ones(int(hay.sum()))
    q = x[hay].sum(1)
    a, b, c = pesos
    return int(round(100 * float(_s(a + b * np.average(q >= 1, weights=w) + c * np.log1p(np.average(q, weights=w)) + corre)) / 5) * 5)


def dia(m, d, lugar=None):
    """Resumen de un dia con los modelos que lo cubren completo. m: modelos en el orden de MODELOS x horas.

    prob: de 07:00 a 20:00, las horas que observa el aeropuerto y con las que se ajusto. noche: de 20:00 a 07:00."""
    x = m[:, d * 24:d * 24 + 24]
    x = x[~np.isnan(x).any(1)]
    s, i = np.sort(x.sum(1)), d * 24
    return dict(min=round(float(s[0]), 1), med=round(float(np.median(s)), 1), max=round(float(s[-1]), 1),
                prob=_parte(m, i + 7, i + 20, PESOS_DIA[ZONA.get(lugar, "costa")], CORRE["d"].get(lugar, 0.0)), noche=_parte(m, i + 20, i + 31, PESOS_NOCHE, CORRE["n"].get(lugar, 0.0)),
                si=int((x.sum(1) >= 1).sum()), de=len(x))
