"""Todas las pruebas de la app en un solo paso. Desde la carpeta del proyecto: python pruebas/probar.py

Necesita Python 3.12 con vigia/requirements.txt y Node 22 o mas nuevo. Las de pantalla usan Chrome o Edge y puppeteer-core;
si faltan, se omiten y se dice. En la PC del dueño todo esta en .herramientas (no se sube). No usa claves, no envia avisos y no toca la app publicada.
Termina con codigo 0 solo si ninguna fallo. Para ver una completa: python pruebas/t_titulos.py
"""
import glob
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8")
NODE = os.environ.get("NODE") or next((x for x in (os.path.abspath(".herramientas/node/node.exe"),) if os.path.exists(x)), None) or shutil.which("node")
ENTORNO = {**os.environ, "APP_URL": "http://x", "CLAVE_VIGIA": "x", "PYTHONUTF8": "1", "PYTHONWARNINGS": "ignore"}


def correr(nombre, orden):
    t = time.time()
    try:
        r = subprocess.run(orden, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240, env=ENTORNO, stdin=subprocess.DEVNULL)
        sale, codigo = r.stdout + r.stderr, r.returncode
    except subprocess.TimeoutExpired:
        sale, codigo = "se paso de 4 minutos", 1
    malas = re.findall(r"^\s*MAL\b.*", sale, re.M)
    estado = "falla" if codigo or malas or "Traceback" in sale else "omitida" if sale.lstrip().startswith("OMITIDA") else "bien"
    return nombre, estado, len(re.findall(r"^\s*BIEN\b", sale, re.M)), time.time() - t, malas or sale.strip().splitlines()[-6:]


def main():
    tareas = [(os.path.basename(f), [sys.executable, f]) for f in sorted(glob.glob("pruebas/t_*.py"))]
    tareas.append(("sintaxis de Python", [sys.executable, "-m", "compileall", "-q", "vigia", "herramientas"]))
    if NODE:
        tareas += [(os.path.basename(f), [NODE, f]) for f in sorted(glob.glob("pruebas/t_*.mjs"))]
        tareas += [(f"sintaxis de {os.path.basename(f)}", [NODE, "--check", f]) for f in sorted(glob.glob("app/public/*.js"))]
    with ThreadPoolExecutor(min(4, os.cpu_count() or 2)) as ex:
        todo = list(ex.map(lambda x: correr(*x), tareas))
    for nombre, estado, n, seg, _ in todo:
        if estado != "bien" or not nombre.startswith("sintaxis"):
            print(f"{estado:8} {nombre:26} {f'{n} comprobaciones' if n else '':20} {seg:5.1f} s")
    malas, faltan = [x for x in todo if x[1] == "falla"], [x[0] for x in todo if x[1] == "omitida"]
    for nombre, _, _, _, lineas in malas:
        print(f"\n== {nombre}")
        print("\n".join("   " + x[:600] for x in lineas[:12]))
    if not NODE:
        faltan.append("las del servidor y las pantallas, porque falta Node")
    print("\nHAY FALLAS: " + ", ".join(x[0] for x in malas) + ". No se debe publicar." if malas else "\nTODO BIEN" + (f", pero sin probar: {'; '.join(faltan)}" if faltan else ""))
    return 1 if malas else 0


if __name__ == "__main__":
    sys.exit(main())
