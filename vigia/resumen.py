"""Resumen del dia en Machala: junta lluvia, marea, clases, luz y calles con agua en un texto corto.

Se probo a redactarlo con IA y no mejoraba: a veces inventaba causas. La IA ya participo antes, al leer clases, cortes y calles."""
from datetime import datetime, timedelta, timezone

import comunicados
import inundacion

EC = timezone(timedelta(hours=-5))
hora = lambda h: f"{int(h) % 24:02d}:00"
coma = lambda n: f"{n:.1f}".replace(".", ",")


def unir(l):
    l = list(l)
    return l[0] if len(l) == 1 else f"{', '.join(l[:-1])} y {l[-1]}"


def corta(l, n=3):
    l = list(dict.fromkeys(l))
    return unir(l) if len(l) <= n + 1 else f"{', '.join(l[:n])} y {len(l) - n} más"


def cantidad(mm):
    return "débil" if mm < 5 else "moderada" if mm < 15 else "fuerte" if mm < 35 else "muy fuerte"


def chance(d, h):
    """Probabilidad de lluvia de lo que falta: el dia va de 07:00 a 20:00 y la noche de 20:00 a 07:00."""
    noche = f"{d['noche']} % en la noche" if d.get("noche") is not None else ""
    if h >= 17:
        return f"Probabilidad de lluvia: {noche}." if noche else ""
    return f"Probabilidad de lluvia: {d['prob']} % durante el día{f' y {noche}' if noche else ''}."


def lluvia(p, local):
    """(frase, tramos que faltan, mm que faltan) para lo que queda del dia."""
    tr, mm = [], 0.0
    if p["desde"][:10] != f"{local:%Y-%m-%d}":
        return None, [], 0.0
    for v in p["ventanas"]:
        a, b = max(v["ini"], local.hour), min(v["fin"], 24)
        if a < b:
            tr.append((a, b, v["ini"] < local.hour or v["ini"] == local.hour == 0))
            mm += sum(x or 0 for x in p["horas"][a:b])
    if not tr or mm < 1:
        return "No se espera lluvia importante en lo que queda del día." if local.hour >= 9 else "No se espera lluvia importante hoy.", [], mm
    de = lambda a, b, ya: "todo el día" if b - a >= 17 else f"hasta la medianoche" if ya and b == 24 else f"hasta las {hora(b)}" if ya else f"desde las {hora(a)}" if b == 24 else f"de {hora(a)} a {hora(b)}"
    return f"Lluvia {cantidad(mm)} probable {unir([de(*x) for x in tr[:3]])}, {max(1, round(mm))} mm en total.", tr, mm


def datos(estado, ahora):
    """Frases con lo que importa hoy en Machala, en orden de importancia."""
    local, r = ahora.astimezone(EC), []
    hoy, fresco = f"{local:%Y-%m-%d}", lambda h, horas: h and ahora - datetime.fromisoformat(h) < timedelta(hours=horas)
    p = (estado.get("pronostico") or {}).get("machala")
    if not p:
        return []
    f, tramos, mm = lluvia(p, local)
    if not f:
        return []
    r.append(f)
    q = next((x for x in p.get("dias") or [] if x["fecha"] == hoy), None)
    if q and q.get("prob") is not None:
        r.append(chance(q, local.hour))
    inu = estado.get("inundacion") or {}
    d = next((x for x in inu.get("dias") or [] if x["fecha"] == hoy), None) if fresco(inu.get("h_riesgo"), 6) else None
    if d and d["nivel"] >= 1 and mm >= 1 and datetime.fromisoformat(d["fin"]) > ahora:
        r.append(f"Riesgo {inundacion.NOMBRES[d['nivel']].lower()} de inundación.")
    if tramos:
        for m in inu.get("mareas") or []:
            t = datetime.fromisoformat(m["t"])
            if m["alta"] and m["t"].startswith(hoy) and t > ahora and any(a - 1 <= t.hour + t.minute / 60 <= b + 1 for a, b, _ in tramos):
                r.append(f"Marea alta de {coma(m['m'])} m a las {t:%H:%M}, coincide con la lluvia.")
                break
    # calles con agua en las ultimas 12 horas; van despues de las clases y los cortes programados
    agua = []
    vale = lambda x: ahora - datetime.fromisoformat(x["t"]) < timedelta(hours=12)
    nombres = {x["id"]: x["n"] for x in inundacion.LUGARES}
    calles = [nombres.get(k) or (n.get("nombres") or {}).get(k) for n in inu.get("noticias") or [] if vale(n) for k in n["lugares"]]
    calles += [y["n"] for n in inu.get("redes") or [] if vale(n) for y in n["lugares"]]
    calles = [x for x in calles if x]
    if calles:
        agua.append(f"Con agua en las últimas 12 horas, según prensa y redes: {corta(calles)}.")
    q = estado.get("comunicados") or {}
    if fresco(q.get("h_clases"), 6):
        l = [x for x in q.get("ver") or [] if x["desde"] <= f"{local + timedelta(days=1):%Y-%m-%d}"]
        for x in l[:2]:
            r.append(f"{x['titulo']}. {x['texto']}{'' if x['confirmado'] else ' Sin confirmar.'}")
        if not l and local.weekday() < 5:
            r.append("Sin avisos de suspensión de clases.")
    if fresco(q.get("h_luz"), 6):
        for x in q.get("luz") or []:
            if x["tipo"] == "programado" and x["fecha"] == hoy and not (x.get("hasta") and x["hasta"] <= f"{local:%H:%M}"):
                h = f", de {x['desde']} a {x['hasta']}" if x.get("desde") and x.get("hasta") else f", desde las {x['desde']}" if x.get("desde") else ""
                n = [y["n"] for y in x["lugares"]]
                r.append(f"Corte de luz programado en {corta(n) if n else 'Machala'}{h}.")
        r += agua; agua = []
        n = [y["n"] for x in q.get("luz") or [] if x["tipo"] == "corte" and ahora - datetime.fromisoformat(x["t"]) < timedelta(hours=6) for y in x["lugares"]]
        if n:
            r.append(f"Sin luz según publicaciones, sin confirmar: {corta(n)}.")
    r += agua
    a = (estado.get("inamhi") or {}).get("machala")
    if a and a["nivel"] >= 2 and datetime.fromisoformat(a["ini"]) <= ahora + timedelta(hours=12) and datetime.fromisoformat(a["fin"]) > ahora:
        t = datetime.fromisoformat(a["fin"]).astimezone(EC)
        r.append(f"INAMHI: advertencia {a['grado'].lower()} hasta el {t.day} de {comunicados.MESES[t.month - 1]}.")
    return r


def actualizar(estado, ahora):
    l = datos(estado, ahora)
    if not l:
        return None
    local = ahora.astimezone(EC)
    return dict(fecha=f"{local:%Y-%m-%d}", t=ahora.isoformat(timespec="minutes"), texto=" ".join(l), mm=round(lluvia(estado["pronostico"]["machala"], local)[2], 1))
