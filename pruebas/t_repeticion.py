# repite 185 revisiones reales (28 al 30 de diciembre de 2026) con el codigo actual: cuantos avisos saldrian y si llegan antes de la lluvia.
# Los limites son los de la version aprobada. Si un cambio los empeora, no se publica: primero no perder lluvias y despues no avisar de mas
import collections, copy, gzip, json, sys; sys.path.insert(0, "vigia")
import ajuste, comunicados, inundacion, vigia
from datetime import datetime, timedelta, timezone
EC = timezone(timedelta(hours=-5)); D = json.loads(gzip.open("pruebas/datos/momentos.json.gz").read()); mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else x)
inundacion.aviso = lambda *a: (None, None); comunicados.avisos = lambda *a: ([], None); comunicados.pendientes = lambda *a: []
# personas de ejemplo: las combinaciones de opciones que existen, sin datos de nadie
U = {"vive en Machala": dict(lugares=["machala"]), "vive en Santa Rosa y sigue Machala": dict(lugares=["santa-rosa", "machala"]), "solo fuertes, tres ciudades": dict(lugares=["machala", "santa-rosa", "el-guabo"], minimo=3), "con silencio": dict(lugares=["machala"], silencio=[22, 6]), "Cuenca": dict(lugares=["cuenca"])}
previo, antes, linea, activo, van, T = {}, None, collections.defaultdict(list), {}, collections.defaultdict(collections.Counter), []; nadie = dict(si=0, n=0, fuerte=0)
for m in D["momentos"]:
    t = datetime.fromisoformat(m["t"]); T.append(t)
    if antes and (t - antes).total_seconds() > 7200: previo = {}
    antes = t; e = dict(lugares=copy.deepcopy(m["lugares"]))
    for k, l in e["lugares"].items():
        q = m["pide"][k]; l["h60"] = [int(round(100 * x)) for x in ajuste.proxima_hora(q["topes"], q["r15"], q["r30"], q["pms"], 0, 0, q["nube"])]
        l["tipo"], l["titulo"], l["texto"] = vigia.mensaje(l["nombre"], l, t); vigia.rematar(l, l["nombre"], None, nadie, t)
    env = vigia.decidir_avisos(e, previo, t); previo = dict(avisos=e["avisos"], otros=e["otros"], inamhi_avisadas={}, resumen=None)
    for x in env:
        if x["tipo"] == "tormenta": linea[x["lugar"]].append(t)
    for k, x in e["avisos"].items(): activo[t, k] = x["nivel"]
    for n, u in U.items():
        for tipo in vigia.para(u, env, t.astimezone(EC).hour, e["avisos"], t): van[n][f"{t.astimezone(EC):%d}", tipo] += 1
llovio = con = 0
for s, lugar, v in D["reportes"]:
    q = datetime.fromtimestamp(s, timezone.utc); hay = [x for x in T if x <= q]
    if not v or not hay or q > T[-1] + timedelta(minutes=12): continue
    si = activo.get((hay[-1], lugar), 0) >= 2 or any(timedelta(0) <= q - x <= timedelta(hours=4) for x in linea[lugar]); llovio += 1; con += si; print(f"   {q.astimezone(EC):%d %H:%M} {lugar:11}", "avisada" if si else "SIN AVISO")
for n, c in van.items(): print(f"   {n}: {sum(c.values())} avisos en tres días", dict(sum((collections.Counter({k[1]: v}) for k, v in c.items()), collections.Counter())))
total = sum(sum(c.values()) for c in van.values()); print("   lluvias avisadas", con, "de", llovio, "| avisos en total", total)
LLUVIAS, AVISOS = 13, 24  # version aprobada el 30 de diciembre de 2026
ok("no se pierden lluvias que antes se avisaban", con >= LLUVIAS, (con, LLUVIAS)); ok("no salen más avisos que en la versión aprobada", total <= AVISOS, (total, AVISOS)); print("total mal", mal)
