"""Lluvia por hora y mareas de las inundaciones anteriores a la app, para el informe. Escribe app/public/jornadas.json.
Uso: python herramientas/jornadas.py"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

RAIZ = Path(__file__).parent.parent
sys.path.insert(0, str(RAIZ / "vigia"))
import inundacion as I
import satelite as sat

q = json.loads((RAIZ / "app/public/inundables.json").read_text(encoding="utf-8"))


def dia(f):
    """42 horas: desde el mediodia anterior hasta las 6 del dia siguiente, porque la lluvia que inunda suele cruzar la medianoche."""
    d = date.fromisoformat(f)
    v, m = d - timedelta(days=1), d + timedelta(days=1)
    mar = {x["t"]: x for g in (v, m) for x in I.leer_mareas(sat.pedir(I.INOCAR + f"{g}").decode("utf-8", "replace"))}
    r = json.loads(sat.pedir(f"https://historical-forecast-api.open-meteo.com/v1/forecast?latitude={I.LAT}&longitude={I.LON}&timezone=America/Guayaquil&start_date={v}&end_date={m}"
                             "&hourly=precipitation&models=" + ",".join(I.MODELOS)))["hourly"]
    # cada valor es lo caido en la hora anterior: se corre para que h sea "de h a h+1"
    s = [[x[i] for k in I.MODELOS if (x := r.get(f"precipitation_{k}")) and x[i] is not None] for i in range(13, 55)]
    return f, dict(horas=[round(sum(x) / len(x), 2) if x else 0 for x in s], mareas=I.cercanas(mar.values(), d))


with ThreadPoolExecutor(3) as ex:
    r = dict(ex.map(dia, sorted({f for x in q["lugares"] for f in x["f"]})))
for f, x in r.items():
    m = max(sum(x["horas"][i:i + 12]) for i in range(31))
    print(f, "12 h:", round(m, 1), "guardado:", q["lluvia"].get(f), "mareas:", len(x["mareas"]))
(RAIZ / "app/public/jornadas.json").write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
