"""Corre el vigilante desde la PC. Cerrar la ventana lo detiene."""
import os
import runpy
import sys
from pathlib import Path

base = Path(__file__).parent
for linea in (base / "app" / ".dev.vars").read_text(encoding="utf-8").splitlines():
    if linea.startswith("CLAVE_VIGIA="):
        os.environ["CLAVE_VIGIA"] = linea.split("=", 1)[1]
os.environ["APP_URL"] = "https://alerta-tormentas.eloro-ec.workers.dev"
sys.path.insert(0, str(base / "vigia"))
sys.argv = ["vigia.py"] + sys.argv[1:]
runpy.run_path(str(base / "vigia" / "vigia.py"), run_name="__main__")
