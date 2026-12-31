"""Deteccion de tormentas, movimiento y hora estimada de llegada."""
import numpy as np
from scipy import ndimage as ndi

from satelite import ALTO, ANCHO, KM_PX, LATS, LONS, a_pixel

LUGARES = {
    "machala": ("Machala", -3.2581, -79.9554),
    "santa-rosa": ("Santa Rosa", -3.4488, -79.9595),
    "pasaje": ("Pasaje", -3.3256, -79.8069),
    "el-guabo": ("El Guabo", -3.2386, -79.8300),
    "arenillas": ("Arenillas", -3.5560, -80.0640),
    "huaquillas": ("Huaquillas", -3.4760, -80.2310),
    "pinas": ("Piñas", -3.6810, -79.6810),
    "portovelo": ("Portovelo", -3.7160, -79.6190),
    "zaruma": ("Zaruma", -3.6910, -79.6110),
    "ponce-enriquez": ("Ponce Enríquez", -3.0619, -79.7462),
    "cuenca": ("Cuenca", -2.8974, -79.0045),
}

# pueblos en los caminos entre esas ciudades: solo para "Mi viaje"
EN_RUTA = {
    "uzhcurrumi": ("Uzhcurrumi", -3.323, -79.596), "santa-isabel": ("Santa Isabel", -3.274, -79.315),
    "giron": ("Girón", -3.161, -79.146), "saracay": ("Saracay", -3.646, -79.862),
    "chaucha": ("Chaucha", -2.913, -79.433), "soldados": ("Soldados", -2.951, -79.235),
    "guanazan": ("Guanazán", -3.448, -79.487),
}

UMBRAL = -52.0        # tope de nube de tormenta (grados C)
AREA_MIN = 150.0      # km2
RADIO = 6.0           # km: "ya esta encima"
MARGEN = 25           # pixeles alrededor de la tormenta para medir su movimiento
ACTIVA = -62.0        # tope de la zona activa de la tormenta (grados C)
NIVELES = (-52, -58, -65, -73)  # debil, moderado, fuerte, extremo
MAX_MIN = 120         # no se extrapola mas alla de 2 horas
RUMBOS = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"]


def rumbo(dx, dy):
    """dx hacia el este, dy hacia el norte."""
    return RUMBOS[int(round(np.degrees(np.arctan2(dx, dy)) / 45)) % 8]


def _desplazamiento(ahora, antes, caja, buscar):
    """Desplazamiento en pixeles (dx, dy) entre dos imagenes, por correlacion en una caja."""
    f0, f1, c0, c1 = caja
    a = np.clip(-ahora[f0:f1, c0:c1], 20, 90)
    a = a - a.mean()
    na = np.sqrt((a * a).sum())
    if na < 1e-6:
        return 0.0, 0.0, 0.0
    g0, g1 = max(0, f0 - buscar), min(ALTO, f1 + buscar)
    k0, k1 = max(0, c0 - buscar), min(ANCHO, c1 + buscar)
    b = np.clip(-antes[g0:g1, k0:k1], 20, 90)
    fil, col = b.shape[0] - a.shape[0] + 1, b.shape[1] - a.shape[1] + 1
    # correlacion normalizada con FFT + sumas acumuladas
    s = (b.shape[0] + a.shape[0], b.shape[1] + a.shape[1])
    num = np.fft.irfft2(np.fft.rfft2(b, s) * np.conj(np.fft.rfft2(a, s)), s)[:fil, :col]

    def suma(z):
        q = np.pad(z.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        h, w = a.shape
        return q[h:, w:] - q[:-h, w:] - q[h:, :-w] + q[:-h, :-w]

    var = suma(b * b) - suma(b) ** 2 / a.size
    r = num / (na * np.sqrt(np.maximum(var, 1e-6)))
    i, j = np.unravel_index(np.argmax(r), r.shape)
    return float(c0 - (k0 + j)), float(f0 - (g0 + i)), float(r[i, j])


def movimiento(imagenes, caja):
    """Velocidad (km/h este, km/h norte, confianza) con pares separados 20-40 min."""
    t1, ult = imagenes[-1]
    vs = []
    for t0, ant in imagenes[:-1]:
        dt = (t1 - t0).total_seconds() / 3600
        if not 0.3 <= dt <= 0.7:
            continue
        dx, dy, r = _desplazamiento(ult, ant, caja, int(np.ceil(90 * dt / KM_PX)))
        if r > 0.5:
            vs.append((dx * KM_PX / dt, -dy * KM_PX / dt, r))
    if not vs:
        return 0.0, 0.0, 0.0
    v = np.array(vs)
    return float(np.median(v[:, 0])), float(np.median(v[:, 1])), float(v[:, 2].mean())


N_FLUJO = 16  # la zona se divide en 16 x 16 para dibujar un movimiento continuo


def flujo(imagenes):
    """Campo de movimiento de las nubes en la zona: dos matrices N x N (km/h este, km/h norte)."""
    t1, ult = imagenes[-1]
    pares = [(h, im) for h, im in imagenes[:-1] if 0.3 <= (t1 - h).total_seconds() / 3600 <= 0.6]
    ve, vn, w = (np.zeros((N_FLUJO, N_FLUJO)) for _ in range(3))
    if not pares:
        return ve, vn
    t0, ant = pares[0]
    dt = (t1 - t0).total_seconds() / 3600
    b = int(np.ceil(70 * dt / KM_PX))
    for i in range(N_FLUJO):
        for j in range(N_FLUJO):
            f, c = int((i + 0.5) * ALTO / N_FLUJO), int((j + 0.5) * ANCHO / N_FLUJO)
            dx, dy, r = _desplazamiento(ult, ant, (max(0, f - 32), min(ALTO, f + 32), max(0, c - 32), min(ANCHO, c + 32)), b)
            ve[i, j], vn[i, j], w[i, j] = dx * KM_PX / dt, -dy * KM_PX / dt, max(0.0, r - 0.4) ** 2
    # se quitan los saltos aislados y se suaviza dando mas peso a lo confiable
    raro = np.hypot(ve - ndi.median_filter(ve, 3), vn - ndi.median_filter(vn, 3)) > 25
    w[raro] = 0
    s = ndi.gaussian_filter(w, 1.1) + 1e-6
    return ndi.gaussian_filter(ve * w, 1.1) / s, ndi.gaussian_filter(vn * w, 1.1) / s


def mm_hora(t_c):
    """Auto-Estimator de NOAA (Vicente et al., 1998): intensidad orientativa segun el tope."""
    t = np.asarray(t_c, dtype=float) + 273.15
    return np.minimum(1.1183e11 * np.exp(-3.6382e-2 * t ** 1.2), 50.0)


def _contorno(m):
    """Contorno simple del area: radio maximo por direccion desde el centro."""
    f, c = np.nonzero(m)
    cf, cc = f.mean(), c.mean()
    ang = np.arctan2(f - cf, c - cc)
    rad = np.hypot(f - cf, c - cc)
    n = 36
    k = ((ang + np.pi) / (2 * np.pi) * n).astype(int) % n
    r = np.zeros(n)
    np.maximum.at(r, k, rad)
    r = np.maximum(r, 1.0)
    r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
    a = (np.arange(n) + 0.5) / n * 2 * np.pi - np.pi
    return cf + r * np.sin(a), cc + r * np.cos(a)


def _latlon(f, c):
    return (np.interp(f, np.arange(ALTO), LATS), np.interp(c, np.arange(ANCHO), LONS))


def tormentas(imagenes, rayos):
    """Lista de tormentas de la ultima imagen. `imagenes` = [(hora, T)], `rayos` = (min, lat, lon)."""
    t = imagenes[-1][1]
    suave = ndi.uniform_filter(t, 3)
    et, n = ndi.label(suave <= UMBRAL, structure=np.ones((3, 3)))
    if len(rayos):
        rc, rf = a_pixel(rayos[:, 1], rayos[:, 2])
        rc = np.clip(np.round(rc).astype(int), 0, ANCHO - 1)
        rf = np.clip(np.round(rf).astype(int), 0, ALTO - 1)
    salida = []
    for i, corte in enumerate(ndi.find_objects(et), 1):
        m = et == i
        area = m.sum() * KM_PX ** 2
        if area < AREA_MIN:
            continue
        dist = ndi.distance_transform_edt(~m) * KM_PX
        # zona activa: topes muy frios o rayos. El resto de la nube es la parte exterior, con lluvia mas suave
        activa = m & (suave <= ACTIVA)
        if len(rayos):
            suyos = dist[rf, rc] <= 12
            activa[rf[suyos], rc[suyos]] = True
        nucleo = ndi.distance_transform_edt(~activa) * KM_PX if activa.any() else None
        nr = int((dist[rf, rc] <= 12).sum()) if len(rayos) else 0
        tmin = float(t[m].min())
        if tmin > -60 and nr == 0:
            continue  # nube alta sin actividad: no es tormenta
        f0, f1 = max(0, corte[0].start - MARGEN), min(ALTO, corte[0].stop + MARGEN)
        c0, c1 = max(0, corte[1].start - MARGEN), min(ANCHO, corte[1].stop + MARGEN)
        ve, vn, conf = movimiento(imagenes, (f0, f1, c0, c1))
        ant = [im for h, im in imagenes[:-1]
               if 0.3 <= (imagenes[-1][0] - h).total_seconds() / 3600 <= 0.7]
        crece = None
        if ant:
            antes = (ant[0][f0:f1, c0:c1] <= UMBRAL).sum()
            crece = float((t[f0:f1, c0:c1] <= UMBRAL).sum() / max(antes, 1))
        ff, cc = ndi.center_of_mass(m)
        la, lo = _latlon(ff, cc)
        pf, pc = _contorno(m)
        pla, plo = _latlon(np.clip(pf, 0, ALTO - 1), np.clip(pc, 0, ANCHO - 1))
        salida.append(dict(
            m=m, dist=dist, nucleo=nucleo, lat=float(la), lon=float(lo), area=float(area), tmin=tmin, rayos=nr,
            ve=ve, vn=vn, conf=conf, crece=crece,
            borde=[[round(float(a), 3), round(float(b), 3)] for a, b in zip(pla, plo)]))
    return salida


def llegada(s, lat, lon):
    """(distancia km, minutos hasta llegar o None, intensidad mm/h de la parte que llega)."""
    c, f = a_pixel(lat, lon)
    d0 = float(ndi.map_coordinates(s["dist"], [[f], [c]], order=1, mode="nearest")[0])
    if d0 <= RADIO:
        return d0, 0
    if s["conf"] < 0.5 or np.hypot(s["ve"], s["vn"]) < 5:
        return d0, None
    mins = np.arange(5, MAX_MIN + 1, 5)
    cs = c - s["ve"] * mins / 60 / KM_PX
    fs = f + s["vn"] * mins / 60 / KM_PX
    d = ndi.map_coordinates(s["dist"], [fs, cs], order=1, mode="constant", cval=1e9)
    ok = np.nonzero(d <= RADIO)[0]
    return d0, (int(mins[ok[0]]) if len(ok) else None)


def duracion(s, lat, lon, eta):
    """Minutos que la nube de tormenta seguiria sobre el lugar desde que llega.

    Devuelve (minutos, es_minimo). es_minimo = True si no termina de pasar en 3 horas.
    Usa el desplazamiento, corregido con lo observado en tormentas pasadas.
    """
    if s["conf"] < 0.5:
        return None, False
    c, f = a_pixel(lat, lon)
    mins = np.arange(eta, eta + 181, 5)
    d = ndi.map_coordinates(s["dist"], [f + s["vn"] * mins / 60 / KM_PX, c - s["ve"] * mins / 60 / KM_PX],
                            order=1, mode="constant", cval=1e9)
    fuera = np.nonzero(d > RADIO)[0]
    if not len(fuera):
        return 180, True
    # Las tormentas se deshacen antes de terminar de pasar: con 142 casos reales de 2026
    # la duracion observada fue cerca de 0,55 veces la que da solo el desplazamiento.
    return int(max(round((mins[fuera[0]] - eta) * 0.55 / 10) * 10, 10)), False


def nivel_de(tope, rayos15=0):
    """1 debil, 2 moderado, 3 fuerte, 4 extremo: los mismos cortes de color del mapa, y los rayos cercanos lo suben."""
    return max(1, sum(tope <= x for x in NIVELES), 2 if rayos15 else 0, 3 if rayos15 >= 10 else 0, 4 if rayos15 >= 40 else 0)


def evaluar(sts, t, rayos, lat, lon, edad=0, rayos_ok=True):
    """Situacion de un lugar: nivel 0 tranquilo, 1 vigilancia, 2 aviso, 3 alerta.

    `edad` = minutos desde que el satelite vio la zona; se descuenta de la llegada y la duracion.
    """
    c, f = a_pixel(lat, lon)
    ci, fi = int(round(float(c))), int(round(float(f)))
    aqui = float(t[max(0, fi - 1):fi + 2, max(0, ci - 1):ci + 2].mean())
    r = dict(nivel=0, tope=round(aqui, 1), mmh=0.0, eta=None, dist=None, rayos30=0, rayos15=0)
    if len(rayos):
        km = np.hypot((rayos[:, 1] - lat) * 110.6, (rayos[:, 2] - lon) * 111.1)
        r["rayos30"] = int((km <= 30).sum())
        r["rayos15"] = int((km <= 15).sum())
        r["rayo_km"] = round(float(km.min()), 1)
    mejor = None
    for k, s in enumerate(sts):
        d, eta = llegada(s, lat, lon)
        clave = (eta if eta is not None else 999, d)
        if mejor is None or clave < mejor[0]:
            mejor = (clave, k, d, eta)
    if mejor:
        _, k, d, eta = mejor
        s = sts[k]
        c0, f0 = a_pixel(lat, lon)
        fm, cm = np.nonzero(s["m"])
        j = np.argmin((fm - f0) ** 2 + (cm - c0) ** 2)
        r.update(vel=round(float(np.hypot(s["ve"], s["vn"]))) if s["conf"] >= 0.5 else None,
                 rumbo=rumbo(s["ve"], s["vn"]) if np.hypot(s["ve"], s["vn"]) >= 5 else None,
                 tend=None if not s["crece"] else 1 if s["crece"] > 1.2 else -1 if s["crece"] < 0.8 else 0,
                 mmh=round(float(mm_hora(np.percentile(t[s["m"]], 40))), 1) if eta else 0.0)
        r.update(tormenta=k, dist=round(d), eta=eta,
                 donde=rumbo(cm[j] - c0, f0 - fm[j]) if d > RADIO else None)

        def paso(desde):
            """Tope mas frio de la nube que pasaria por la ciudad en la hora que sigue a `desde` minutos."""
            m = np.arange(desde, desde + 61, 5)
            return float(ndi.map_coordinates(ndi.uniform_filter(t, 3), [f0 + s["vn"] * m / 60 / KM_PX, c0 - s["ve"] * m / 60 / KM_PX], order=1, mode="nearest").min())
        if eta is not None:
            r["dura"], r["dura_min"] = duracion(s, lat, lon, eta)
            if eta == 0 and r["dura"] and not r["dura_min"]:
                r["dura"] = max(10, int(round((r["dura"] - edad) / 10) * 10))
            if eta:
                eta = r["eta"] = max(5, int(round((eta - edad) / 5) * 5))
        if eta == 0:
            r["mmh"] = round(float(mm_hora(aqui)), 1)
            if rayos_ok and r["rayos15"] == 0:
                r["mmh"] = min(r["mmh"], 6.0)  # sin rayos a 15 km es la parte extendida de la nube: llueve, pero no fuerte
            r["nivel"] = 3 if (r["rayos15"] or r["rayos30"] >= 3 or aqui <= -60) else 2
            if rayos_ok and r["rayos30"] == 0 and aqui > UMBRAL:
                # solo el borde de la nube y sin rayos: resto de tormenta, no lluvia fuerte
                r.update(nivel=1, resto=True, mmh=0.0, dura=None)
            elif rayos_ok and r["nivel"] == 2:
                # nube de tormenta encima pero sin rayos cerca: es la zona exterior. La activa puede venir detras
                _, n = llegada(dict(s, dist=s["nucleo"]), lat, lon) if s["nucleo"] is not None else (0, None)
                if n != 0:
                    r.update(clase="exterior", mmh=min(r["mmh"], 2.4), activa=max(5, int(round((n - edad) / 5) * 5)) if n else None)
            r["grado"] = nivel_de(aqui, r["rayos15"]) if not r.get("activa") else nivel_de(paso(r["activa"]))
        elif eta is not None:
            r["nivel"] = 3 if eta <= 40 and s["rayos"] else 2
            _, n = llegada(dict(s, dist=s["nucleo"]), lat, lon) if s["nucleo"] is not None else (0, None)
            r["activa"] = max(5, int(round((n - edad) / 5) * 5)) if n else None
            if rayos_ok and n is None:
                r.update(clase="exterior", nivel=2)
            # nivel de la parte de la nube que va a pasar por la ciudad en la hora siguiente
            r["grado"] = nivel_de(paso(eta), r["rayos15"])
        elif d <= 120:
            r["nivel"] = 1
    if r["rayos30"] >= 3 and r["nivel"] < 3 and r["rayos15"]:
        r["nivel"] = 3
    if r["nivel"] >= 2:
        r.setdefault("grado", nivel_de(aqui, r["rayos15"]))  # rayos cerca sin una tormenta que venga hacia aqui
    return r
