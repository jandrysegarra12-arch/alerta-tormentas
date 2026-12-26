"""Genera app/public/edificios/*.json: toda la ciudad con los contornos libres de Microsoft (ODbL).

Uso: python edificios.py [carpeta con las descargas]
Donde hay casas hay un volumen: por manzana se toma el edificio real mas grande y se amplia hasta cubrir
lo construido en ella. Asi la ciudad sale completa sin cargar decenas de miles de piezas. Las alturas son decorativas.
"""
import csv, glob, gzip, io, json, math, os, random, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from scipy.ndimage import binary_closing, binary_dilation, gaussian_filter, label

from analisis import LUGARES

AQUI = os.path.dirname(os.path.abspath(__file__))
SALIDA = os.path.join(AQUI, "..", "app", "public", "edificios")
CARPETA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(AQUI, "msb")
RADIO, PIEZAS = 6500, 1250  # m alrededor del centro, y piezas por ciudad
KX, KY = 111000, 110600


def bajar():
    if glob.glob(os.path.join(CARPETA, "*.gz")):
        return
    os.makedirs(CARPETA, exist_ok=True)

    def clave(la, lo, z=9):
        n = 2 ** z
        x, y = int((lo + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
        return "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(z - 1, -1, -1)).lstrip("0")

    d = RADIO / KX
    quiero = {clave(la + a, lo + b) for _, la, lo in LUGARES.values() for a in (-d, d) for b in (-d, d)}
    idx = urllib.request.urlopen("https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv", timeout=60).read().decode()
    filas = [r for r in csv.DictReader(io.StringIO(idx)) if r["Location"] in ("Ecuador", "Peru") and r["QuadKey"].lstrip("0") in quiero]

    def uno(r):
        with open(os.path.join(CARPETA, r["Location"] + r["QuadKey"] + ".gz"), "wb") as f:
            f.write(urllib.request.urlopen(r["Url"], timeout=100).read())
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(uno, filas))


def rectangulo(p):
    """Rectangulo de area minima que encierra el contorno: centro, ejes y lados."""
    mejor = None
    for a, b in zip(p, np.roll(p, -1, 0)):
        v = b - a
        n = np.hypot(*v)
        if n < 1:
            continue
        u = v / n
        w = np.array([-u[1], u[0]])
        x, y = p @ u, p @ w
        l1, l2 = np.ptp(x), np.ptp(y)
        if mejor is None or l1 * l2 < mejor[0]:
            mejor = (l1 * l2, u * (x.max() + x.min()) / 2 + w * (y.max() + y.min()) / 2, u, w, l1, l2)
    return mejor


def main():
    bajar()
    cerca = {k: [] for k in LUGARES}
    for f in glob.glob(os.path.join(CARPETA, "*.gz")):
        for linea in gzip.open(f, "rt", encoding="utf-8"):
            c = json.loads(linea)["geometry"]["coordinates"][0]
            for k, (_, la, lo) in LUGARES.items():
                x, y = (c[0][0] - lo) * KX, (c[0][1] - la) * KY
                if x * x + y * y < RADIO ** 2:
                    cerca[k].append(np.array([((q[0] - lo) * KX, (q[1] - la) * KY) for q in c[:-1]]))
    for k, (_, la, lo) in LUGARES.items():
        E = cerca[k]
        cen = np.array([e.mean(0) for e in E])
        area = np.array([abs(np.sum(e[:, 0] * np.roll(e[:, 1], -1) - np.roll(e[:, 0], -1) * e[:, 1])) / 2 for e in E])
        # mancha urbana: zonas densas unidas al centro
        n = 2 * RADIO // 50
        h, _, _ = np.histogram2d(cen[:, 1], cen[:, 0], bins=n, range=[[-RADIO, RADIO]] * 2, weights=area)
        densa = binary_closing(gaussian_filter(h, 1.2) / 2500 > 0.075, iterations=3)
        marca, _ = label(binary_dilation(densa, iterations=2))
        m = n // 2
        ids = np.bincount(marca[m - 6:m + 6, m - 6:m + 6].ravel(), minlength=marca.max() + 1)
        ids[0] = 0
        celda = lambda q: np.clip(((q + RADIO) / 50).astype(int), 0, n - 1)
        dentro = (marca == ids.argmax())[celda(cen[:, 1]), celda(cen[:, 0])]
        r = float(np.percentile(np.hypot(*cen[dentro].T), 97))
        # lado de la manzana: el menor que no pase del numero de piezas
        lado = 30
        while True:
            c = np.floor(cen / lado).astype(int)
            cl = {}
            for i in np.nonzero(dentro)[0]:
                cl.setdefault((c[i, 0], c[i, 1]), []).append(i)
            if len(cl) <= PIEZAS:
                break
            lado += 3
        rnd, piezas = random.Random(k), []
        for (cx, cy), l in cl.items():
            i = max(l, key=lambda q: area[q])
            q = rectangulo(E[i])
            if q is None:
                continue
            _, _, u, w, l1, l2 = q
            meta = np.clip(sum(area[j] for j in l) * 1.6, (0.66 * lado) ** 2, (0.88 * lado) ** 2)  # patios y aceras incluidos
            f = max(1.0, math.sqrt(meta / max(l1 * l2, 1)))
            l1, l2 = max(l1, min(l1 * f, 1.15 * lado)), max(l2, min(l2 * f, 1.15 * lado))
            if min(l1, l2) < 0.5 * lado:
                l1, l2 = max(l1, 0.5 * lado), max(l2, 0.5 * lado)
            p = np.average(cen[l], axis=0, weights=area[l] + 1)
            dist = math.hypot(*p) / r
            alto = rnd.uniform(5, 9) + rnd.random() ** 2.4 * 34 * max(0, 1 - dist * 1.5) ** 1.2
            esq = [p + u * a * l1 / 2 + w * b * l2 / 2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            piezas.append([round(alto), rnd.randrange(6)] + [v for x, y in esq for v in (round(x / KX * 1e6), round(y / KY * 1e6))])
        t = json.dumps({"c": [lo, la], "r": round(r), "e": piezas}, separators=(",", ":"))
        with open(os.path.join(SALIDA, k + ".json"), "w") as f:
            f.write(t)
        print(f"{k:12s} casas {int(dentro.sum()):6d}  piezas {len(piezas)}  manzana {lado} m  radio {r:.0f} m  {len(t) // 1024} KB ({len(gzip.compress(t.encode())) // 1024} comprimido)")


if __name__ == "__main__":
    main()
