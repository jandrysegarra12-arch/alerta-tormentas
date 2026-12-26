@echo off
title Vigilante de tormentas (no cerrar)
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
vigia\.venv\Scripts\python.exe vigilar.py --seguir
pause
