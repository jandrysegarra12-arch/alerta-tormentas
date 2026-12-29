"""Lluvia en este momento y en la proxima hora, con correccion automatica.

1. Punto de partida: probabilidad segun el tope de la nube, los rayos y los modelos, ajustada con lo observado en los
   aeropuertos de Santa Rosa y Cuenca.
2. Correccion aprendida: cada respuesta de la gente y cada observacion de aeropuerto se guarda con lo que veia el
   satelite. Con ellas se corrige cada ciudad. Solo se usa si acierta mas que el punto de partida en dias que no vio.
3. Correccion inmediata: las respuestas de los ultimos 40 minutos mueven la estimacion de ahora y se diluyen despues.
"""
import json
from collections import defaultdict

import numpy as np

PESOS = (-0.869, 0.41, 0.845, -0.169, 0.413)  # constante, frio de la nube, rayos a 15 km, rayos a 30 km, modelos
LLUEVE = 0.4  # desde aqui se dice "lluvia probable"
MIN_EPISODIOS, MIN_DIAS = 25, 6
TOPE_AJUSTE = 1.5
_s = lambda z: 1 / (1 + np.exp(-np.clip(z, -30, 30)))
logit = lambda p: float(np.log(p / (1 - p)))


def rasgos(tope, r15, r30, pm):
    """pm: probabilidad de lluvia de esa hora segun los modelos (0 a 1)."""
    return np.array([1.0, np.clip(-(tope + 40) / 10, -3, 3), np.log1p(min(r15, 20)), np.log1p(min(r30, 40)), logit(min(max(pm, 0.01), 0.9))])


def partida(z):
    """z = {tope, r15, r30, pm} como se guarda junto a cada respuesta."""
    return float(rasgos(z["tope"], z["r15"], z["r30"], z["pm"]) @ np.array(PESOS))


# ---------- correccion aprendida ----------
def confianza(filas):
    """Que tanto coincide cada persona con los demas (y con el aeropuerto) en la misma ciudad y media hora."""
    grupos, conf = defaultdict(list), defaultdict(lambda: 0.8)
    for f in filas:
        grupos[f["lugar"], f["t"] // 1800].append(f)
    for _ in range(4):  # quien ya se vio que falla pesa menos al juzgar a los demas
        bien, total = defaultdict(float), defaultdict(float)
        for g in grupos.values():
            for f in g:
                otros = [(2.4 if o["origen"] == "aeropuerto" else conf[o["quien"]], bool(o["v"])) for o in g if o["quien"] != f["quien"]]
                suma = sum(w for w, _ in otros)
                acuerdo = sum(w for w, v in otros if v == bool(f["v"]))
                if suma > 0.2:
                    total[f["quien"]] += min(suma, 1)
                    bien[f["quien"]] += min(suma, 1) * acuerdo / suma
        # empieza en 0,8 y se mueve con las coincidencias; quien falla siempre deja de contar
        conf = defaultdict(lambda: 0.8, {q: float(np.clip(2 * (bien[q] + 4 * 0.9) / (n + 4) - 1, 0, 1)) for q, n in total.items()})
    return conf


def episodios(filas, conf):
    """Junta las respuestas de una ciudad en la misma hora: diez respuestas a la misma lluvia cuentan como un caso."""
    g = defaultdict(list)
    for f in filas:
        if f["z"]:
            g[f["lugar"], f["t"] // 3600].append(f)
    sal = []
    for (lugar, h), l in g.items():
        w = np.array([1.0 if f["origen"] == "aeropuerto" else conf[f["quien"]] for f in l])
        if w.sum() < 0.3:
            continue
        # quien abre la app por su cuenta suele hacerlo cuando llueve: ese dato pesa menos que el pedido
        pedido = any(f["origen"] != "app" for f in l)
        sal.append((lugar, h, float(np.mean([partida(json.loads(f["z"])) for f in l])), float((w * [bool(f["v"]) for f in l]).sum() / w.sum()),
                    1.0 if pedido else 0.3, pedido))
    return sal


def _ajustar(ep, lugares):
    """Corrimiento general y por ciudad (regresion logistica con freno: sin datos, cero)."""
    n = len(lugares) + 1
    A = np.zeros((len(ep), n))
    A[:, 0] = 1
    for i, e in enumerate(ep):
        A[i, 1 + lugares.index(e[0])] = 1
    z, y, w = (np.array([e[k] for e in ep], float) for k in (2, 3, 4))
    b, freno = np.zeros(n), np.eye(n) / 0.6 ** 2
    for _ in range(25):
        p = _s(z + A @ b)
        paso = np.linalg.solve((A * (w * p * (1 - p))[:, None]).T @ A + freno, A.T @ (w * (y - p)) - freno @ b)
        b += paso
        if np.abs(paso).max() < 1e-6:
            break
    return {k: float(np.clip(b[0] + b[1 + i], -TOPE_AJUSTE, TOPE_AJUSTE)) for i, k in enumerate(lugares)}


def aprender(filas, lugares):
    """{activo, corre: {ciudad: corrimiento}, n, dias, gente, conf}. Se comprueba dejando dias fuera."""
    lugares = list(lugares)
    filas = [f for f in filas if f["lugar"] in lugares]
    conf = confianza(filas)
    ep = episodios(filas, conf)
    dia = np.array([(e[1] - 5) // 24 for e in ep])
    fuertes = np.array([e[5] for e in ep], bool)
    r = dict(activo=False, corre={k: 0.0 for k in lugares}, n=int(len(ep)), dias=int(len(set(dia))) if ep else 0,
             gente=len({f["quien"] for f in filas if f["origen"] != "aeropuerto"}), conf=conf)
    if fuertes.sum() < MIN_EPISODIOS or r["dias"] < MIN_DIAS:
        return r
    antes = despues = 0.0
    orden = {d: i % 6 for i, d in enumerate(sorted(set(dia)))}
    parte = np.array([orden[d] for d in dia])
    perdida = lambda z, y: float(np.logaddexp(0, z) - y * z)
    for k in range(6):
        fuera = [e for e, q in zip(ep, parte) if q == k and e[5]]
        c = _ajustar([e for e, q in zip(ep, parte) if q != k], lugares)
        antes += sum(perdida(e[2], e[3]) for e in fuera)
        despues += sum(perdida(e[2] + c[e[0]], e[3]) for e in fuera)
    r.update(antes=round(antes / fuertes.sum(), 4), despues=round(despues / fuertes.sum(), 4))
    if despues < antes * 0.99:
        r.update(activo=True, corre=_ajustar(ep, lugares))
    return r


# ---------- correccion inmediata ----------
def recientes(filas, lugar, ahora, conf):
    """Empuje de las respuestas de los ultimos 40 min y su resumen: la ultima de cada persona."""
    ult = {}
    for f in sorted(filas, key=lambda f: f["t"]):
        if f["lugar"] == lugar and 0 <= ahora - f["t"] <= (3300 if f["origen"] == "aeropuerto" else 2400):
            ult[f["quien"]] = f
    empuje, gente = 0.0, [f for f in ult.values() if f["origen"] != "aeropuerto"]
    for f in ult.values():
        w = 2.2 if f["origen"] == "aeropuerto" else 1.4 * conf[f["quien"]]
        empuje += (1 if f["v"] else -1) * w * np.exp(-(ahora - f["t"]) / 60 / 30)
    return float(np.clip(empuje, -4, 4)), dict(n=len(gente), si=sum(bool(f["v"]) for f in gente), fuerte=sum(f["v"] == 2 for f in gente))


def confirmada(filas, lugar, ahora, conf):
    """Personas que confirman lluvia fuerte sin que haga falta el satelite, o 0. Pide cinco, desde tres redes como minimo, y mayoria."""
    ult = {}
    for f in sorted(filas, key=lambda f: f["t"]):
        if f["lugar"] == lugar and f["origen"] != "aeropuerto" and 0 <= ahora - f["t"] <= 2400 and conf[f["quien"]] >= 0.4:
            ult[f["quien"]] = f
    si = [f for f in ult.values() if f["v"]]
    fuerte = [f for f in si if f["v"] == 2]
    redes = {f.get("ip") for f in fuerte} - {None}
    return len(si) if len(fuerte) >= 5 and len(redes) >= 3 and len(fuerte) * 2 > len(ult) else 0


def aciertos(filas):
    """Cuantas veces avisaba la app cuando llovio, y cuantas llovio cuando avisaba. Un caso por ciudad y hora.

    Cuenta lo que decia la app antes de la primera respuesta de esa hora ("av"), para no medirse con la propia respuesta."""
    g = defaultdict(list)
    for f in filas:
        z = json.loads(f["z"]) if f["z"] else {}
        if "av" in z:
            g[f["lugar"], f["t"] // 3600].append((f["t"], bool(f["v"]), bool(z["av"])))
    r = dict(casos=len(g), llovio=0, avisaba=0, ambas=0, desde=min((min(l)[0] for l in g.values()), default=None))
    for l in g.values():
        ll, av = sum(v for _, v, _ in l) * 2 >= len(l), min(l)[2]
        r["llovio"] += ll; r["avisaba"] += av; r["ambas"] += ll and av
    return r


def proxima_hora(topes, r15, r30, pms, corre=0.0, empuje=0.0):
    """Probabilidad ahora y a 10, 20 ... 60 min. topes y pms: 7 valores."""
    p = []
    for i, (t, pm) in enumerate(zip(topes, pms)):
        baja = np.exp(-i / 3)  # rayos y respuestas dicen cada vez menos del futuro
        x = rasgos(t, r15 * baja, r30 * baja, pm)
        p.append(float(_s(x @ np.array(PESOS) + corre + empuje * baja)))
    return p
