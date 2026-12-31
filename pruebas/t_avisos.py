# regla de avisos: un aviso por tormenta y ciudad, segun la probabilidad de lluvia y la fuerza
import sys; sys.path.insert(0, "vigia"); import vigia as v; from datetime import datetime, timedelta, timezone
mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else x)
def ciudad(niv=0, eta=None, p=5, g=0, r15=0, r30=0, km=99, llueve=None, **q): return dict(nivel=niv, eta=eta, h60=[p] * 7, grado=g, rayos15=r15, rayos30=r30, rayo_km=km, llueve=llueve, titulo="t", texto="x", z={}, **q)
def corre(pasos, k="machala", m=10, ini=datetime(2026, 12, 26, 15, 0, tzinfo=timezone.utc), aer=None):
    t, prev, out = ini, None, []
    for x in pasos:
        t += timedelta(minutes=m); e = dict(lugares={k: x}, pronostico=None, aeropuertos=aer or {}); r = v.decidir_avisos(e, prev, t); prev = e
        out.append([(y["tipo"], y.get("imp")) if y["tipo"] in ("tormenta", "fin") else (y["tipo"],) for y in r])
    return out, prev
T = lambda o, q="tormenta": [i for i, x in enumerate(o) for y in x if y[0] == q]; I = lambda o: [y[1] for x in o for y in x if y[0] == "tormenta"]
C = ciudad; nada = C()
# importancia
i = v.importancia
ok("sin tormenta y 50 %: no", i(C(p=50)) == 0); ok("sin tormenta y 60 %: si", i(C(p=60)) == 1)
ok("moderada con 39 %: no", i(C(2, 0, 39, 2)) == 0); ok("moderada con 40 %: si", i(C(2, 0, 40, 2)) == 1); ok("moderada con rayos a menos de 15 km: si", i(C(2, 0, 10, 2, r15=3)) == 1)
ok("fuerte con 34 %: no", i(C(2, 0, 34, 3)) == 0); ok("fuerte con 35 %: si, importante", i(C(2, 0, 35, 3)) == 2); ok("extrema: importante", i(C(3, 0, 90, 4)) == 2)
ok("a mas de una hora: no", i(C(2, 70, 80, 3)) == 0); ok("a mas de una hora con rayos encima: si", i(C(2, 70, 80, 3, r15=1)) == 2); ok("a 60 minutos: si", i(C(2, 60, 80, 3)) == 2)
ok("la estacion mide lluvia fuerte: importante sin tormenta", i(C(p=30, llueve=dict(de="INAMHI", fuerte=True))) == 2); ok("lluvia debil en la estacion: segun la probabilidad", i(C(p=30, llueve=dict(de="INAMHI", fuerte=False))) == 0)
ok("lluvia fuerte segun una persona: no alcanza", i(C(p=30, llueve=dict(de="gente", fuerte=True))) == 0); ok("confirmada por cinco personas: importante", i(C(confirma=5)) == 2); ok("sin probabilidad disponible: manda la tormenta", i({**C(2, 0, 0, 2), "h60": None}) == 1)
# un aviso por tormenta
M, F = C(2, 0, 60, 2), C(3, 0, 80, 3)
o, _ = corre([nada, M] + [M] * 30); ok("moderada cinco horas: un solo aviso", T(o) == [1], T(o))
o, _ = corre([nada, F] + [F] * 30); ok("fuerte cinco horas: un solo aviso", T(o) == [1], T(o))
o, _ = corre([M, M, F, F, F, M, F]); ok("sube a fuerte: avisa otra vez, y baja y sube: no", T(o) == [0, 2] and I(o) == [1, 2], (T(o), I(o)))
o, _ = corre([C(2, 50, 60, 2), nada, nada]); ok("moderada lejos en una sola imagen: nada", T(o) == [], o)
o, _ = corre([C(2, 50, 60, 2), C(2, 40, 60, 2)]); ok("moderada lejos en dos imagenes: avisa", T(o) == [1], o)
o, _ = corre([C(2, 50, 60, 2), nada, C(2, 45, 60, 2), nada]); ok("moderada lejos e intermitente: nada", T(o) == [], o)
o, _ = corre([C(2, 30, 60, 2)]); ok("moderada a 30 minutos: al momento", T(o) == [0], o); o, _ = corre([C(2, 55, 60, 3)]); ok("fuerte a 55 minutos: al momento", T(o) == [0], o)
o, _ = corre([F, nada, F, nada, nada, F]); ok("parpadeo: no repite", T(o) == [0], T(o))
o, _ = corre([M] + [nada] * 3 + [M] * 3); ok("otra moderada a los 40 minutos: no repite", T(o) == [0], T(o)); o, _ = corre([M] + [nada] * 17 + [M]); ok("otra moderada a las tres horas: avisa", T(o) == [0, 18], T(o))
o, _ = corre([F] + [nada] * 3 + [F] * 4); ok("otra fuerte antes de 90 minutos: no repite todavia", T(o) == [0], T(o)); o, _ = corre([F] + [nada] * 3 + [F] * 7); ok("y si sigue a los 90 minutos: avisa", T(o) == [0, 9], T(o))
o, _ = corre([M] + [nada] * 3 + [F]); ok("moderada y despues una fuerte: avisa", T(o) == [0, 4], T(o))
S2 = C(2, 0, 20, 2); o, _ = corre([F] + [S2] * 9 + [F]); ok("misma nube, media hora sin lluvia probable y vuelve: avisa", T(o) == [0, 10], T(o)); ok("  y no dice que termino", T(o, "fin") == [], o)
# final
o, p = corre([F, F, nada, nada, nada, nada]); ok("final a la media hora sin tormenta, una vez", T(o, "fin") == [4], o); o, _ = corre([S2, S2, nada, nada, nada]); ok("si no se aviso, tampoco se avisa el final", T(o, "fin") == [], o)
f = v.final("Machala", dict(desde="2026-12-26T15:00:00+00:00", ultima="2026-12-26T16:10:00+00:00")); ok("texto del final", f["titulo"] == "Terminó la tormenta en Machala" and "Duró 1 h 10 min" in f["texto"], f)
# rayo cercano y pregunta
o, _ = corre([C(km=4.2, r30=1), C(km=3, r30=1)] + [C(km=3, r30=1)] * 17); ok("rayo a menos de 5 km: cada tres horas", T(o, "rayo") == [0, 18], T(o, "rayo"))
o, _ = corre([F] * 40); ok("pregunta una vez, despues del aviso", T(o, "pregunta") == [1], T(o, "pregunta")); o, _ = corre([M, M], aer={"machala": dict(hora="2026-12-26T15:05:00+00:00", lluvia=1)}); ok("con estacion no pregunta", T(o, "pregunta") == [], o)
o, _ = corre([C(2, 20, 60, 2)] * 3); ok("si no ha llegado no pregunta", T(o, "pregunta") == [], o); o, _ = corre([S2] * 5); ok("nube sin lluvia probable: no pregunta", T(o, "pregunta") == [], o)
# INAMHI: solo severas
e = dict(lugares={"machala": nada}, inamhi={"machala": dict(nivel=2, grado="Moderada", evento="Lluvia", ini="2026-12-26T15:00:00+00:00", fin="2026-12-27T15:00:00+00:00")}); r = v.decidir_avisos(e, None, datetime(2026, 12, 26, 15, tzinfo=timezone.utc)); ok("INAMHI moderada: no se avisa", not r, r)
e["inamhi"]["machala"].update(nivel=3, grado="Severa"); r = v.decidir_avisos(e, None, datetime(2026, 12, 26, 15, tzinfo=timezone.utc)); ok("INAMHI severa: se avisa", [x["tipo"] for x in r] == ["inamhi"], r)
# memoria del formato anterior
r = v.decidir_avisos(dict(lugares={"machala": F}), dict(avisos={"machala": dict(nivel=3, hora="2026-12-26T14:50:00+00:00", calma=0)}), datetime(2026, 12, 26, 15, tzinfo=timezone.utc)); ok("con la memoria de la version anterior no se repite", not [x for x in r if x["tipo"] == "tormenta"], r)
print("total mal", mal)
