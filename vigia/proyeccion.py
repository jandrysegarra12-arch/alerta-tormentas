"""Proyeccion de la nube a 10, 20 ... 60 minutos.

No solo desplaza la ultima imagen: estima cuanto se va a enfriar (crecer) o calentar (disiparse) cada zona segun su
temperatura, su tendencia de los ultimos 30 minutos, lo que la rodea y la hora del dia. Los pesos salen de una
regresion con 12 noches y tardes de noviembre y diciembre de 2026 en esta misma zona (ver proyeccion.json).
"""
import json
import os

import numpy as np
import scipy.ndimage as nd

from satelite import KM_PX

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "proyeccion.json")) as _f:
    AJUSTE = json.load(_f)
G = nd.gaussian_filter


def mover(im, ve, vn, horas, km_px=KM_PX):
    """Desplaza la imagen con el campo de movimiento (km/h) durante `horas`."""
    f, c = np.indices(im.shape, dtype=np.float32)
    ve, vn = [nd.zoom(v, (im.shape[0] / v.shape[0], im.shape[1] / v.shape[1]), order=1) if v.shape != im.shape else v for v in (ve, vn)]
    return nd.map_coordinates(im, [f + vn * horas / km_px, c - ve * horas / km_px], order=1, mode="nearest")


def rasgos(L, hora):
    """L: imagenes de hace 30, 20, 10 y 0 minutos, todas llevadas a la posicion actual."""
    T = L[-1]
    a, b, c, e = G(T, 1.5), G(T, 5), G(T, 14), G(T, 32)
    parte = lambda x, u, s: G((x < u).astype(np.float32), s)  # fraccion de nube fria alrededor
    A = [a, a - b, b - c, c - e]
    # tendencia, de la escala chica a la grande
    A += [G(T - L[2], 3), G(T - L[1], 3), G(T - L[0], 3), G(T - L[0], 10), G(T - L[0], 24)]
    # que tan fria es la nube a 7, 15 y 27 km: por ahi se ensancha la tormenta
    A += [nd.minimum_filter(b, r) - b for r in (9, 19, 35)]
    n0, m0, w0, w3 = parte(T, -45, 12), parte(T, -60, 12), parte(T, -45, 25), parte(L[0], -45, 25)
    A += [n0, n0 - parte(L[0], -45, 12), m0, m0 - parte(L[0], -60, 12), w0, w0 - w3, w0 - parte(L[1], -45, 25), (w0 - w3) / (w0 + .02),
          nd.minimum_filter(G(L[0], 5), 25) - nd.minimum_filter(b, 25)]
    A += [np.full_like(T, np.sin(hora / 24 * 2 * np.pi)), np.full_like(T, np.cos(hora / 24 * 2 * np.pi))]
    return np.stack(A, -1).astype(np.float32)


def matriz(R):
    """Rasgos normalizados y su producto con el frio de la nube."""
    a = (R - np.array(AJUSTE["media"], np.float32)) / np.array(AJUSTE["desvio"], np.float32)
    return np.concatenate([np.ones_like(a[..., :1]), a, a[..., 1:] * np.maximum(-a[..., :1], 0)], -1)


def cambio(M, n):
    """Cambio de temperatura esperado a (n+1)*10 minutos."""
    return M @ np.array(AJUSTE["pesos"][n], np.float32)


def compensar(t, n):
    """La regresion encoge las tormentas: se repone el area que tuvieron en promedio."""
    return t - AJUSTE["repone"][n] / (1 + np.exp((t + 38) / 4))


def forma(p):
    """Nube proyectada sin anillos: el interior de la tormenta es al menos tan frio como lo que lo rodea."""
    p = G(p, 3)
    lleno = G(nd.grey_opening(p, size=(27, 27)), 4)
    w = 1 / (1 + np.exp((p + 50) / 3))
    return G(p + w * np.minimum(lleno - p, 0), 1.5)


def proyectar(imagenes, fina, ve, vn, hora):
    """[6 imagenes finas]. `imagenes` = [(hora, T)] cada 10 min; `hora` local decimal. Vacio si faltan imagenes."""
    ult = imagenes[-1][0]
    L = []
    for m in (30, 20, 10, 0):
        x = min(imagenes, key=lambda q: abs((ult - q[0]).total_seconds() / 60 - m))
        dt = (ult - x[0]).total_seconds() / 3600
        if abs(dt * 60 - m) > 4:
            return []
        L.append((mover(x[1], ve, vn, dt) if m else x[1]).astype(np.float32))
    M = matriz(rasgos(L, hora))
    T = L[-1]
    esc = (fina.shape[0] / T.shape[0], fina.shape[1] / T.shape[1])
    subir = lambda q: nd.zoom(q, esc, order=1)
    # la textura de la nube se conserva y se va suavizando; se limita para no arrastrar el borde viejo
    textura = 7 * np.tanh((fina - subir(G(T, 4))) / 7)
    sal = []
    for n in range(6):
        nueva = subir(forma(compensar(T + cambio(M, n), n))) + (0.9 - 0.09 * n) * textura
        # el primer paso sale de la imagen real, para que no haya salto entre lo observado y lo proyectado
        if n == 0:
            nueva = (nueva + fina) / 2
        sal.append(mover(nueva, ve, vn, (n + 1) / 6, KM_PX / esc[1]))
    return sal
