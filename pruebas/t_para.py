# a quien le toca cada aviso
import sys; sys.path.insert(0, "vigia"); import vigia as v; from datetime import datetime as D, timedelta as TD, timezone as Z
mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else x)
a = D(2026, 12, 26, 15, tzinfo=Z.utc); t = lambda k="machala", imp=2, **q: dict(tipo="tormenta", lugar=k, nivel=imp + 1, imp=imp, **q)
R, P, F, I, S = (dict(tipo=q, lugar="machala", nivel=n, **x) for q, n, x in (("rayo", 2, {}), ("pregunta", 0, {}), ("fin", 0, dict(imp=2)), ("inamhi", 2, {}), ("resumen", 0, {})))
u = dict(lugares=["machala", "cuenca"], minimo=2, resumen=True, rayo=True, preguntas=True, casa="machala", silencio=None); s, solo = {**u, "silencio": [22, 6]}, {**u, "minimo": 3}
p = lambda u, e, h=12, mem=None: v.para(u, e, h, mem or {}, a)
ok("en casa: toda tormenta con lluvia probable", p(u, [t(imp=1)]) == ["tormenta"] and p(u, [t(imp=2)]) == ["tormenta"]); ok("en otra ciudad: solo fuertes", p(u, [t("cuenca", 1)]) == [] and p(u, [t("cuenca", 2)]) == ["tormenta"])
ok("solo fuertes: tampoco la moderada de casa", p(solo, [t(imp=1)]) == [] and p(solo, [t(imp=2)]) == ["tormenta"]); ok("ciudad que no sigue: nada", p(u, [t("zaruma")]) == [])
ok("silencio: solo fuertes", p(s, [t(imp=1)], 23) == [] and p(s, [t(imp=2)], 23) == ["tormenta"] and p(s, [t(imp=1)], 12) == ["tormenta"])
ya = lambda mins, imp=2: {"machala": dict(hora=(a - TD(minutes=mins)).isoformat(), imp=imp)}
ok("otra ciudad a los 30 min de un aviso de casa: no", p(u, [t("cuenca", 2)], mem=ya(30)) == []); ok("  a los 70 min: si", p(u, [t("cuenca", 2)], mem=ya(70)) == ["tormenta"]); ok("  la de casa sale siempre", p(u, [t()], mem={"cuenca": ya(30)["machala"]}) == ["tormenta"])
ok("  si el de casa no le toco, no cuenta", p(solo, [t("cuenca", 2)], mem=ya(30, 1)) == ["tormenta"])
ok("final: solo a quien lo pidio", p(u, [F]) == [] and p({**u, "fin": True}, [F]) == ["fin"] and p({**u, "fin": True}, [F, t()]) == ["tormenta"])
ok("rayo: si no hubo aviso de tormenta", p(u, [R]) == ["rayo"] and p(u, [R], mem=ya(120)) == [] and p(u, [R], mem=ya(190)) == ["rayo"] and p(u, [R, t()]) == ["tormenta"] and p({**u, "rayo": False}, [R]) == [])
ok("rayo: solo en la ciudad donde vive y fuera del silencio", p({**u, "casa": "cuenca"}, [R]) == [] and p(s, [R], 2) == [])
ok("pregunta: sola, en casa y si la acepta", p(u, [P]) == ["pregunta"] and p(u, [P, R]) == ["rayo"] and p({**u, "casa": "cuenca"}, [P]) == [] and p({**u, "preguntas": False}, [P]) == [] and p(s, [P], 2) == [])
ok("INAMHI: tambien en silencio", p(s, [I], 2) == ["inamhi"]); ok("resumen a su hora", p(u, [S], 6) == ["resumen"] and p(u, [S], 7) == [] and p({**u, "silencio": [22, 8]}, [S], 8) == ["resumen"] and p({**u, "silencio": [22, 8]}, [S], 6) == [] and p(s, [S], 6) == ["resumen"])
ok("suscrito antes de estas opciones", p(dict(lugares=["machala"], minimo=2), [R, F]) == ["rayo"] and p(dict(lugar="machala"), [t(imp=1)]) == ["tormenta"])
print("total mal", mal)
