-- Esquema IPERC UNAJ (PostgreSQL). Idempotente: se puede ejecutar en cada arranque.

CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  cargo TEXT,                                    -- cargo en la universidad (p. ej. Presidente de la Comisión Organizadora)
  roles JSONB NOT NULL DEFAULT '["usuario"]',   -- admin | responsable_sst | jefe_area | usuario | comite | autoridad
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS configuracion (
  clave TEXT PRIMARY KEY,
  valor JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS sedes (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  ciudad TEXT,
  activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS areas (
  id SERIAL PRIMARY KEY,
  sede_id INT NOT NULL REFERENCES sedes(id),
  parent_id INT REFERENCES areas(id),
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'otro',  -- facultad, departamento, escuela, laboratorio, taller, oficina, aula, planta, servicio, otro
  codigo TEXT,
  jefe_id INT REFERENCES usuarios(id),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (sede_id, nombre)
);

CREATE TABLE IF NOT EXISTS procesos (
  id SERIAL PRIMARY KEY,
  area_id INT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (area_id, nombre)
);

CREATE TABLE IF NOT EXISTS actividades (
  id SERIAL PRIMARY KEY,
  proceso_id INT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  rutinaria BOOLEAN NOT NULL DEFAULT TRUE,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (proceso_id, nombre)
);

-- Catálogos genéricos: categoria_peligro, peligro (parent = categoría), consecuencia, tipo_dano, forma_accidente
CREATE TABLE IF NOT EXISTS catalogos (
  id SERIAL PRIMARY KEY,
  tipo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT,              -- en 'peligro': consecuencia típica
  parent_id INT REFERENCES catalogos(id),
  estado TEXT NOT NULL DEFAULT 'aprobado' CHECK (estado IN ('aprobado','propuesto','rechazado')),
  propuesto_por INT REFERENCES usuarios(id),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tipo, nombre)
);

CREATE TABLE IF NOT EXISTS metodologias (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  tipo TEXT NOT NULL CHECK (tipo IN ('matriz','producto','suma')),
  activa BOOLEAN NOT NULL DEFAULT FALSE,
  config JSONB NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matrices (
  id SERIAL PRIMARY KEY,
  codigo TEXT NOT NULL,                 -- ej. IPERC-AYA-001
  grupo_id INT NOT NULL,                -- identifica todas las versiones de una misma matriz
  version INT NOT NULL DEFAULT 1,
  titulo TEXT NOT NULL,
  area_id INT NOT NULL REFERENCES areas(id),
  proceso_id INT REFERENCES procesos(id),
  puesto_trabajo TEXT,                  -- puesto o grupo de puestos al que aplica la matriz (formato por índices)
  centro_trabajo TEXT,
  metodologia_id INT NOT NULL REFERENCES metodologias(id),
  metodologia_snapshot JSONB,           -- se congela al aprobar
  estado TEXT NOT NULL DEFAULT 'borrador'
    CHECK (estado IN ('borrador','en_revision','aprobada','vigente','vencida','archivada')),
  elaborado_por INT NOT NULL REFERENCES usuarios(id),
  revisado_por INT REFERENCES usuarios(id),
  aprobado_por INT REFERENCES usuarios(id),
  fecha_identificacion DATE,
  fecha_aprobacion DATE,
  vigente_desde DATE,
  vigente_hasta DATE,
  motivo_version TEXT,
  observaciones_revision TEXT,
  copiada_de_id INT REFERENCES matrices(id),
  requiere_revision BOOLEAN NOT NULL DEFAULT FALSE,
  motivo_revision TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (grupo_id, version)
);
CREATE INDEX IF NOT EXISTS ix_matrices_area ON matrices(area_id);
CREATE INDEX IF NOT EXISTS ix_matrices_estado ON matrices(estado);

CREATE TABLE IF NOT EXISTS matriz_participantes (
  id SERIAL PRIMARY KEY,
  matriz_id INT NOT NULL REFERENCES matrices(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  cargo TEXT,
  tipo TEXT NOT NULL DEFAULT 'trabajador' CHECK (tipo IN ('trabajador','comite','jefe','autoridad','responsable_sst','otro'))
);

CREATE TABLE IF NOT EXISTS iperc_lineas (
  id SERIAL PRIMARY KEY,
  matriz_id INT NOT NULL REFERENCES matrices(id) ON DELETE CASCADE,
  orden INT NOT NULL DEFAULT 0,
  actividad_id INT REFERENCES actividades(id) ON DELETE SET NULL,
  proceso_texto TEXT,
  puesto_texto TEXT,
  actividad_texto TEXT NOT NULL,
  rutinaria BOOLEAN NOT NULL DEFAULT TRUE,
  categoria_id INT REFERENCES catalogos(id),
  peligro_id INT REFERENCES catalogos(id),
  peligro_texto TEXT NOT NULL,
  riesgo TEXT,
  consecuencia_id INT REFERENCES catalogos(id),
  consecuencia TEXT,
  tipos_dano JSONB NOT NULL DEFAULT '[]',     -- persona, equipo, proceso, ambiente
  forma_accidente_id INT REFERENCES catalogos(id),
  expuestos INT,
  controles_existentes TEXT,
  accion_mejora TEXT,                    -- columna «Acción de mejora» (formato por área)
  maquinas_equipos TEXT,                 -- columna «Máquinas / equipos»
  requisito_legal TEXT,
  indices JSONB,                 -- desglose A,B,C,D de la probabilidad (metodología «suma»)
  indices_res JSONB,
  prob_codigo TEXT,
  sev_codigo TEXT,
  nivel_clave TEXT,
  nivel_numero INT,
  nivel_score INT,
  prob_res_codigo TEXT,
  sev_res_codigo TEXT,
  nivel_res_clave TEXT,
  nivel_res_numero INT,
  nivel_res_score INT,
  justificacion TEXT,
  responsable_id INT REFERENCES usuarios(id),
  plazo DATE,
  copiada BOOLEAN NOT NULL DEFAULT FALSE,   -- fila copiada de otra matriz, pendiente de revisar
  origen_reporte_id INT
);
CREATE INDEX IF NOT EXISTS ix_lineas_matriz ON iperc_lineas(matriz_id);

CREATE TABLE IF NOT EXISTS controles (
  id SERIAL PRIMARY KEY,
  linea_id INT NOT NULL REFERENCES iperc_lineas(id) ON DELETE CASCADE,
  jerarquia TEXT NOT NULL CHECK (jerarquia IN ('eliminacion','sustitucion','ingenieria','administrativo','epp')),
  descripcion TEXT NOT NULL,
  existente BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS ix_controles_linea ON controles(linea_id);

CREATE TABLE IF NOT EXISTS reportes (
  id SERIAL PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  tipo TEXT NOT NULL CHECK (tipo IN ('peligro','incidente','casi_accidente')),
  sede_id INT NOT NULL REFERENCES sedes(id),
  area_id INT REFERENCES areas(id),
  lugar TEXT,
  descripcion TEXT NOT NULL,
  fecha_evento DATE NOT NULL DEFAULT CURRENT_DATE,
  gravedad TEXT NOT NULL DEFAULT 'leve' CHECK (gravedad IN ('leve','moderada','grave','mortal')),
  forma_accidente_id INT REFERENCES catalogos(id),
  personas_afectadas INT NOT NULL DEFAULT 0,
  anonimo BOOLEAN NOT NULL DEFAULT FALSE,
  reportado_por INT REFERENCES usuarios(id),   -- NULL si es anónimo
  estado TEXT NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo','aceptado','vinculado','descartado','cerrado')),
  linea_id INT REFERENCES iperc_lineas(id) ON DELETE SET NULL,
  revisado_por INT REFERENCES usuarios(id),
  comentario_revision TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS archivos (
  id SERIAL PRIMARY KEY,
  entidad TEXT NOT NULL,            -- reporte | accion | inspeccion
  entidad_id INT NOT NULL,
  archivo TEXT NOT NULL,            -- nombre en disco
  nombre_original TEXT,
  mime TEXT,
  subido_por INT REFERENCES usuarios(id),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_archivos_ent ON archivos(entidad, entidad_id);

CREATE TABLE IF NOT EXISTS acciones (
  id SERIAL PRIMARY KEY,
  codigo TEXT,
  origen TEXT NOT NULL DEFAULT 'manual' CHECK (origen IN ('control','inspeccion','reporte','manual')),
  origen_id INT,
  control_id INT REFERENCES controles(id) ON DELETE SET NULL,
  linea_id INT REFERENCES iperc_lineas(id) ON DELETE SET NULL,
  matriz_id INT REFERENCES matrices(id) ON DELETE SET NULL,
  area_id INT REFERENCES areas(id),
  titulo TEXT NOT NULL,
  descripcion TEXT,
  responsable_id INT REFERENCES usuarios(id),
  plazo DATE,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_proceso','cerrada','cancelada')),
  fecha_cierre DATE,
  comentario_cierre TEXT,
  creado_por INT REFERENCES usuarios(id),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_acciones_resp ON acciones(responsable_id);

CREATE TABLE IF NOT EXISTS reevaluaciones (
  id SERIAL PRIMARY KEY,
  linea_id INT NOT NULL REFERENCES iperc_lineas(id) ON DELETE CASCADE,
  accion_id INT REFERENCES acciones(id) ON DELETE SET NULL,
  prob_codigo TEXT NOT NULL,
  sev_codigo TEXT NOT NULL,
  nivel_clave TEXT NOT NULL,
  nivel_numero INT,
  comentario TEXT,
  usuario_id INT REFERENCES usuarios(id),
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checklist_plantillas (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  tipo_area TEXT NOT NULL DEFAULT 'general',
  activo BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id SERIAL PRIMARY KEY,
  plantilla_id INT NOT NULL REFERENCES checklist_plantillas(id) ON DELETE CASCADE,
  orden INT NOT NULL DEFAULT 0,
  texto TEXT NOT NULL,
  critico BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS inspecciones (
  id SERIAL PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  area_id INT NOT NULL REFERENCES areas(id),
  plantilla_id INT REFERENCES checklist_plantillas(id),
  inspector_id INT NOT NULL REFERENCES usuarios(id),
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  estado TEXT NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','completada')),
  observaciones TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inspeccion_respuestas (
  id SERIAL PRIMARY KEY,
  inspeccion_id INT NOT NULL REFERENCES inspecciones(id) ON DELETE CASCADE,
  item_id INT REFERENCES checklist_items(id) ON DELETE SET NULL,
  texto TEXT NOT NULL,
  critico BOOLEAN NOT NULL DEFAULT FALSE,
  resultado TEXT NOT NULL DEFAULT 'pendiente' CHECK (resultado IN ('pendiente','cumple','no_cumple','na')),
  observacion TEXT,
  responsable_id INT REFERENCES usuarios(id),
  plazo DATE,
  accion_id INT REFERENCES acciones(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS objetivos (
  id SERIAL PRIMARY KEY,
  anio INT NOT NULL,
  trimestre INT NOT NULL CHECK (trimestre BETWEEN 1 AND 4),
  indicador TEXT NOT NULL,       -- acciones_a_tiempo | max_incidentes | inspecciones | matrices_vigentes
  meta NUMERIC NOT NULL,
  UNIQUE (anio, trimestre, indicador)
);

CREATE TABLE IF NOT EXISTS comentarios (
  id SERIAL PRIMARY KEY,
  entidad TEXT NOT NULL,
  entidad_id INT NOT NULL,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  texto TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_coment_ent ON comentarios(entidad, entidad_id);

CREATE TABLE IF NOT EXISTS notificaciones (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  clave TEXT,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  mensaje TEXT,
  enlace TEXT,
  leida BOOLEAN NOT NULL DEFAULT FALSE,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, clave)
);

-- Auditoría inmutable (RNF-02): ni UPDATE ni DELETE.
CREATE TABLE IF NOT EXISTS auditoria (
  id SERIAL PRIMARY KEY,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  usuario_id INT,
  usuario_nombre TEXT,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id INT,
  matriz_id INT,
  detalle JSONB
);
CREATE INDEX IF NOT EXISTS ix_aud_matriz ON auditoria(matriz_id);
CREATE INDEX IF NOT EXISTS ix_aud_ent ON auditoria(entidad, entidad_id);

CREATE OR REPLACE FUNCTION auditoria_inmutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El registro de auditoría no se puede modificar ni borrar';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_auditoria_inmutable ON auditoria;
CREATE TRIGGER trg_auditoria_inmutable BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION auditoria_inmutable();

-- Migración v1 -> v2 (idempotente): columnas nuevas y tipo de metodología «suma».
ALTER TABLE matrices ADD COLUMN IF NOT EXISTS puesto_trabajo TEXT;
ALTER TABLE matrices ADD COLUMN IF NOT EXISTS centro_trabajo TEXT;
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS puesto_texto TEXT;
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS requisito_legal TEXT;
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS indices JSONB;
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS indices_res JSONB;
ALTER TABLE metodologias DROP CONSTRAINT IF EXISTS metodologias_tipo_check;
ALTER TABLE metodologias ADD CONSTRAINT metodologias_tipo_check CHECK (tipo IN ('matriz','producto','suma'));

-- Migración v2 -> v3 (idempotente): acción de mejora.
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS accion_mejora TEXT;

-- Migración v3 -> v3.1 (idempotente): integrantes de la universidad.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cargo TEXT;
ALTER TABLE matriz_participantes DROP CONSTRAINT IF EXISTS matriz_participantes_tipo_check;
ALTER TABLE matriz_participantes ADD CONSTRAINT matriz_participantes_tipo_check CHECK (tipo IN ('trabajador','comite','jefe','autoridad','responsable_sst','otro'));

-- Migración (idempotente): columna de máquinas y equipos.
ALTER TABLE iperc_lineas ADD COLUMN IF NOT EXISTS maquinas_equipos TEXT;
