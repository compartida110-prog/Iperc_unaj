import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { DATA_DIR, one, query } from './db.js';
import { ah, err, id as pid } from './util.js';
import { getCtx } from './permisos.js';
import { auditar } from './audit.js';

export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const PERMITIDOS = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

export const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    // Nombre aleatorio: nunca se usa el nombre original en disco.
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (PERMITIDOS[file.mimetype] || '.bin')),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => (PERMITIDOS[file.mimetype] ? cb(null, true) : cb(err(400, 'Tipo de archivo no permitido (usa JPG, PNG, WEBP, PDF, DOCX o XLSX)'))),
});

export async function guardarArchivos(q, entidad, entidadId, files = [], user = null) {
  const out = [];
  for (const f of files) {
    const r = await q.query(
      `INSERT INTO archivos (entidad, entidad_id, archivo, nombre_original, mime, subido_por)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [entidad, entidadId, f.filename, Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200), f.mimetype, user?.id ?? null]);
    out.push(r[0].id);
  }
  return out;
}

export const archivosDe = (entidad, entidadId) =>
  query('SELECT id, nombre_original, mime, creado_en FROM archivos WHERE entidad=$1 AND entidad_id=$2 ORDER BY id', [entidad, entidadId]);

/** Dueño/área de la entidad a la que pertenece un archivo, para decidir permisos. */
async function contexto(entidad, entidadId) {
  if (entidad === 'reporte') return one('SELECT area_id, reportado_por AS dueno FROM reportes WHERE id=$1', [entidadId]);
  if (entidad === 'accion') return one('SELECT area_id, responsable_id AS dueno FROM acciones WHERE id=$1', [entidadId]);
  if (entidad === 'inspeccion') return one('SELECT area_id, inspector_id AS dueno FROM inspecciones WHERE id=$1', [entidadId]);
  return null;
}

export const archivosRouter = express.Router();

archivosRouter.get('/:id', ah(async (req, res) => {
  const a = await one('SELECT * FROM archivos WHERE id=$1', [pid(req.params.id)]);
  if (!a) throw err(404, 'Archivo no encontrado');
  const c = await contexto(a.entidad, a.entidad_id);
  const ctx = await getCtx(req);
  const permitido = c && (ctx.todo || c.dueno === req.user.id || (c.area_id && ctx.areas.has(c.area_id)));
  if (!permitido) throw err(403, 'No tienes acceso a este archivo');
  const ruta = path.join(UPLOAD_DIR, path.basename(a.archivo));
  if (!fs.existsSync(ruta)) throw err(404, 'El archivo ya no está en el disco');
  res.setHeader('Content-Type', a.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.nombre_original || 'archivo')}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(ruta);
}));

archivosRouter.post('/', upload.array('archivos', 6), ah(async (req, res) => {
  const entidad = String(req.body.entidad || '');
  if (!['accion', 'inspeccion', 'reporte'].includes(entidad)) throw err(400, 'Entidad inválida');
  const eid = pid(req.body.entidad_id, 'entidad_id');
  const c = await contexto(entidad, eid);
  if (!c) throw err(404, 'No existe la entidad');
  const ctx = await getCtx(req);
  const puede = ctx.resp || c.dueno === req.user.id || (c.area_id && ctx.areas.has(c.area_id));
  if (!puede) throw err(403, 'No puedes adjuntar archivos aquí');
  if (!req.files?.length) throw err(400, 'No se recibió ningún archivo');
  const ids = await guardarArchivos({ query }, entidad, eid, req.files, req.user);
  await auditar(null, req.user, 'adjuntar_archivo', entidad, eid, { archivos: req.files.length });
  res.status(201).json({ ids });
}));

archivosRouter.delete('/:id', ah(async (req, res) => {
  const a = await one('SELECT * FROM archivos WHERE id=$1', [pid(req.params.id)]);
  if (!a) throw err(404, 'Archivo no encontrado');
  const ctx = await getCtx(req);
  if (!(ctx.resp || a.subido_por === req.user.id)) throw err(403, 'No puedes borrar este archivo');
  await query('DELETE FROM archivos WHERE id=$1', [a.id]);
  fs.rm(path.join(UPLOAD_DIR, path.basename(a.archivo)), { force: true }, () => {});
  await auditar(null, req.user, 'borrar_archivo', a.entidad, a.entidad_id, { archivo: a.nombre_original });
  res.json({ ok: true });
}));
