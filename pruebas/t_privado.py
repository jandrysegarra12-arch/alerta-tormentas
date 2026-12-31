# el proyecto es publico: ningun archivo puede llevar claves, direcciones de celulares ni correos
import re, subprocess
PATRON = {"permiso de GitHub": r"(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}", "clave de Google": r"AIza[0-9A-Za-z_-]{33,}", "clave privada": r'"d"\s*:\s*"[A-Za-z0-9_-]{40,}"|BEGIN (RSA |EC )?PRIVATE KEY',
          "clave en texto": r"(CLAVE_VIGIA|GITHUB_TOKEN|CLOUDFLARE_API_TOKEN)\s*=\s*['\"]?[A-Za-z0-9_-]{16,}", "direccion de un celular": r"(fcm\.googleapis\.com/(fcm/send|wp)/|web\.push\.apple\.com/|notify\.windows\.com/w/\?token=)[A-Za-z0-9_%:-]{20,}", "correo personal": r"[\w.+-]+@(gmail|hotmail|outlook|yahoo|utmachala)\.[a-z.]{2,}"}
F = [f for f in subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], capture_output=True, text=True, encoding="utf-8").stdout.split("\0") if f]; mal = []
for f in F:
    try: s = open(f, encoding="utf-8").read()
    except (UnicodeDecodeError, OSError): continue
    mal += [f"{f}: {n}" for n, p in PATRON.items() if re.search(p, s)]
    if re.search(r"(^|/)\.dev\.vars|\.env$", f): mal.append(f"{f}: no debe subirse")
print("BIEN" if F and not mal else "MAL ", len(F), "archivos sin datos privados", "" if not mal else mal)
