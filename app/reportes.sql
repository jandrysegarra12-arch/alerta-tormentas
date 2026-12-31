-- Una respuesta por persona, ciudad y cuarto de hora, junto con lo que veia el satelite en ese momento.
CREATE TABLE IF NOT EXISTS reportes (
  bloque INTEGER NOT NULL, lugar TEXT NOT NULL, quien TEXT NOT NULL,
  t INTEGER NOT NULL,        -- segundos
  v INTEGER NOT NULL,        -- 0 no llueve, 1 llueve poco, 2 llueve fuerte
  origen TEXT NOT NULL,      -- app, aviso o aeropuerto
  z TEXT,                    -- lectura del satelite y de los modelos
  ip TEXT,                   -- huella diaria para limitar abusos; se borra a los dos dias
  PRIMARY KEY (bloque, lugar, quien)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS por_hora ON reportes (t);

-- Uso de la app: un registro por dispositivo y dia, con un identificador al azar que no dice quien es.
CREATE TABLE IF NOT EXISTS visitas (
  dia INTEGER NOT NULL, quien TEXT NOT NULL, t INTEGER NOT NULL, veces INTEGER NOT NULL DEFAULT 1,
  equipo TEXT, instalada INTEGER, lugares TEXT, ip TEXT, nubes TEXT, -- nubes: si el mapa se dibuja bien y con que tarjeta grafica
  PRIMARY KEY (dia, quien)
) WITHOUT ROWID;
-- Calificacion y comentario: una por dispositivo, se puede cambiar.
CREATE TABLE IF NOT EXISTS opiniones (
  quien TEXT PRIMARY KEY, t INTEGER NOT NULL, estrellas INTEGER NOT NULL, texto TEXT, equipo TEXT, ip TEXT
) WITHOUT ROWID;
-- Contadores por dia: avisos enviados, avisos abiertos, hora de entrada y uso de la IA.
CREATE TABLE IF NOT EXISTS conteo (dia INTEGER NOT NULL, clave TEXT NOT NULL, n REAL NOT NULL, PRIMARY KEY (dia, clave)) WITHOUT ROWID;
-- Lo que decidio la IA al revisar los reportes.
CREATE TABLE IF NOT EXISTS decisiones (t INTEGER NOT NULL, lugar TEXT NOT NULL, d TEXT NOT NULL, PRIMARY KEY (t, lugar)) WITHOUT ROWID;
-- Ultima pregunta "¿Está lloviendo?" enviada a cada dispositivo: si no la ha respondido, sale al abrir la app.
CREATE TABLE IF NOT EXISTS preguntas (quien TEXT PRIMARY KEY, lugar TEXT NOT NULL, t INTEGER NOT NULL) WITHOUT ROWID;
-- Calles inundadas: cada persona envia la suya con una foto. La foto se borra a las 24 horas y el resto a los 30 dias.
CREATE TABLE IF NOT EXISTS calles (
  id TEXT PRIMARY KEY, calle TEXT NOT NULL, quien TEXT NOT NULL, ip TEXT, t INTEGER NOT NULL,
  h INTEGER NOT NULL,        -- 1 tobillo, 2 rodilla, 3 mas arriba
  estado INTEGER NOT NULL,   -- 0 rechazada, 1 aceptada, 2 borrada, 3 en revision, 4 persona bloqueada
  seguro INTEGER NOT NULL,   -- 1 si estaba junto a la calle y habia llovido: se muestra con una sola persona
  privado INTEGER NOT NULL, nota TEXT, foto BLOB
);
CREATE INDEX IF NOT EXISTS calles_hora ON calles (t);
CREATE INDEX IF NOT EXISTS calles_quien ON calles (quien);
-- "Ya bajo el agua": una respuesta por persona y calle. Se borra a los dos dias.
CREATE TABLE IF NOT EXISTS bajadas (calle TEXT NOT NULL, quien TEXT NOT NULL, ip TEXT, t INTEGER NOT NULL, PRIMARY KEY (calle, quien)) WITHOUT ROWID;
-- Calles que ya se avisaron, para no repetir, y avisos que faltan por salir.
CREATE TABLE IF NOT EXISTS anuncios (calle TEXT PRIMARY KEY, t INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cola (id TEXT PRIMARY KEY, t INTEGER NOT NULL, d TEXT NOT NULL) WITHOUT ROWID;
-- Historial de inundaciones: dia y calle, sin datos de las personas. No se borra.
CREATE TABLE IF NOT EXISTS historial (
  dia TEXT NOT NULL, calle TEXT NOT NULL, origen TEXT NOT NULL, -- gente o prensa
  n INTEGER NOT NULL, h INTEGER NOT NULL, mm REAL,              -- personas, altura del agua y lluvia estimada en 12 horas
  ini INTEGER, fin INTEGER, fuente TEXT,                        -- primera y ultima vez que se publico o reporto, y de donde salio
  PRIMARY KEY (dia, calle, origen)
) WITHOUT ROWID;
-- Preguntar a la app: solo cuantas hizo cada dispositivo ese dia, no que pregunto. Se borra a los dos dias.
CREATE TABLE IF NOT EXISTS consultas (dia INTEGER NOT NULL, quien TEXT NOT NULL, ip TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, quien, ip)) WITHOUT ROWID;
-- Respuestas de los ultimos minutos, por huella de la pregunta: si alguien repite la misma, no se gasta IA otra vez.
CREATE TABLE IF NOT EXISTS respuestas (k TEXT PRIMARY KEY, t INTEGER NOT NULL, r TEXT NOT NULL) WITHOUT ROWID;
-- Lluvia por hora y mareas de cada dia, para el informe de inundacion.
CREATE TABLE IF NOT EXISTS jornadas (dia TEXT PRIMARY KEY, d TEXT NOT NULL) WITHOUT ROWID;

-- Marcador: lo que anuncio cada fuente antes de que empiece el dia (d, de 07:00 a 20:00) o la noche (n, de 20:00 a 07:00).
CREATE TABLE IF NOT EXISTS marcador (dia TEXT NOT NULL, parte TEXT NOT NULL, lugar TEXT NOT NULL, fuente TEXT NOT NULL, p INTEGER, mm REAL, PRIMARY KEY (dia, parte, lugar, fuente)) WITHOUT ROWID;
-- Lo que observaron los aeropuertos y las estaciones en esa parte. Cada bit es una hora: observada, con lluvia, con lluvia fuerte.
CREATE TABLE IF NOT EXISTS observado (dia TEXT NOT NULL, parte TEXT NOT NULL, lugar TEXT NOT NULL, horas INTEGER NOT NULL, moja INTEGER NOT NULL, fuerte INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, parte, lugar)) WITHOUT ROWID;
-- Los 212 pronosticos de cada parte, por modelo: [% con lluvia, mm promedio, cuantos]. Sirven para probar si mejoran la probabilidad.
CREATE TABLE IF NOT EXISTS conjunto (dia TEXT NOT NULL, parte TEXT NOT NULL, lugar TEXT NOT NULL, d TEXT NOT NULL, PRIMARY KEY (dia, parte, lugar)) WITHOUT ROWID;
-- "¿Llovió hoy?": una respuesta por persona, ciudad y dia (0 no, 1 poco, 2 fuerte).
CREATE TABLE IF NOT EXISTS dias (dia TEXT NOT NULL, lugar TEXT NOT NULL, quien TEXT NOT NULL, v INTEGER NOT NULL, t INTEGER NOT NULL, ip TEXT, PRIMARY KEY (dia, lugar, quien)) WITHOUT ROWID;
-- Repaso que la app hace de si misma cada mañana, para el panel del dueño.
CREATE TABLE IF NOT EXISTS repasos (dia TEXT PRIMARY KEY, d TEXT NOT NULL) WITHOUT ROWID;
