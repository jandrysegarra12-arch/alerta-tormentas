# "Hoy en Machala": el texto fijo del resumen en varias situaciones y la notificacion de las 6
import copy, json, sys; sys.path.insert(0, "vigia"); sys.stdout.reconfigure(encoding="utf-8")
from datetime import datetime, timedelta, timezone
import resumen as R, vigia as V
mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else x)
e = json.load(open("pruebas/datos/estado.json", encoding="utf-8")); EC = R.EC; hoy = datetime.fromisoformat(e["hora"]).astimezone(EC).replace(minute=2, second=0, microsecond=0); D = f"{hoy:%Y-%m-%d}"
def en(h, **c):
    x = copy.deepcopy(e); t = hoy.replace(hour=h); s = t.astimezone(timezone.utc).isoformat()
    x["inundacion"]["h_riesgo"] = s; x["comunicados"].update(h_clases=s, h_luz=s, **c)
    if h < 12:
        for q in x["inundacion"]["noticias"] + x["inundacion"]["redes"] + x["comunicados"].get("luz", []): q["t"] = (t - timedelta(hours=1)).isoformat()
    for q in x["inundacion"]["dias"][:1]: q["fin"] = hoy.replace(hour=18).isoformat()
    return x, t
cl = [dict(titulo="UTMACH: clases virtuales", texto="Solo jornada matutina. Motivo: lluvias.", desde=D, confirmado=True)]
lz = [dict(tipo="programado", fecha=D, desde="08:00", hasta="12:00", seria=True, de="Machala Móvil", url="https://x", t=D + "T01:00-05:00", lugares=[dict(id="a", n="Los Sauces"), dict(id="b", n="Venecia")])]
casos = {"6 h real": en(6), "15 h real": en(15), "6 h clases y corte": en(6, ver=cl, luz=lz), "tranquilo": en(6, luz=[])}
x, _ = casos["6 h clases y corte"]; x["inundacion"].update(noticias=[], redes=[]); x["inamhi"] = {}
x, _ = casos["tranquilo"]; x["inundacion"].update(noticias=[], redes=[], dias=[]); x["inamhi"] = {}; x["pronostico"]["machala"]["ventanas"] = []
r = {n: R.actualizar(copy.deepcopy(x), t) for n, (x, t) in casos.items()}
for n, q in r.items(): print("==", n, len(q["texto"]), "\n  ", q["texto"])
ok("todos los casos tienen texto", all(len(q["texto"]) > 20 and "None" not in q["texto"] for q in r.values()), r)
ok("clases y corte se mencionan", "clases virtuales" in r["6 h clases y corte"]["texto"].lower() and "Los Sauces" in r["6 h clases y corte"]["texto"], r["6 h clases y corte"])
p0 = dict(desde="2026-12-29T00:00", horas=[0] * 24 + [2] * 48, ventanas=[dict(ini=24, fin=48)]); ok("solo cuenta la lluvia de hoy", R.lluvia(p0, datetime(2026, 12, 29, 20, 5, tzinfo=EC))[0].startswith("No se espera")); ok("un pronostico de otro dia no vale", R.lluvia(dict(p0, desde="2026-12-28T00:00"), datetime(2026, 12, 29, 6, tzinfo=EC))[0] is None)
w = lambda h, a, b: R.lluvia(dict(p0, horas=[3] * 168, ventanas=[dict(ini=a, fin=b)]), datetime(2026, 12, 29, h, 5, tzinfo=EC))[0]; ok("cruza la medianoche", "desde las 20:00" in w(6, 20, 30) and "hasta la medianoche" in w(22, 20, 30), (w(6, 20, 30), w(22, 20, 30)))
x, t = casos["6 h clases y corte"]; ok("el corte ya terminado no sale", "Corte" not in R.actualizar(copy.deepcopy(x), t.replace(hour=13))["texto"]); y = copy.deepcopy(x); y["pronostico"] = None; ok("sin pronostico no hay resumen", R.actualizar(y, t) is None)
x = copy.deepcopy(x); x["avisos"] = {}; antes = f"{hoy - timedelta(days=1):%Y-%m-%d} 06"; env = [q for q in V.decidir_avisos(dict(x, hoy=R.actualizar(copy.deepcopy(x), t)), dict(x, resumen=antes, com_hora=5), t.astimezone(timezone.utc)) if q["tipo"] == "resumen" and q["lugar"] in ("machala", "pasaje")]
ok("notificacion de las 6: Machala lleva el resumen", len(env) == 2 and [q for q in env if q["lugar"] == "machala"][0]["texto"] == r["6 h clases y corte"]["texto"], env); print("total mal", mal)
