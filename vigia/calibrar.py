"""Ajuste semanal de la probabilidad del dia y de la noche con lo que de verdad paso, sin que nadie intervenga.

Cada semana compara lo que anuncio la app con lo que observaron los aeropuertos y las estaciones del INAMHI. Solo corrige si,
al predecir cada semana con las demas, el error baja; si no, deja todo como esta. La correccion tiene un limite."""
from collections import Counter
from datetime import date

import numpy as np

import ajuste

MIN_CASOS, MIN_SEMANAS, MIN_HORAS = 60, 3, 8
z_de = lambda p: ajuste.logit(min(max(p / 100, 0.02), 0.98))
error = lambda z, y: float(np.logaddexp(0, z) - y * z)


def _mezcla(z, f, y, prueba):
    """Peso que ganaria la proporcion de los 212 pronosticos junto a la probabilidad de la app. Sin datos, ninguno."""
    X, b0 = np.stack([np.ones_like(z), z, f], 1), np.array([0.0, 1.0, 0.0])
    freno, b = np.diag([4.0, 16.0, 16.0]), b0.copy()
    for _ in range(25):
        p = ajuste._s(X @ b)
        b = b + np.linalg.solve((X * (p * (1 - p))[:, None]).T @ X + freno, X.T @ (y - p) - freno @ (b - b0))
    return prueba @ b


def calibrar(filas, lugares):
    """filas: {dia, parte, lugar, fuente, p, moja, n, conjunto}. Devuelve, para el dia ("d") y la noche ("n"), si se corrige y cuanto."""
    r, lugares = {}, list(lugares)
    for parte in "dn":
        l = [f for f in filas if f["parte"] == parte and f["fuente"] == "base" and f["p"] is not None and f["n"] >= MIN_HORAS and f["lugar"] in lugares]
        ep = [(f["lugar"], "%d-%02d" % date.fromisoformat(f["dia"]).isocalendar()[:2], z_de(f["p"]), float(f["moja"] > 0), 1.0) for f in l]
        semanas = Counter(e[1] for e in ep)
        x = r[parte] = dict(n=len(ep), semanas=len(semanas), llovio=int(sum(e[3] for e in ep)), activo=False)
        if len(ep) < MIN_CASOS or len(semanas) < MIN_SEMANAS:
            continue
        antes = sum(error(e[2], e[3]) for e in ep)
        despues = 0.0
        for s in semanas:
            c = ajuste._ajustar([e for e in ep if e[1] != s], lugares)
            despues += sum(error(e[2] + c[e[0]], e[3]) for e in ep if e[1] == s)
        x.update(antes=round(antes / len(ep), 4), despues=round(despues / len(ep), 4))
        if despues < antes * 0.99:
            x.update(activo=True, corre={k: round(v, 3) for k, v in ajuste._ajustar(ep, lugares).items()})
        # los 212 pronosticos se prueban con los mismos dias: el resultado queda en el panel y no cambia nada por si solo
        con = [(e, sum(v[0] * v[2] for v in f["conjunto"].values()) / sum(v[2] for v in f["conjunto"].values())) for e, f in zip(ep, l) if f.get("conjunto")]
        if len(con) >= MIN_CASOS:
            z, y, f, s = np.array([e[2] for e, _ in con]), np.array([e[3] for e, _ in con]), np.array([z_de(q) for _, q in con]), np.array([e[1] for e, _ in con])
            m = np.concatenate([[error(a, b) for a, b in zip(_mezcla(z[s != q], f[s != q], y[s != q], np.stack([np.ones((s == q).sum()), z[s == q], f[s == q]], 1)), y[s == q])] for q in sorted(set(s))])
            x["conjunto"] = dict(n=len(con), antes=round(float(np.mean([error(a, b) for a, b in zip(z, y)])), 4), despues=round(float(m.mean()), 4))
    return r
