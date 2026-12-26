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
PESOS_DIA = (-2.65, 1.312, 1.047)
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


def dia(m, d):
    """Resumen de un dia con los modelos que lo cubren completo."""
    x = m[:, d * 24:d * 24 + 24]
    x = x[~np.isnan(x).any(1)]
    # la probabilidad se ajusto con las horas de 07:00 a 20:00, que son las que observa el aeropuerto
    s, util = np.sort(x.sum(1)), x[:, 7:20].sum(1)
    a, b, c = PESOS_DIA
    p = _s(a + b * (util >= 1).mean() + c * np.log1p(util.mean()))
    return dict(min=round(float(s[0]), 1), med=round(float(np.median(s)), 1), max=round(float(s[-1]), 1),
                prob=int(round(100 * p / 5) * 5), si=int((x.sum(1) >= 1).sum()), de=len(x))
