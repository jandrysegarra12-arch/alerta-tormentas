"""Arma la lista de calles de Machala que se pueden reportar, a partir de OpenStreetMap (ODbL).
Limpia nombres, parte las calles largas en tramos y ubica cada uno por sus cruces y su barrio.
Uso: python herramientas/calles.py [respuesta-guardada-de-overpass.json]
Escribe app/public/calles.json (la app) y app/src/calles.json (nombres para el servidor)."""
import json
import math
import re
import sys
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ZONA = "-3.300,-79.990,-3.225,-79.895"
KX, KY = 111320 * math.cos(math.radians(3.26)), 110600
LARGO, PARTIR = 450, 700  # metros por tramo y desde cuando se parte una calle


def bajar():
    q = (f'[out:json][timeout:60];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service)$"]({ZONA});'
         f'nwr["place"~"suburb|neighbourhood|quarter"]({ZONA});nwr["landuse"="residential"]["name"]({ZONA}););out tags geom;')
    r = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "calles/1.0"})
    return json.loads(urllib.request.urlopen(r, timeout=90).read())


# ---------- nombres ----------
plano = lambda s: "".join(c for c in unicodedata.normalize("NFD", s.lower()) if not unicodedata.combining(c))
MAL = {plano(x) for x in ("No tiene un nombre", "no recuerdo", "calle pasar", "calle desvio", "más parimentado", "callejon alejado", "callejon", "callejón sin nombre", ".", "manzana 2", "manzana 3",
                          "C. W", "C.V", "calle media", "callejon medio", "callejon largo", "callejon entrada", "calle urbana", "calle principal", "machaca libre", "11ceva", "callejon 1", "callejon 2", "callejon 3",
                          "callejon 6", "calle 2", "calle 3", "calle 5", "La Paz.", "C1", "C2", "C3", "Colo", "sin nombre")}
# calles que la prensa nombra de otra manera
PRENSA = {"santa rosa": "santa-rosa-calle", "avenida 10ma norte": "decima-norte", "avenida 11ava norte": "onceava-norte", "carlos verdaguer coello": "onceava-norte", "avenida 8va norte": "octava-norte", "enrique reinoso esquivel": "via-limon", "via balosa": "via-balosa"}
CENTRO = (-79.9605, -3.2586)  # parque central: a 700 m alrededor OpenStreetMap no pone barrios
# como se escribe de verdad: clave sin tildes ni prefijo -> nombre
BIEN = {"napoleon mera": "Av. Napoleón Mera", "la hhrmosita": "La Hermosita", "olmeo": "Olmedo", "jambeli": "Jambelí", "jose jurado": "José Jurado", "los banbu": "Los Bambú", "los ceresos": "Los Cerezos",
        "via principal cuidadela casa club las crucitas": "Vía principal Casa Club Las Crucitas", "simon bolivar": "Simón Bolívar", "tulcan": "Tulcán", "panama": "Panamá", "san martin": "San Martín",
        "cristobal colon": "Cristóbal Colón", "colon tinoco": "Av. Colón Tinoco", "doctor colon tinoco": "Av. Colón Tinoco", "castro alejandro benitez": "Av. Alejandro Castro Benítez",
        "alejandro castro benitez": "Av. Alejandro Castro Benítez", "ferroviaria": "Av. Ferroviaria", "la ferroviaria": "Av. Ferroviaria", "las americas": "Av. de las Américas", "de las americas": "Av. de las Américas",
        "de las palmeras": "Av. Las Palmeras", "v.reino unido": "Reino Unido", "mira cielos": "Miracielo", "eje central n - s": "Av. 9 de Mayo", "9 de mayo eje central n-s": "Av. 9 de Mayo", "9 de mayo": "Av. 9 de Mayo",
        "luis angel leon roman": "Av. Luis Ángel León Román", "montgomery sanchez": "Av. Montgomery Sánchez", "luz sanchez de verdaguer": "Av. Luz Sánchez de Verdaguer", "roldos aguilera": "Roldós Aguilera",
        "jaime roldos aguilera": "Jaime Roldós Aguilera", "eplicachima roldos aguilera": "Eplicachima Roldós Aguilera", "soraida moran franco": "Soraida Morán Franco", "gustavo serrano pazmino": "Gustavo Serrano Pazmiño",
        "via balosa machala": "Vía Balosa", "via primavera": "Vía Primavera", "tnt. marcos cabrera jaramillo": "Teniente Marcos Cabrera Jaramillo", "callejon mendez": "Callejón Méndez", "algarrobos": "Los Algarrobos",
        "sauces": "Los Sauces", "doctor jose arizaga vega": "Av. José Arízaga Vega", "doctor pedro mariduena villena": "Av. Pedro Maridueña Villena", "fulton franco cruz": "Fulton Franco Cruz",
        "quinta norte": "Quinta Norte", "marcel laniado": "Av. Marcel Laniado", "guabo": "El Guabo", "la 10 de septiembre": "10 de Septiembre", "27 octubre": "27 de Octubre", "alemania - calle 33 ne": "Alemania",
        "inglaterra - calle 32 ne": "Inglaterra", "brasil - 1era avenida 1 ne": "Brasil", "gran colombia 1era norte": "Av. Gran Colombia", "bolivar madero vargas": "Av. Bolívar Madero Vargas", "vela": "Vela",
        "principal los vergeles": "Principal Los Vergeles", "luis nera benitez": "Luis Nera Benítez", "unioro almendros": "Unioro Almendros", "carretera pasaje - cuenca": "Vía a Pasaje",
        "calle 40 ne - juan pablo ii": "Juan Pablo II", "40 ne - juan pablo ii": "Juan Pablo II", "11 so (calle hector chica)": "Héctor Chica"}
ORD_M = {1: "1er", 2: "2do", 3: "3er", 4: "4to", 5: "5to", 6: "6to", 7: "7mo", 8: "8vo", 9: "9no", 10: "10mo"}
ORD_F = {1: "1ra", 2: "2da", 3: "3ra", 4: "4ta", 5: "5ta", 6: "6ta", 7: "7ma", 8: "8va", 9: "9na", 10: "10ma"}
MENOR = {"de", "del", "la", "las", "los", "el", "y", "al"}


def titulo(s):
    return " ".join(p if i and p in MENOR else p[:1].upper() + p[1:] for i, p in enumerate(s.lower().split()))


def limpiar(crudo):
    """(nombre para mostrar, clave para agrupar, es solo un codigo) o None"""
    s = re.sub(r"\s+", " ", (crudo or "").split(";")[0]).strip()
    if not s or plano(s) in MAL:
        return None
    s = re.sub(r"^(Avendia|Avrenida|Av\.?|avenida)\s", "Avenida ", s, flags=re.I)
    s = re.sub(r"^callej[oó]n\s*(?!es)", "Callejón ", s, flags=re.I)
    s = re.sub(r"^via\b", "Vía", s, flags=re.I).replace(" Utm", " UTM")
    s = re.sub(r"^Carera ", "Carrera ", s)
    s = re.sub(r"(?<=callejón)(?=\d)", " ", re.sub(r"\bSUR\b", "Sur", s), flags=re.I).replace('"', "")
    s = re.sub(r"\bS0\b|(?<=\d)S0\b", "SO", s)
    s = re.sub(r"\b(\d+)\s*([a-eA-E])?\s*[.-]?\s*(NE|NO|SE|SO|ne|Ne)\b", lambda m: f"{m[1]}{(m[2] or '').upper()} {m[3].upper()}", s)  # 10.NE, 14 A SO, 21B NE, 11ane
    m = re.match(r"^(\d+)(?:era|ra|da|er|do|to|ta|va|ma)?\.?\s*-?\s*(Callej[oó]n|Pasaje|Avenida|Calle)\s*(.*)$", s) or None
    if not m and (k := re.match(r"^(Callej[oó]n) (\d+)\.-\s*(.*)$", s)):
        m = [None, k[2], k[1], k[3]]
    if m:
        tipo = {"c": "Callejón", "p": "Pasaje", "a": "Avenida"}[m[2][0].lower()] if m[2] != "Calle" else "Calle"
        s = f"{(ORD_M if tipo in ('Callejón', 'Pasaje') else ORD_F).get(int(m[1]), m[1] + '°')} {tipo} {m[3]}".strip()
        return s, plano(s), True
    if s.islower() or s.isupper():
        s = titulo(s)
    k = plano(s)
    sin = re.sub(r"^(avenida|calle) ", "", k)
    for q in (k, sin):
        if q in BIEN:
            s = BIEN[q]
            return s, re.sub(r"^av\. (de )?", "", plano(s)), False
    codigo = bool(re.search(r"\d", s)) and not re.search(r"\d+ de [A-Z]", s)
    if codigo:
        return s.replace("Avenida ", "Av. "), k, True
    return re.sub(r"^Avenida ", "Av. ", re.sub(r"^Calle (?=\w{3})", "", s)), sin, False


# ---------- geometria, en metros ----------
xy = lambda p: ((p[0] + 79.95) * KX, (p[1] + 3.26) * KY)
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])


def a_segmento(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    k = min(1, max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy)


a_lineas = lambda p, ls: min(a_segmento(p, a, b) for l in ls for a, b in zip(l, l[1:]))
largo = lambda l: sum(dist(a, b) for a, b in zip(l, l[1:]))


def grupos(ls, sep):
    """Junta las lineas que estan a menos de `sep` metros."""
    n, jefe = len(ls), list(range(len(ls)))

    def raiz(i):
        while jefe[i] != i:
            i = jefe[i]
        return i
    caja = [(min(p[0] for p in l) - sep, min(p[1] for p in l) - sep, max(p[0] for p in l) + sep, max(p[1] for p in l) + sep) for l in ls]
    for i in range(n):
        for j in range(i):
            if raiz(i) == raiz(j) or caja[i][0] > caja[j][2] or caja[j][0] > caja[i][2] or caja[i][1] > caja[j][3] or caja[j][1] > caja[i][3]:
                continue
            if min(min(a_lineas(p, [ls[j]]) for p in ls[i]), min(a_lineas(p, [ls[i]]) for p in ls[j])) < sep:
                jefe[raiz(i)] = raiz(j)
    g = defaultdict(list)
    for i in range(n):
        g[raiz(i)].append(ls[i])
    return list(g.values())


def eje(ls):
    """Direccion principal y posicion de los extremos."""
    P = [p for l in ls for p in l]
    mx, my = sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)
    xx, yy, zz = (sum(f) for f in zip(*(((p[0] - mx) ** 2, (p[1] - my) ** 2, (p[0] - mx) * (p[1] - my)) for p in P)))
    a = 0.5 * math.atan2(2 * zz, xx - yy)
    u = (math.cos(a), math.sin(a))
    pos = lambda p: p[0] * u[0] + p[1] * u[1]
    v = [pos(p) for p in P]
    return pos, min(v), max(v)


def partir(ls):
    pos, a, b = eje(ls)
    if b - a <= PARTIR:
        return [ls]
    n = round((b - a) / LARGO)
    paso, cajon = (b - a) / n, defaultdict(list)
    for l in ls:
        act, k0 = [l[0]], min(n - 1, int((pos(l[0]) - a) / paso))
        for p, q in zip(l, l[1:]):
            s, t = pos(p), pos(q)
            cortes = [a + i * paso for i in range(1, n) if min(s, t) < a + i * paso < max(s, t)]
            for c in sorted(cortes, reverse=s > t):
                m = (p[0] + (q[0] - p[0]) * (c - s) / (t - s), p[1] + (q[1] - p[1]) * (c - s) / (t - s))
                cajon[k0].append(act + [m])
                act, k0 = [m], max(0, min(n - 1, round((c - a) / paso) - (1 if t < s else 0)))
            act.append(q)
        cajon[k0].append(act)
    r = []
    for k in sorted(cajon):
        r += grupos([l for l in cajon[k] if largo(l) > 1], 90)
    return r


def aligerar(l, e=3):
    """Quita los puntos que no cambian la forma (menos de `e` metros)."""
    if len(l) < 3:
        return l
    d, i = max((a_segmento(p, l[0], l[-1]), i) for i, p in enumerate(l[1:-1], 1))
    return [l[0], l[-1]] if d < e else aligerar(l[:i + 1], e)[:-1] + aligerar(l[i:], e)


def centro(ls):
    P = [p for l in ls for p in l]
    c = (sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P))
    m = [((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for l in ls for a, b in zip(l, l[1:])] + P
    return min(m, key=lambda p: dist(p, c))


def dentro(p, l):
    r = False
    for a, b in zip(l, l[1:] + l[:1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            r = not r
    return r


def encadenar(ws):
    """Une tramos sin nombre que siguen derecho uno tras otro."""
    fin = defaultdict(set)
    vivas = {i: l for i, l in ws}
    for i, l in ws:
        fin[l[0]].add(i), fin[l[-1]].add(i)
    rumbo = lambda a, b: math.atan2(b[1] - a[1], b[0] - a[0])
    for i in sorted(vivas):
        while i in vivas:
            l, unido = vivas[i], False
            for l2 in (l, l[::-1]):
                p = l2[-1]
                for j in sorted(fin[p] - {i}):
                    m = vivas[j] if vivas[j][0] == p else vivas[j][::-1]
                    g = abs((rumbo(l2[-2], p) - rumbo(p, m[1]) + math.pi) % (2 * math.pi) - math.pi)
                    if m[0] == p and g < 0.45 and largo(l2) + largo(m) < 600:
                        for q in (vivas[j][0], vivas[j][-1], l[0], l[-1]):
                            fin[q] -= {i, j}
                        del vivas[j]
                        vivas[i] = l2 + m[1:]
                        fin[vivas[i][0]].add(i), fin[vivas[i][-1]].add(i)
                        unido = True
                        break
                if unido:
                    break
            if not unido:
                break
    return vivas


# ---------- barrios ----------
MALB = re.compile(r"^(\.|[A-F]\d+|Manzana .|SECTOR \d|Farmacia.*|Flia .*|Hogar .*|Residencial|Puente .*|El Bosque n5|C\d)$", re.I)
BARRIO = {"licha pobres este": "Lucha de los Pobres Este", "licha pobres org.": "Lucha de los Pobres", "el camen": "El Carmen", "jaime roldos a.": "Jaime Roldós", "gabiotas": "Gaviotas", "abdon calderon": "Abdón Calderón",
          "abdala bucaram": "Abdalá Bucaram", "ciudadela del iees": "Ciudadela del IESS", "asociacion de empleados cosejo provincial": "Empleados del Consejo Provincial", "asociacion de empleados htd": "Empleados del HTD",
          "asociacion de empleados municipales": "Empleados Municipales", "los algarrobles": "Los Algarrobos", "simon bolivar": "Simón Bolívar", "san martin": "San Martín", "conjunto residencial \"oro plaza\"": "Oro Plaza",
          "federico paez": "Federico Páez", "urbanizacion miracielo": "Urbanización Miracielo", "la union": "La Unión", "camara de industrias": "Cámara de Industrias", "urbanizacion santa ines": "Santa Inés",
          "urbano esteban quirola": "Esteban Quirola", "urbano quirola": "Esteban Quirola", "cdla unioro": "Unioro", "virgen de fatima": "Virgen de Fátima", "blanca garcia de alvares": "Blanca García de Álvarez",
          "olivia fadul de alvarez": "Olivia Fadul de Álvarez", "harry alvarez garcia": "Harry Álvarez García", "hipolito alvarez": "Hipólito Álvarez", "el pacifico": "El Pacífico", "orquideas": "Las Orquídeas",
          "24 septiembre": "24 de Septiembre", "puertas del sol": "Puerta del Sol", "lotz. san ramon": "San Ramón", "tiwinza": "Tiwintza", "sindicato choferes": "Sindicato de Choferes", "periodista": "El Periodista"}


def barrio(s):
    s = re.sub(r"\s+", " ", s).strip()
    if MALB.match(s):
        return None
    if plano(s) in BARRIO:
        return BARRIO[plano(s)]
    s = re.sub(r"^(Cdla|Ciudadela|Urb\.|Urbano|Barrio|Cooperativa|Lotizaci[oó]n)\s+", "", s, flags=re.I).replace('"', "")
    s = re.sub(r"Sect\. (\d)", r"sector \1", s)
    return titulo(s) if s.isupper() else s[:1].upper() + s[1:]


slug = lambda s: re.sub(r"[^a-z0-9]+", "-", plano(s)).strip("-")
B36 = "0123456789abcdefghijklmnopqrstuvwxyz"
b36 = lambda n: B36[n] if n < 36 else b36(n // 36) + B36[n % 36]


def armar(datos, prensa):
    vias, sueltas, alias, otros = defaultdict(list), [], defaultdict(Counter), defaultdict(Counter)
    for e in datos["elements"]:
        t = e.get("tags", {})
        if e["type"] != "way" or "highway" not in t:
            continue
        l = [xy((p["lon"], p["lat"])) for p in e["geometry"]]
        n, a, v = limpiar(t.get("name")), limpiar(t.get("alt_name")), t.get("old_name")
        if a and (not n or (n[2] and not a[2])):
            n, a = a, n
        if n:
            vias[n[1]].append(l)
            alias[n[1]][n[0]] += 1
            if a:
                otros[n[1]][a[0]] += 1
            if v and v.lower().startswith("antigua"):
                otros[n[1]][v] += 1
        elif t["highway"] != "service" and t.get("access") != "private":
            sueltas.append((e["id"], l))
    # barrios: poligonos y puntos
    zonas, puntos = [], defaultdict(list)
    for e in datos["elements"]:
        t = e.get("tags", {})
        if "highway" in t or not t.get("name") or not (n := barrio(t["name"])):
            continue
        if e["type"] == "node":
            puntos[n].append(xy((e["lon"], e["lat"])))
        elif e.get("geometry"):
            l = [xy((p["lon"], p["lat"])) for p in e["geometry"]]
            zonas.append((n, l))
            puntos[n].append((sum(p[0] for p in l) / len(l), sum(p[1] for p in l) / len(l)))
    de_prensa = {}
    for x in prensa:
        for a in [x["n"], *x["alias"]]:
            de_prensa[(x["t"], plano(a))] = x["id"]
        if x["t"] == "barrio" and x.get("p"):
            puntos.setdefault(x["n"], [xy(x["p"])])

    def en_barrio(p):
        for n, l in zonas:
            if dentro(p, l):
                return n
        d, n = min((dist(p, q), n) for n, l in puntos.items() for q in l)
        return n if d < 420 else "Centro" if dist(p, xy(CENTRO)) < 750 else ""

    # tramos con nombre
    tramos, veces = [], Counter()
    for k, ls in vias.items():
        n = max(alias[k].items(), key=lambda x: (x[1], sum(c in "áéíóúñ" for c in x[0]), x[0]))[0]
        if any(x.startswith("Av. ") for x in alias[k]) and not n.startswith("Av. ") and k not in ("bolivar",):
            n = next(x for x in alias[k] if x.startswith("Av. "))
        for g in sorted(grupos(ls, 160), key=lambda g: min(p[0] for l in g for p in l)):
            for t in partir(g):
                veces[slug(n)] += 1
                tramos.append(dict(id=f"{slug(n)}-{veces[slug(n)]}", k=k, n=n, ls=t, a=" ".join(q for q in [*alias[k], *otros[k]] if q != n)))
    codigo = {k for k in vias if re.search(r"\d", k) and not re.search(r"\d+ de [a-z]", k)}
    nombre = {t["k"]: t["n"] for t in tramos}
    for i, l in encadenar(sueltas).items():
        if largo(l) > 25:
            for j, t in enumerate(partir([l])):
                tramos.append(dict(id=f"s{b36(i)}" + (f"-{j}" if j else ""), k="", n="Calle sin nombre", ls=t, a=""))
    # cruces: en OpenStreetMap dos calles que se cruzan comparten el mismo punto
    red = 25  # cuadricula para buscar rapido
    celda = defaultdict(set)
    for k, ls in vias.items():
        for l in ls:
            for p in l:
                celda[round(p[0] / red), round(p[1] / red)].add((p, k))
    propias = [(k, l) for k, ls in vias.items() if k not in codigo for l in ls]
    for t in tramos:
        pos, a, b = eje(t["ls"])
        cr = {}
        for l in t["ls"]:
            for p in l:
                cx, cy = round(p[0] / red), round(p[1] / red)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        for q, k in celda[cx + dx, cy + dy]:
                            if k != t["k"] and nombre[k] != t["n"] and dist(p, q) < 9:
                                cr.setdefault(k, []).append(pos(p))
        v = sorted((sum(x) / len(x), k) for k, x in cr.items())
        e = b - a or 1
        def punta(l, desde):
            cerca = [x for x in l if abs(x[0] - desde) < 0.45 * e]
            return next((k for _, k in cerca if k not in codigo), cerca[0][1] if cerca else None)
        u, w = punta(v, a), punta(v[::-1], b)
        if u and w and u != w:
            y = "e" if re.match(r"h?i(?!e)", plano(nombre[w])) else "y"
            t["x"] = f"entre {nombre[u]} {y} {nombre[w]}"
        elif u or w or v:
            t["x"] = f"cerca de {nombre[u or w or v[0][1]]}"
        else:
            c = centro(t["ls"])
            d, k = min((a_lineas(c, [l]), k) for k, l in propias if k != t["k"])
            if d > 300:
                d, k = min(((a_lineas(c, ls), k) for k, ls in vias.items() if k != t["k"]))
            z, n = min((dist(c, q), n) for n, l in puntos.items() for q in l)
            t["x"] = f"cerca de {nombre[k]}" if d < 350 else f"cerca de {n}" if z < 1200 else ""
        t["b"] = en_barrio(centro(t["ls"]))
        if t["x"] == f"cerca de {t['b']}":
            t["x"] = ""
        t["de"] = de_prensa.get(("calle", t["k"]), "") or PRENSA.get(t["k"], "")
        t["m"] = sum(largo(l) for l in t["ls"])
    for t in tramos:
        if t["k"] and not t["x"] and not t["b"] and veces[slug(t["n"])] > 1:
            t["x"] = f"tramo {t['id'].rsplit('-', 1)[1]} de {veces[slug(t['n'])]}"
    # sin nombre, sin cruce y sin barrio nadie sabria cual es: son caminos fuera de la ciudad
    return [t for t in tramos if t["k"] or t["x"] or t["b"]], puntos, de_prensa


def main():
    datos = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")) if len(sys.argv) > 1 else bajar()
    prensa = json.loads((RAIZ / "app/public/inundables.json").read_text(encoding="utf-8"))["lugares"]
    tramos, puntos, de_prensa = armar(datos, prensa)
    geo = lambda p: (round((p[0] / KX - 79.95) * 1e5), round((p[1] / KY - 3.26) * 1e5))

    def linea(l):  # primer punto y luego diferencias, en cienmilesimas de grado
        g = [geo(p) for p in aligerar(l)]
        r = list(g[0])
        for a, b in zip(g, g[1:]):
            r += [b[0] - a[0], b[1] - a[1]]
        return r
    app = [[t["id"], t["n"], t["x"], t["b"], t["a"], t["de"], [linea(l) for l in t["ls"]]] for t in tramos]
    srv = {t["id"]: [t["n"], t["x"], t["b"], t["de"]] for t in tramos}
    vistos = set()
    for n, l in sorted(puntos.items(), key=lambda x: (de_prensa.get(("barrio", plano(x[0])), "~"), x[0])):
        i = de_prensa.get(("barrio", plano(n)))
        if (i or slug(n)) in vistos:
            continue
        vistos.add(i or slug(n))
        c = min(l, key=lambda p: sum(dist(p, q) for q in l))
        app.append([i or "b-" + slug(n), n, "Barrio", "", "", i or "", list(geo(c))])
        srv[app[-1][0]] = [n, "Barrio", "", i or ""]
    # las zonas de la prensa se conservan con su nombre de siempre (reportes e historial anteriores)
    for x in prensa:
        srv.setdefault(x["id"], [x["n"], "Barrio" if x["t"] == "barrio" else "", "", x["id"]])
    assert len({a[0] for a in app}) == len(app), Counter(a[0] for a in app).most_common(3)
    for f, d in (("app/public/calles.json", app), ("app/src/calles.json", srv)):
        (RAIZ / f).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    con = [t for t in tramos if t["k"]]
    print(f"tramos con nombre {len(con)} ({sum(t['m'] for t in con) / 1000:.0f} km, {len({t['k'] for t in con})} calles), sin nombre {len(tramos) - len(con)} ({sum(t['m'] for t in tramos if not t['k']) / 1000:.0f} km), "
          f"barrios {len(puntos)}, sin barrio {sum(not t['b'] for t in tramos)}, sin referencia {sum(not t['x'] for t in tramos)}")
    print("de la prensa sin tramo:", [x["id"] for x in prensa if x["t"] == "calle" and x["id"] not in {t["de"] for t in tramos}])


if __name__ == "__main__":
    main()
