"""Marcador diario: guarda lo que anuncia cada fuente antes de que empiece el dia o la noche, para compararlo despues con lo que
observaron los aeropuertos y las estaciones. Asi se sabe con numeros cual acierta mas, en vez de creerlo.

El INAMHI publica por horas solo las ocho siguientes, asi que no entra como pronostico: sus estaciones sirven de comprobacion.
Cada dia tiene dos partes: "d" de 07:00 a 20:00 y "n" de 20:00 a 07:00 del dia siguiente."""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np

import ajuste
import fuentes
import satelite as sat

EC = timezone(timedelta(hours=-5))
HORAS = {"d": (7, 20), "n": (20, 31)}
# cada modelo se calcula muchas veces con pequeños cambios: 212 pronosticos en total. Se guardan para ver, con el tiempo, si mejoran la probabilidad
CONJUNTOS = {"ecmwf_ifs025": ("ECMWF", "ecmwf_ifs025_ensemble"), "ecmwf_aifs025": ("AIFS", "ecmwf_aifs025_ensemble"), "gfs_seamless": ("GEFS", "ncep_gefs_seamless"),
             "icon_seamless": ("ICON", "icon_seamless_eps"), "gem_global": ("GEM", "gem_global_ensemble"), "ukmo_global_ensemble_20km": ("UKMO", "ukmo_global_ensemble_20km")}


def toca(ahora):
    """(dia, parte) que se anota en esta revision, o None: la del dia sale entre las 5 y las 7; la de la noche, entre las 18 y las 20."""
    l = ahora.astimezone(EC)
    return (f"{l:%Y-%m-%d}", "d") if l.hour in (5, 6) else (f"{l:%Y-%m-%d}", "n") if l.hour in (18, 19) else None


def _en(t, dia, parte):
    """Si una hora local (sin zona) cae en esa parte del dia."""
    h = (t - datetime.fromisoformat(dia)).total_seconds() / 3600
    return HORAS[parte][0] <= h < HORAS[parte][1]


def _coordenadas(lugares):
    return f"latitude={','.join(str(v[1]) for v in lugares.values())}&longitude={','.join(str(v[2]) for v in lugares.values())}&timezone=America/Guayaquil&forecast_days=3"


def _open_meteo(lugares, dia, parte):
    r = json.loads(sat.pedir(f"https://api.open-meteo.com/v1/forecast?{_coordenadas(lugares)}&hourly=precipitation,precipitation_probability", intentos=2, espera=20))
    for k, x in zip(lugares, r):
        h = x["hourly"]
        i = [q for q, t in enumerate(h["time"]) if _en(datetime.fromisoformat(t) - timedelta(hours=1), dia, parte)]  # viene acumulada de la hora anterior
        p = [h["precipitation_probability"][q] for q in i if h["precipitation_probability"][q] is not None]
        yield k, max(p) if p else None, sum(h["precipitation"][q] or 0 for q in i)


def _yr(lugares, dia, parte):
    def uno(x):
        k, (_, la, lo) = x
        s = json.loads(sat.pedir(f"https://api.met.no/weatherapi/locationforecast/2.0/compact?lat={la:.2f}&lon={lo:.2f}", intentos=2, espera=20))["properties"]["timeseries"]
        mm = [q["data"]["next_1_hours"]["details"]["precipitation_amount"] for q in s if "next_1_hours" in q["data"] and _en(datetime.fromisoformat(q["time"]).astimezone(EC).replace(tzinfo=None), dia, parte)]
        return (k, None, sum(mm)) if len(mm) >= 10 else None  # yr no da probabilidad fuera de Europa: solo cantidad
    with ThreadPoolExecutor(3) as ex:
        return [q for q in ex.map(uno, lugares.items()) if q]


def _conjunto(lugares, dia, parte):
    """{ciudad: {modelo: [% de pronosticos con 1 mm o mas, mm promedio, cuantos son]}}"""
    r = json.loads(sat.pedir(f"https://ensemble-api.open-meteo.com/v1/ensemble?{_coordenadas(lugares)}&hourly=precipitation&models={','.join(CONJUNTOS)}", intentos=2, espera=45))
    salida = {}
    for k, x in zip(lugares, r):
        h = x["hourly"]
        i = [q for q, t in enumerate(h["time"]) if _en(datetime.fromisoformat(t) - timedelta(hours=1), dia, parte)]
        salida[k] = {}
        for n, fin in CONJUNTOS.values():
            s = np.array([[np.nan if h[c][q] is None else h[c][q] for q in i] for c in h if c.startswith("precipitation") and c.endswith("_" + fin)] or [[np.nan]], float).sum(1)
            s = s[~np.isnan(s)]
            if len(s):
                salida[k][n] = [int(round(100 * float((s >= 1).mean()))), round(float(s.mean()), 1), len(s)]
    return salida


def anotar(lugares, pronostico, ahora):
    """Lo que dice cada fuente para la parte del dia que esta por empezar. La fuente que no responde queda sin anotar."""
    t = toca(ahora)
    if not t:
        return None
    dia, parte = t
    filas = []
    for k in lugares:
        d = next((x for x in (pronostico.get(k) or {}).get("dias") or [] if x["fecha"] == dia), None)
        p = d and d["prob" if parte == "d" else "noche"]
        if p is not None:
            filas.append(dict(lugar=k, fuente="app", p=p, mm=None))
            # la misma probabilidad sin la correccion aprendida: con ella se calcula la siguiente correccion
            base = ajuste._s(ajuste.logit(min(max(p / 100, 0.02), 0.98)) - fuentes.CORRE[parte].get(k, 0.0))
            filas.append(dict(lugar=k, fuente="base", p=int(round(100 * float(base))) if fuentes.CORRE[parte].get(k) else p, mm=None))

    def una(x):
        try:
            return [dict(lugar=k, fuente=x[0], p=None if p is None else int(round(p)), mm=round(float(mm), 1)) for k, p, mm in x[1](lugares, dia, parte)]
        except Exception as e:
            print("marcador,", x[0], "no disponible:", repr(e)[:120])
            return []

    def todos():
        try:
            return _conjunto(lugares, dia, parte)
        except Exception as e:
            print("conjunto no disponible:", repr(e)[:120])
            return {}
    with ThreadPoolExecutor(3) as ex:
        c = ex.submit(todos)
        for l in ex.map(una, (("openmeteo", _open_meteo), ("yr", _yr))):
            filas += l
        return dict(dia=dia, parte=parte, filas=filas, conjunto=c.result())
