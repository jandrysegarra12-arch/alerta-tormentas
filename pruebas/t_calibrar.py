# el ajuste semanal: corrige un sesgo real, no toca nada si no hace falta ni con pocos datos
import sys, json; sys.path.insert(0, "vigia"); import numpy as np, ajuste, calibrar, fuentes, marcador, vigia as v
from datetime import date, timedelta, datetime, timezone
mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else x)
L = list(v.LUGARES); g = np.random.default_rng(5); E = ["santa-rosa", "cuenca", "huaquillas", "portovelo"]
def datos(dias, sesgo, util=False, n=11):
    F = []
    for i in range(dias):
        d = (date(2027, 1, 4) + timedelta(days=i)).isoformat()
        for k in E:
            z = float(np.clip(g.normal(-0.3, 1.0), -3, 3)); real = z + sesgo.get(k, 0) + (extra := float(g.normal(0, 1.2)) if util else 0.0); y = g.random() < ajuste._s(real)
            f = float(ajuste._s(real)); F.append(dict(dia=d, parte="d", lugar=k, fuente="base", p=round(100 * float(ajuste._s(z))), moja=int(y) * 4, n=n, conjunto={"A": [round(100 * f), 3.0, 50], "B": [round(100 * f), 2.0, 31]}))
            F.append(dict(F[-1], fuente="app"))
    return F
r = calibrar.calibrar([], L); ok("sin datos no cambia", not r["d"]["activo"] and r["d"]["n"] == 0 and not r["n"]["activo"], r)
r = calibrar.calibrar(datos(10, {k: -1.5 for k in E}), L); ok("con pocos dias no cambia", not r["d"]["activo"] and r["d"]["n"] == 40, r)
r = calibrar.calibrar(datos(40, {}, n=5), L); ok("no cuenta los dias mal observados", r["d"]["n"] == 0, r)
R = [calibrar.calibrar(datos(60, {}), L)["d"] for _ in range(20)]; m = [max(map(abs, x["corre"].values())) for x in R if x["activo"]]; ok("si ya esta bien, casi nunca cambia", len(m) <= 6 and (not m or max(m) < 0.7), m); print("   se activo", len(m), "de 20; mayor cambio", max(m, default=0))
R = [calibrar.calibrar(datos(60, {k: -1.2 for k in E}), L)["d"] for _ in range(10)]; ok("si exagera en todas, corrige", all(x["activo"] for x in R) and -1.5 <= np.mean([x["corre"]["cuenca"] for x in R]) < -0.7 and np.mean([x["corre"]["machala"] for x in R]) < -0.4, [x.get("corre") for x in R][:2]); print("   cuenca", np.round(np.mean([x["corre"]["cuenca"] for x in R]), 2), "machala (sin estacion)", np.round(np.mean([x["corre"]["machala"] for x in R]), 2), "error", R[0]["antes"], "->", R[0]["despues"])
x = calibrar.calibrar(datos(60, {}, True), L)["d"]["conjunto"]; ok("detecta si los 212 pronosticos ayudan", x["despues"] < x["antes"], x); print("  ", x)
# se aplica en la probabilidad del dia
M = np.full((len(fuentes.MODELOS), 180), 0.3); a = fuentes.dia(M, 0, "cuenca"); fuentes.CORRE["d"] = {"cuenca": -1.0}; b = fuentes.dia(M, 0, "cuenca"); c = fuentes.dia(M, 0, "machala"); fuentes.CORRE["d"] = {}; ok("la correccion baja solo lo que debe", b["prob"] < a["prob"] and b["noche"] == a["noche"] and c["prob"] == fuentes.dia(M, 0, "machala")["prob"], (a, b))
# una vez por semana, y si el servidor falla se conserva lo anterior
n = [0]; J = json.loads(json.dumps(datos(60, {k: -1.2 for k in E})))
def api(r, d=None): n[0] += 1; return J
v.api = api; t = datetime(2027, 3, 10, 15, tzinfo=timezone.utc); c1 = v.calibracion(None, t); ok("primera vez calcula", n[0] == 1 and c1["semana"] == "2027-10" and fuentes.CORRE["d"].get("cuenca", 0) < -0.5, c1); json.dumps(c1)
c2 = v.calibracion(dict(calibrado=c1), t + timedelta(days=2)); ok("la misma semana no vuelve a calcular", n[0] == 1 and c2 is c1 and fuentes.CORRE["d"] == c1["d"]["corre"]); c3 = v.calibracion(dict(calibrado=c1), datetime(2027, 3, 15, 6, tzinfo=timezone.utc)); ok("espera a las 3 de la mañana", n[0] == 1 and c3 is c1); c3 = v.calibracion(dict(calibrado=c1), datetime(2027, 3, 15, 9, tzinfo=timezone.utc)); ok("la semana siguiente si", n[0] == 2 and c3["semana"] == "2027-11", c3["semana"])
def cae(r, d=None): raise OSError("x")
v.api = cae; v.FALLAS.clear(); c4 = v.calibracion(dict(calibrado=c1), t + timedelta(days=9)); ok("si falla, conserva la anterior", c4 is c1 and fuentes.CORRE["d"] == c1["d"]["corre"] and v.FALLAS == ["calibrar"], c4)
# marcador: guarda la probabilidad mostrada y la de antes de corregir
fuentes.CORRE["d"] = {"cuenca": -1.0}; marcador._open_meteo = marcador._yr = lambda *a: iter(()); marcador._conjunto = lambda *a: {}
q = marcador.anotar({"cuenca": ("Cuenca", 0, 0), "machala": ("Machala", 0, 0)}, {k: dict(dias=[dict(fecha="2027-03-10", prob=30, noche=20)]) for k in ("cuenca", "machala")}, datetime(2027, 3, 10, 10, 5, tzinfo=timezone.utc)); f = {(x["lugar"], x["fuente"]): x["p"] for x in q["filas"]}
ok("anota las dos", f == {("cuenca", "app"): 30, ("cuenca", "base"): 54, ("machala", "app"): 30, ("machala", "base"): 30}, f); print("total mal", mal)
