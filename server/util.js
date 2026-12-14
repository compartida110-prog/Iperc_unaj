import { query, one } from './db.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const err = (status, message, extra) => new HttpError(status, message, extra);

/** Envuelve handlers async para que los errores lleguen al middleware de errores. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function id(v, nombre = 'id') {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw err(400, `Parámetro inválido: ${nombre}`);
  return n;
}
export const idOpt = (v) => (v === undefined || v === null || v === '' ? null : id(v));

export function texto(v, { max = 2000, req = false, nombre = 'campo' } = {}) {
  if (v === undefined || v === null) { if (req) throw err(400, `Falta ${nombre}`); return null; }
  const s = String(v).trim();
  if (!s) { if (req) throw err(400, `Falta ${nombre}`); return null; }
  if (s.length > max) throw err(400, `${nombre} supera ${max} caracteres`);
  return s;
}

export function fecha(v, { req = false, nombre = 'fecha' } = {}) {
  if (v === undefined || v === null || v === '') { if (req) throw err(400, `Falta ${nombre}`); return null; }
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw err(400, `${nombre} inválida (usa AAAA-MM-DD)`);
  return s;
}

/** Fecha de hoy en America/Lima como AAAA-MM-DD. */
export function hoy() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function sumarDias(isoDate, dias) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
export function sumarMeses(isoDate, meses) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + meses);
  return d.toISOString().slice(0, 10);
}
// Las columnas DATE pueden llegar como objeto Date (exportaciones): se pasan a ISO antes de dar formato dd/mm/aaaa.
export const fmtFecha = (v) => {
  if (!v) return '';
  const iso = v instanceof Date ? v.toISOString() : String(v);
  return iso.slice(0, 10).split('-').reverse().join('/');
};

export const tieneRol = (user, ...roles) => !!user && roles.some((r) => user.roles.includes(r));

const DEFAULTS = {
  institucion: 'Universidad Nacional de Juliaca',
  sigla: 'UNAJ',
  responsable_sst_nombre: '',
  vigencia_meses: 12,
  ver_matrices_usuarios: true,
  recordatorio_dias: 3,
  aviso_matriz_dias: 30,
  plazo_accion_dias: 30,
};
export async function getConfig() {
  const rows = await query('SELECT clave, valor FROM configuracion');
  const cfg = { ...DEFAULTS };
  for (const r of rows) cfg[r.clave] = r.valor;
  return cfg;
}
export const CONFIG_DEFAULTS = DEFAULTS;

/** Áreas que un usuario administra como jefe, incluyendo las dependientes. */
export async function areasDeJefe(userId) {
  const rows = await query(
    `WITH RECURSIVE t AS (
       SELECT id FROM areas WHERE jefe_id = $1
       UNION SELECT a.id FROM areas a JOIN t ON a.parent_id = t.id
     ) SELECT id FROM t`, [userId]);
  return rows.map((r) => r.id);
}

/** Usuarios con rol responsable_sst activos. */
export async function responsablesSst(q = { query }) {
  return q.query(`SELECT id, nombre FROM usuarios WHERE activo AND roles @> '"responsable_sst"'::jsonb`);
}

/** Jefe (ascendiendo por el árbol) de un área. */
export async function jefeDeArea(areaId, q = { query }) {
  const r = (await q.query(
    `WITH RECURSIVE t AS (
       SELECT id, parent_id, jefe_id, 0 AS n FROM areas WHERE id = $1
       UNION ALL SELECT a.id, a.parent_id, a.jefe_id, t.n + 1 FROM areas a JOIN t ON a.id = t.parent_id
     ) SELECT jefe_id FROM t WHERE jefe_id IS NOT NULL ORDER BY n LIMIT 1`, [areaId]))[0];
  return r?.jefe_id ?? null;
}

export async function notificar(q, usuarioId, { tipo, titulo, mensaje = null, enlace = null, clave = null }) {
  if (!usuarioId) return;
  await q.query(
    `INSERT INTO notificaciones (usuario_id, clave, tipo, titulo, mensaje, enlace)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (usuario_id, clave) DO NOTHING`,
    [usuarioId, clave, tipo, titulo, mensaje, enlace]);
}

export async function nextCodigo(q, prefijo, tabla, columna = 'codigo') {
  const anio = hoy().slice(0, 4);
  const base = `${prefijo}-${anio}-`;
  const r = await q.query(`SELECT COUNT(*)::int AS n FROM ${tabla} WHERE ${columna} LIKE $1`, [`${base}%`]);
  return `${base}${String((r[0]?.n ?? 0) + 1).padStart(4, '0')}`;
}

/** INSERT genérico. `obj` = columnas → valores; `jsonb` = columnas que se envían como JSON. */
export async function ins(q, tabla, obj, jsonb = []) {
  const cols = Object.keys(obj);
  const vals = cols.map((c) => (jsonb.includes(c) && obj[c] !== null && obj[c] !== undefined ? JSON.stringify(obj[c]) : obj[c] ?? null));
  const ph = cols.map((c, i) => `$${i + 1}${jsonb.includes(c) ? '::jsonb' : ''}`);
  const r = await q.query(`INSERT INTO ${tabla} (${cols.join(',')}) VALUES (${ph.join(',')}) RETURNING *`, vals);
  return r[0];
}
/** UPDATE genérico por id. */
export async function upd(q, tabla, idv, obj, jsonb = []) {
  const cols = Object.keys(obj);
  const vals = cols.map((c) => (jsonb.includes(c) && obj[c] !== null && obj[c] !== undefined ? JSON.stringify(obj[c]) : obj[c] ?? null));
  const set = cols.map((c, i) => `${c}=$${i + 1}${jsonb.includes(c) ? '::jsonb' : ''}`);
  const r = await q.query(`UPDATE ${tabla} SET ${set.join(',')} WHERE id=$${cols.length + 1} RETURNING *`, [...vals, idv]);
  return r[0];
}
