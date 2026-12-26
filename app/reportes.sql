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
