"""Lectura del satelite GOES-19 (NOAA, datos publicos en AWS) para el sur de Ecuador.

Solo descarga por rangos HTTP los bloques que cubren la zona, no el disco completo.
"""
import io
import re
import time
import urllib.parse
import urllib.request
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import h5py
import numpy as np
from scipy.ndimage import map_coordinates

BUCKET = "https://noaa-goes19.s3.amazonaws.com/"
AGENTE = {"User-Agent": "alerta-tormentas/1.0"}

# Zona del mapa: oeste, este, sur, norte
OESTE, ESTE, SUR, NORTE = -83.5, -74.5, -6.6, 2.4
ANCHO = 617  # unos 1,6 km por pixel
DETALLE = 2  # la imagen que se muestra lleva el doble de pixeles


def _merc(lat):
    return np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))


_y0, _y1 = _merc(SUR), _merc(NORTE)
ALTO = int(round(ANCHO * (_y1 - _y0) / np.radians(ESTE - OESTE)))
LONS = OESTE + (np.arange(ANCHO) + 0.5) * (ESTE - OESTE) / ANCHO
_ys = _y1 - (np.arange(ALTO) + 0.5) * (_y1 - _y0) / ALTO
LATS = np.degrees(2 * np.arctan(np.exp(_ys)) - np.pi / 2)
KM_PX = 111.32 * (ESTE - OESTE) / ANCHO  # la zona esta en el ecuador: casi igual en x e y


def _ejes(n):
    lon = OESTE + (np.arange(ANCHO * n) + 0.5) * (ESTE - OESTE) / (ANCHO * n)
    y = _y1 - (np.arange(ALTO * n) + 0.5) * (_y1 - _y0) / (ALTO * n)
    return lon, np.degrees(2 * np.arctan(np.exp(y)) - np.pi / 2)


def a_pixel(lat, lon):
    """Coordenadas (columna, fila) con decimales dentro de la rejilla Mercator."""
    col = (np.asarray(lon) - OESTE) / (ESTE - OESTE) * ANCHO - 0.5
    fil = (_y1 - _merc(np.asarray(lat, dtype=float))) / (_y1 - _y0) * ALTO - 0.5
    return col, fil


def pedir(url, cabeceras=None, datos=None, metodo=None, intentos=3, espera=40):
    for i in range(intentos):
        try:
            r = urllib.request.Request(url, data=datos, method=metodo,
                                       headers={**AGENTE, **(cabeceras or {})})
            with urllib.request.urlopen(r, timeout=espera) as f:
                return f.read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or i == intentos - 1:
                raise
        except Exception:
            if i == intentos - 1:
                raise
        time.sleep(1.5 * (i + 1))


class ArchivoRemoto(io.RawIOBase):
    """Archivo de solo lectura sobre HTTP con cache por bloques."""

    def __init__(self, url, tam, bloque=1 << 18):
        self.url, self.tam, self.bloque, self.pos = url, tam, bloque, 0
        self.cache = OrderedDict()
        self.bajado = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, d, modo=0):
        self.pos = d if modo == 0 else (self.pos + d if modo == 1 else self.tam + d)
        return self.pos

    def _trae(self, k):
        if k not in self.cache:
            a = k * self.bloque
            b = min(a + self.bloque, self.tam) - 1
            self.cache[k] = pedir(self.url, {"Range": f"bytes={a}-{b}"})
            self.bajado += b - a + 1
        return self.cache[k]

    def readinto(self, buf):
        n = min(len(buf), self.tam - self.pos)
        if n <= 0:
            return 0
        a, b = self.pos // self.bloque, (self.pos + n - 1) // self.bloque
        datos = b"".join(self._trae(k) for k in range(a, b + 1))
        i = self.pos - a * self.bloque
        buf[:n] = datos[i:i + n]
        self.pos += n
        return n


def _listar(prefijo):
    q = urllib.parse.urlencode({"list-type": 2, "prefix": prefijo})
    xml = pedir(BUCKET + "?" + q).decode()
    salida = []
    for k, t in re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", xml, re.S):
        s = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})", k)
        ini = datetime(int(s[1]), 1, 1, int(s[3]), int(s[4]), int(s[5]), tzinfo=timezone.utc) \
            + timedelta(days=int(s[2]) - 1)
        salida.append((ini, k, int(t)))
    return salida


def _horas(desde, hasta):
    h = desde.replace(minute=0, second=0, microsecond=0)
    while h <= hasta:
        yield h
        h += timedelta(hours=1)


def lista_infrarrojo(ahora, minutos=65):
    desde = ahora - timedelta(minutes=minutos)
    todo = []
    for h in _horas(desde, ahora):
        todo += _listar(f"ABI-L2-CMIPF/{h:%Y/%j/%H}/OR_ABI-L2-CMIPF-M6C13")
    return sorted(x for x in todo if desde <= x[0] <= ahora)


def _escala(v, bruto):
    at = v.attrs
    x = bruto.astype(np.float64)
    if at.get("_Unsigned", b"") in (b"true", "true") and bruto.dtype.kind == "i":
        x = bruto.view(bruto.dtype.str.replace("i", "u")).astype(np.float64)
    fs = np.ravel(at.get("scale_factor", 1.0))[0]
    fo = np.ravel(at.get("add_offset", 0.0))[0]
    return x * fs + fo


def _ventana(f, lat, lon):
    """Lee solo el rectangulo del disco que cubre esos puntos: (temperatura en K, malos, fila y columna de cada punto)."""
    p = f["goes_imager_projection"].attrs
    req = float(np.ravel(p["semi_major_axis"])[0])
    rpol = float(np.ravel(p["semi_minor_axis"])[0])
    hh = float(np.ravel(p["perspective_point_height"])[0]) + req
    lon0 = np.radians(float(np.ravel(p["longitude_of_projection_origin"])[0]))
    e2 = 1 - (rpol / req) ** 2
    latc = np.arctan((rpol / req) ** 2 * np.tan(lat))
    rc = rpol / np.sqrt(1 - e2 * np.cos(latc) ** 2)
    sx = hh - rc * np.cos(latc) * np.cos(lon - lon0)
    sy = -rc * np.cos(latc) * np.sin(lon - lon0)
    sz = rc * np.sin(latc)
    y = np.arctan(sz / sx)
    x = np.arcsin(-sy / np.sqrt(sx ** 2 + sy ** 2 + sz ** 2))
    vx, vy = f["x"], f["y"]
    cx = (x - np.ravel(vx.attrs["add_offset"])[0]) / np.ravel(vx.attrs["scale_factor"])[0]
    cy = (y - np.ravel(vy.attrs["add_offset"])[0]) / np.ravel(vy.attrs["scale_factor"])[0]
    i0, i1 = int(cy.min()) - 2, int(cy.max()) + 3
    j0, j1 = int(cx.min()) - 2, int(cx.max()) + 3
    v = f["CMI"]
    bruto = v[i0:i1, j0:j1]
    t = _escala(v, bruto)
    malo = bruto == np.ravel(v.attrs["_FillValue"])[0]
    t[malo] = 300.0
    return t, malo, cy - i0, cx - j0


def leer_infrarrojo(clave, tam):
    """Temperatura de brillo (grados C): rejilla de analisis y rejilla fina para mostrar."""
    with h5py.File(ArchivoRemoto(BUCKET + clave, tam), "r") as f:
        lon, lat = np.meshgrid(*[np.radians(q) for q in _ejes(DETALLE)])
        t, malo, cy, cx = _ventana(f, lat, lon)
    fina = map_coordinates(t, [cy, cx], order=3, mode="nearest") - 273.15
    t = fina.reshape(ALTO, DETALLE, ANCHO, DETALLE).mean((1, 3))
    return t.astype(np.float32), float(malo.mean()), fina.astype(np.float32)


def leer_banda(ini, banda, caja):
    """Otra banda de la misma imagen (empezo en `ini`), solo dentro de `caja` = (sur, oeste, norte, este).

    Grados C en la rejilla de analisis, con nan fuera de la caja."""
    todo = _listar(f"ABI-L2-CMIPF/{ini:%Y/%j/%H}/OR_ABI-L2-CMIPF-M6{banda}")
    x = [q for q in todo if abs((q[0] - ini).total_seconds()) < 120]
    if not x:
        raise RuntimeError(f"la banda {banda} todavia no esta")
    s, o, n, e = caja
    c0, f1 = (int(round(float(v))) for v in a_pixel(s, o))
    c1, f0 = (int(round(float(v))) for v in a_pixel(n, e))
    f0, f1, c0, c1 = max(0, f0), min(ALTO, f1), max(0, c0), min(ANCHO, c1)
    with h5py.File(ArchivoRemoto(BUCKET + x[0][1], x[0][2], 1 << 16), "r") as f:
        lon, lat = np.meshgrid(np.radians(LONS[c0:c1]), np.radians(LATS[f0:f1]))
        t, malo, cy, cx = _ventana(f, lat, lon)
    if malo.mean() > 0.02:
        raise RuntimeError(f"la banda {banda} llego incompleta")
    r = np.full((ALTO, ANCHO), np.nan, np.float32)
    r[f0:f1, c0:c1] = map_coordinates(t, [cy, cx], order=1, mode="nearest") - 273.15
    return r


BANDAS = ("C11", "C15")  # 8,4 y 12,3 micras
CAJA = (-4.7, -81.3, -2.0, -78.0)  # las ciudades y lo que puede llegarles en una hora


def leer_bandas(ini, caja=CAJA):
    """Las dos bandas que ayudan a saber si la nube llueve, o None si alguna no esta: la app sigue sin ellas."""
    try:
        with ThreadPoolExecutor(2) as ex:
            return list(ex.map(lambda b: leer_banda(ini, b, caja), BANDAS))
    except Exception as e:
        print("bandas no disponibles:", repr(e)[:120])
        return None


def leer_rayos(desde, hasta):
    """Destellos GLM dentro de la zona: arreglo (minutos antes de `hasta`, lat, lon)."""
    todo = []
    for h in _horas(desde, hasta):
        todo += _listar(f"GLM-L2-LCFA/{h:%Y/%j/%H}/")
    todo = [x for x in todo if desde <= x[0] <= hasta]

    def uno(x):
        try:
            with h5py.File(io.BytesIO(pedir(BUCKET + x[1])), "r") as f:
                la = _escala(f["flash_lat"], f["flash_lat"][:])
                lo = _escala(f["flash_lon"], f["flash_lon"][:])
        except Exception:
            return None
        d = (la > SUR) & (la < NORTE) & (lo > OESTE) & (lo < ESTE)
        m = (hasta - x[0]).total_seconds() / 60
        return np.column_stack([np.full(d.sum(), m), la[d], lo[d]])

    with ThreadPoolExecutor(16) as ex:
        partes = list(ex.map(uno, todo))
    buenas = [p for p in partes if p is not None]
    return (np.vstack(buenas) if buenas else np.zeros((0, 3))), len(buenas), len(todo)
