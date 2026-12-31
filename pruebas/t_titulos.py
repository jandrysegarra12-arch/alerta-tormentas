# el titulo, la probabilidad y el aviso nunca se contradicen: todas las combinaciones de tormenta, reportes, estacion y revision de la IA
import sys, itertools, copy; sys.path.insert(0, "vigia"); import vigia, revisor; from datetime import datetime, timezone, timedelta
A = datetime(2026, 12, 31, 1, 24, tzinfo=timezone.utc); n = 0; mal = {}; vistos = {}
def falla(que, *x): mal.setdefault(que, []).append(x)
base = dict(nivel=1, tope=-52, mmh=0, eta=None, dist=40, rayos30=0, rayos15=0, rayo_km=90, vel=20, rumbo="norte", tend=0, donde="oeste", dura=None, dura_min=False, resto=False, grado=0, brote=False, nombre="Machala")
formas = dict(nada={}, resto=dict(eta=0, dist=0, resto=True), encima=dict(nivel=2, eta=0, dist=0, dura=60, grado=2), fuerte=dict(nivel=3, eta=0, dist=0, dura=60, grado=3), viene=dict(nivel=2, eta=40, dist=30, dura=60, grado=2), borde=dict(nivel=2, eta=0, dist=0, dura=60, grado=1, clase="exterior"),
    viene_borde=dict(nivel=2, eta=40, dist=30, dura=60, grado=1, clase="exterior"), borde_activa=dict(nivel=2, eta=0, dist=0, dura=60, grado=2, clase="exterior", activa=20), viene_activa=dict(nivel=2, eta=20, activa=50, dist=20, dura=60, grado=2),
    rayo=dict(nivel=3, eta=None, dist=12, rayos15=4, rayos30=6, rayo_km=9), brote=dict(nivel=2, eta=0, dist=0, brote=True, grado=2), larga=dict(nivel=2, eta=0, dist=0, dura=120, dura_min=True, grado=2))
G = [dict(si=0, n=0, fuerte=0), dict(si=1, n=1, fuerte=1), dict(si=0, n=2, fuerte=0), dict(si=3, n=3, fuerte=0)]; O = [None, dict(hora="2026-12-31T01:20:00+00:00", lluvia=0, fuente="INAMHI", texto="Sin lluvia", mm=0), dict(hora="2026-12-31T01:20:00+00:00", lluvia=3, fuente="INAMHI", texto="Lluvia fuerte", mm=18), dict(hora="2026-12-31T01:00:00+00:00", lluvia=2, texto="Lluvia")]
R = [None, "llueve", "no_llueve", "mantener"]; P = [[5] * 7, [30, 34, 38, 39, 38, 30, 20], [45, 44, 40, 38, 30, 20, 10], [50, 42, 37, 33, 29, 26, 23], [85, 75, 67, 60, 55, 51, 47]]
for (f, x), g, o, r, p, ray in itertools.product(formas.items(), G, O, R, P, (0, 3)):
    e = copy.deepcopy(base) | copy.deepcopy(x) | dict(h60=p, rayos15=ray, rayos30=ray); e["tipo"], e["titulo"], e["texto"] = vigia.mensaje("Machala", e, A)
    e["frase60"] = vigia.frase_hora([q / 100 for q in p], A)
    if r: revisor.aplicar(e, dict(hora=A.isoformat(), decision=r, causa="x", texto="Explicación.", n=1), "Machala")
    vigia.rematar(e, "Machala", o, g, A); imp = vigia.importancia(e); t, pm = e["titulo"], max(p); n += 1; caso = (f, g["si"], g["n"], o and o["texto"], r, pm, ray, t, e["texto"], imp)
    if imp and t.startswith("Sin "): falla("aviso con titulo que niega la lluvia", *caso)
    if e["tipo"] == "nada" and pm >= 40 and r != "no_llueve" and t.startswith("Sin "): falla("probabilidad de 40 o mas y titulo sin lluvia", *caso)
    if "Lluvia probable" in t and pm < 50 or "Posible lluvia" in t and not 40 <= pm < 50: falla("probable y posible cambiados", *caso)
    if "poca probabilidad" in e["texto"] and "Antes, poca" not in e["texto"] and pm >= 40: falla("dice poca probabilidad con 40 o mas", *caso)
    if "Antes, poca" in e["texto"] and p[0] >= 40 or "Antes, lluvia probable" in e["texto"] and p[0] < 50: falla("antes de la zona activa", p[0], *caso)
    if e["llueve"] and ("osible lluvia" in t + e["texto"] or "probable" in t + e["texto"] or "poca probabilidad" in t + e["texto"] or "uede estar lloviendo" in e["texto"]): falla("ya llueve y habla de probabilidad", *caso)
    if e["llueve"] and (not e["frase60"].startswith("Ya llueve, según ") or any(x in e["frase60"].lower() for x in ("puede llover", "probable", "posible", "empezar"))): falla("ya llueve y la proxima hora lo pone en duda", e["frase60"], *caso)
    if not e["llueve"] and "Ya llueve" in e["frase60"]: falla("dice que ya llueve sin que nadie lo observe", e["frase60"], *caso)
    if e.get("frase") and e["llueve"] and "osible" in e["frase"]: falla("frase con posible lluvia y ya llueve", e["frase"], *caso)
    if ("Ya llueve" in e["texto"] or "Ya puede" in e["texto"]) and "empezar" in e["texto"] + e.get("frase", ""): falla("ya llueve y dice cuando empezaria", *caso)
    if "  " in t + e["texto"] or ".." in e["texto"] or "None" in t + e["texto"]: falla("redaccion", *caso)
    vistos.setdefault((f, "gente" if g["si"] else "", o and o["texto"], r == "no_llueve", pm), (t, e["texto"], imp))
    if o and o["lluvia"] and not ("lueve" in t + e["texto"] or "Lluvia" in t): falla("la estacion mide lluvia y no se dice", *caso)
    if ("probable" in e["frase60"].split(".")[0] and pm < 50 and "poco probable" not in e["frase60"] and "lo más probable es que no" not in e["frase60"]): falla("frase", e["frase60"], pm)
print(n, "combinaciones"); [print("MAL ", k, len(v), "\n    ", "\n     ".join(str(y) for y in v[:3])) for k, v in mal.items()]; print("total mal", len(mal))

if len(sys.argv) > 2:
    for k, v in vistos.items():
        if k[2] is None and not k[3] and (k[1] == "" or k[4] == 85): print(k[0], k[1], k[4], "|", v[0], "|", v[1], "| avisa", v[2])
