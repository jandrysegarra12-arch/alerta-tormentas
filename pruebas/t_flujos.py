# lo que hace que la app funcione y se publique sola: flujos de GitHub, versiones fijas y guia para quien la cambie
import json, os, re
mal = 0
def ok(n, c, x=""):
    global mal; mal += not c; print("BIEN" if c else "MAL ", n, "" if c else str(x)[:300])
def lee(p): return open(p, encoding="utf-8").read()
v, p = lee(".github/workflows/vigia.yml"), lee(".github/workflows/publicar.yml")
paso = lambda t: [x for x in re.split(r"\n      - ", t)[1:]]
for n, t in (("vigia", v), ("publicar", p)):
    l = [x for x in t.splitlines() if x.strip() and not x.strip().startswith("#")]
    ok(f"{n}: sangria pareja y sin tabuladores", "\t" not in t and all((len(x) - len(x.lstrip())) % 2 == 0 for x in l), [x for x in l if (len(x) - len(x.lstrip())) % 2])
    ok(f"{n}: acciones con version", all(re.search(r"@v\d+$", x.strip()) for x in re.findall(r"uses: (.+)", t)), re.findall(r"uses: (.+)", t))
s = paso(v)
ok("vigia: se puede arrancar desde el servidor y tiene respaldo por horario", "workflow_dispatch:" in v and "cron:" in v and "group: vigia" in v)
ok("vigia: corre la version estable y, si falla, la anterior", len(s) == 5 and "ref: estable" in s[0] and "continue-on-error: true" in s[2] and "id: nueva" in s[2] and "ref: anterior" in s[3] and 'RESPALDO: "1"' in s[4]
   and all("if: steps.nueva.outcome == 'failure'" in x for x in s[3:]) and v.count("python vigia/vigia.py") == 2 and v.count("pip install -q -r vigia/requirements.txt") == 2, s)
ok("vigia: usa la clave guardada", "CLAVE_VIGIA: ${{ secrets.CLAVE_VIGIA }}" in v and "APP_URL: https://alerta-tormentas.eloro-ec.workers.dev" in v)
s = paso(p); i = lambda t: next((n for n, x in enumerate(s) if t in x), -1)
ok("publicar: prueba, publica, guarda y avisa, en ese orden", 0 <= i("run: python pruebas/probar.py") < i("run: node herramientas/publicar.mjs\n") < i("HEAD:refs/heads/estable") < i("--avisar"), [x[:40] for x in s])
ok("publicar: solo desde main", all("github.ref == 'refs/heads/main'" in s[i(t)] for t in ("run: node herramientas/publicar.mjs\n", "HEAD:refs/heads/estable", "--avisar")) and "branches-ignore: [estable, anterior]" in p)
ok("publicar: las pruebas nunca se saltan", "if:" not in s[i("run: python pruebas/probar.py")] and "continue-on-error" not in p)
w = lee("app/src/worker.js")
ok("servidor: arranca la version estable y tiene la anterior de reserva", '["estable", "anterior"]' in w and "workflows/vigia.yml/" in w)
modelos = {k: re.findall(r'"(@cf/[^"]+)"', re.search(rf"\b{k} = \[([^\]]*)\]", w)[1]) for k in ("MODELO", "OJO")}
ok("servidor: dos modelos de IA de empresas distintas por tarea", all(len(x) == 2 and x[0].split("/")[1] != x[1].split("/")[1] for x in modelos.values()), modelos)
r = [x for x in lee("vigia/requirements.txt").splitlines() if x.strip() and not x.startswith("#")]
ok("Python: versiones fijas", r and all(re.fullmatch(r"[\w-]+==[\d.]+", x) for x in r), r)
g = lee("AGENTS.md")
ok("guia: cabe completa en Antigravity (24 000 bytes)", len(g.encode()) < 23500, len(g.encode()))
rutas = {x for x in re.findall(r"`((?:app|vigia|pruebas|herramientas|\.github)/[\w./-]+)`", g)}
ok("guia: los archivos que nombra existen", rutas and all(os.path.exists(x) for x in rutas), [x for x in rutas if not os.path.exists(x)])
todo = "".join(lee(os.path.join(d, f)) for d in ("app/src", "app/public", "vigia", "pruebas") for f in os.listdir(d) if f.endswith((".js", ".py", ".mjs")))
nombres = {x for x in re.findall(r"`([A-Z][A-Z_]{3,}|revisar|rematar|mensaje|importancia|avisarDueno)(?:\(\))?`", g)} - {"CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "PYTHONUTF8"}
ok("guia: las funciones y constantes que nombra existen", nombres and all(re.search(rf"\b{x}\b", todo) for x in nombres), [x for x in nombres if not re.search(rf"\b{x}\b", todo)])
json.loads(lee(".agents/environment.json"))
raise SystemExit(1 if mal else 0)
