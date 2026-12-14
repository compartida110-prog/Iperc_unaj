import express from 'express';
import { one, query, tx } from '../db.js';
import { ah, err, id as pid, idOpt, texto, fecha, hoy, sumarDias, notificar, jefeDeArea, nextCodigo, ins, getConfig } from '../util.js';
import { getCtx } from '../permisos.js';
import { auditar, diff } from '../audit.js';
import { archivosDe } from '../files.js';
import { evaluar } from '../risk.js';
import { configDe } from './matrices.js';

export const accionesRouter = express.Router();
const ESTADOS = ['pendiente', 'en_proceso', 'cerrada', 'cancelada'];

export const SEL_ACCION = `SELECT x.*, ar.nombre AS area_nombre, s.nombre AS sede_nombre, ur.nombre AS responsable_nombre, m.codigo AS matriz_codigo, m.version AS matriz_version,
    CASE WHEN x.estado IN ('pendiente','en_proceso') AND x.plazo < CURRENT_DATE THEN TRUE ELSE FALSE END AS vencida,
    (SELECT COUNT(*)::int FROM archivos f WHERE f.entidad='accion' AND f.entidad_id=x.id) AS n_evidencias
  FROM acciones x LEFT JOIN areas ar ON ar.id=x.area_id LEFT JOIN sedes s ON s.id=ar.sede_id
  LEFT JOIN usuarios ur ON ur.id=x.responsable_id LEFT JOIN matrices m ON m.id=x.matriz_id`;

export function filtrosAcciones(q, ctx) {
  const w = [];
  const p = [];
  const add = (cond, v) => { p.push(v); w.push(cond.replace('?', `$${p.length}`)); };
  if (q.estado === 'abiertas') w.push(`x.estado IN ('pendiente','en_proceso')`);
  else if (q.estado) add('x.estado = ?', String(q.estado));
  if (q.vencidas === '1') w.push(`x.estado IN ('pendiente','en_proceso') AND x.plazo < CURRENT_DATE`);
  if (q.area_id) add('x.area_id = ?', pid(q.area_id));
  if (q.sede_id) add('ar.sede_id = ?', pid(q.sede_id));
  if (q.responsable_id) add('x.responsable_id = ?', pid(q.responsable_id));
  if (q.origen) add('x.origen = ?', String(q.origen));
  if (q.mias === '1') add('x.responsable_id = ?', ctx.user.id);
  if (q.q) { p.push(`%${String(q.q).slice(0, 80)}%`); w.push(`(x.titulo ILIKE $${p.length} OR x.codigo ILIKE $${p.length})`); }
  if (!ctx.todo) {
    const alcance = [`x.responsable_id = ${ctx.user.id}`];
    if (ctx.areas.size) alcance.push(`x.area_id IN (${[...ctx.areas].join(',')})`);
    w.push(`(${alcance.join(' OR ')})`);
  }
  return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', p };
}

accionesRouter.get('/', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const { where, p } = filtrosAcciones(req.query, ctx);
  res.json(await query(`${SEL_ACCION} ${where} ORDER BY (x.estado IN ('cerrada','cancelada')), x.plazo NULLS LAST, x.id DESC LIMIT 1000`, p));
}));

async function cargar(req, aid) {
  const a = await one(`${SEL_ACCION} WHERE x.id=$1`, [aid]);
  const ctx = await getCtx(req);
  if (!a || !(ctx.todo || a.responsable_id === ctx.user.id || (a.area_id && ctx.areas.has(a.area_id)))) throw err(404, 'Acción no encontrada');
  const gestiona = ctx.resp || (a.area_id && ctx.areas.has(a.area_id));
  return { a, ctx, gestiona, esResponsable: a.responsable_id === ctx.user.id };
}

accionesRouter.get('/:id', ah(async (req, res) => {
  const { a, gestiona, esResponsable } = await cargar(req, pid(req.params.id));
  const [evidencias, linea, reevals] = await Promise.all([
    archivosDe('accion', a.id),
    a.linea_id ? one(`SELECT l.id, l.actividad_texto, l.peligro_texto, l.indices, l.indices_res, l.prob_codigo, l.sev_codigo, l.nivel_clave, l.nivel_numero, l.prob_res_codigo, l.sev_res_codigo, l.nivel_res_clave,
        m.metodologia_snapshot, mt.config AS metodologia_config FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id JOIN metodologias mt ON mt.id=m.metodologia_id WHERE l.id=$1`, [a.linea_id]) : null,
    a.linea_id ? query(`SELECT r.id, r.prob_codigo, r.sev_codigo, r.nivel_clave, r.nivel_numero, r.comentario, r.fecha, u.nombre AS usuario_nombre FROM reevaluaciones r LEFT JOIN usuarios u ON u.id=r.usuario_id WHERE r.accion_id=$1 ORDER BY r.id`, [a.id]) : [],
  ]);
  let metodologia = null;
  if (linea) { metodologia = linea.metodologia_snapshot ?? linea.metodologia_config; delete linea.metodologia_snapshot; delete linea.metodologia_config; }
  res.json({ ...a, evidencias, linea, metodologia, reevaluaciones: reevals, puede_gestionar: gestiona, puede_actualizar: gestiona || esResponsable });
}));

// Crear acción manual o desde un reporte/inspección (RF-17).
accionesRouter.post('/', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const area_id = idOpt(req.body.area_id);
  if (!(ctx.resp || (area_id && ctx.areas.has(area_id)))) throw err(403, 'Solo el Responsable SST o el jefe del área pueden crear acciones');
  const titulo = texto(req.body.titulo, { req: true, nombre: 'título', max: 200 });
  const origen = ['manual', 'reporte', 'inspeccion', 'control'].includes(req.body.origen) ? req.body.origen : 'manual';
  const responsable_id = idOpt(req.body.responsable_id) ?? (area_id ? await jefeDeArea(area_id) : null);
  if (responsable_id && !(await one('SELECT 1 FROM usuarios WHERE id=$1 AND activo', [responsable_id]))) throw err(400, 'El responsable no existe');
  const cfg = await getConfig();
  const a = await tx(async (t) => {
    const codigo = await nextCodigo(t, 'ACC', 'acciones');
    const nueva = await ins(t, 'acciones', {
      codigo, origen, origen_id: idOpt(req.body.origen_id), control_id: idOpt(req.body.control_id), linea_id: idOpt(req.body.linea_id), matriz_id: idOpt(req.body.matriz_id),
      area_id, titulo, descripcion: texto(req.body.descripcion, { max: 2000 }), responsable_id,
      plazo: fecha(req.body.plazo) ?? sumarDias(hoy(), cfg.plazo_accion_dias), creado_por: req.user.id,
    });
    await auditar(t, req.user, 'crear', 'accion', nueva.id, { codigo, titulo, responsable_id }, nueva.matriz_id);
    if (responsable_id && responsable_id !== req.user.id) {
      await notificar(t, responsable_id, { tipo: 'accion', titulo: 'Se te asignó una acción', mensaje: titulo, enlace: '#/acciones' });
    }
    return nueva;
  });
  res.status(201).json({ id: a.id, codigo: a.codigo });
}));

accionesRouter.put('/:id', ah(async (req, res) => {
  const { a, gestiona, esResponsable } = await cargar(req, pid(req.params.id));
  if (['cerrada', 'cancelada'].includes(a.estado)) throw err(409, 'La acción ya está cerrada o cancelada');
  const nuevo = {};
  if (gestiona) {
    if (req.body.titulo !== undefined) nuevo.titulo = texto(req.body.titulo, { req: true, nombre: 'título', max: 200 });
    if (req.body.descripcion !== undefined) nuevo.descripcion = texto(req.body.descripcion, { max: 2000 });
    if (req.body.plazo !== undefined) nuevo.plazo = fecha(req.body.plazo);
    if (req.body.responsable_id !== undefined) nuevo.responsable_id = idOpt(req.body.responsable_id);
  } else if (!esResponsable) throw err(403, 'No puedes modificar esta acción');
  if (req.body.estado !== undefined) {
    if (!['pendiente', 'en_proceso'].includes(req.body.estado)) throw err(400, 'Para cerrar una acción usa la opción «Cerrar acción»');
    nuevo.estado = req.body.estado;
  }
  if (req.body.estado === 'cancelada' && gestiona) nuevo.estado = 'cancelada';
  const cols = Object.keys(nuevo);
  if (!cols.length) return res.json({ ok: true });
  await tx(async (t) => {
    await t.query(`UPDATE acciones SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(', ')} WHERE id=$${cols.length + 1}`, [...cols.map((c) => nuevo[c]), a.id]);
    await auditar(t, req.user, 'editar', 'accion', a.id, diff(a, nuevo), a.matriz_id);
    if (nuevo.responsable_id && nuevo.responsable_id !== a.responsable_id && nuevo.responsable_id !== req.user.id) {
      await notificar(t, nuevo.responsable_id, { tipo: 'accion', titulo: 'Se te asignó una acción', mensaje: a.titulo, enlace: '#/acciones' });
    }
  });
  res.json({ ok: true });
}));

accionesRouter.post('/:id/cancelar', ah(async (req, res) => {
  const { a, gestiona } = await cargar(req, pid(req.params.id));
  if (!gestiona) throw err(403, 'Solo el Responsable SST o el jefe del área pueden cancelar acciones');
  if (['cerrada', 'cancelada'].includes(a.estado)) throw err(409, 'La acción ya está cerrada o cancelada');
  const motivo = texto(req.body.motivo, { req: true, nombre: 'motivo', max: 500 });
  await query(`UPDATE acciones SET estado='cancelada', comentario_cierre=$1, fecha_cierre=$2 WHERE id=$3`, [motivo, hoy(), a.id]);
  await auditar(null, req.user, 'cancelar', 'accion', a.id, { motivo }, a.matriz_id);
  res.json({ ok: true });
}));

// Cerrar con evidencia y reevaluación del riesgo (RF-17, RF-19).
accionesRouter.post('/:id/cerrar', ah(async (req, res) => {
  const { a, gestiona, esResponsable } = await cargar(req, pid(req.params.id));
  if (!(gestiona || esResponsable)) throw err(403, 'No puedes cerrar esta acción');
  if (['cerrada', 'cancelada'].includes(a.estado)) throw err(409, 'La acción ya está cerrada o cancelada');
  const comentario = texto(req.body.comentario, { req: true, nombre: 'comentario de cierre', max: 1500 });
  if (comentario.length < 5) throw err(400, 'Describe brevemente qué se hizo');
  const n = (await one(`SELECT COUNT(*)::int AS n FROM archivos WHERE entidad='accion' AND entidad_id=$1`, [a.id])).n;
  if (!n && !req.body.sin_evidencia) throw err(422, 'Adjunta al menos una evidencia (foto o archivo) antes de cerrar, o marca que no hay evidencia disponible', { codigo: 'EVIDENCIA_REQUERIDA' });
  let reeval = null;
  if (a.linea_id) {
    const sinCambio = req.body.sin_cambio === true || req.body.sin_cambio === 'true';
    if (!req.body.reevaluacion && !sinCambio) throw err(422, 'Reevalúa el riesgo tras la acción (probabilidad y severidad residuales) o indica que no cambia', { codigo: 'REEVALUACION_REQUERIDA' });
    if (req.body.reevaluacion) {
      const l = await one(`SELECT m.metodologia_snapshot, mt.config AS metodologia_config FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id JOIN metodologias mt ON mt.id=m.metodologia_id WHERE l.id=$1`, [a.linea_id]);
      const cfg = configDe(l);
      reeval = evaluar(cfg, req.body.reevaluacion.prob_codigo, req.body.reevaluacion.sev_codigo);
      if (!reeval) throw err(400, 'La probabilidad o la severidad de la reevaluación no son válidas');
    }
  }
  await tx(async (t) => {
    await t.query(`UPDATE acciones SET estado='cerrada', fecha_cierre=$1, comentario_cierre=$2 WHERE id=$3`, [hoy(), comentario, a.id]);
    if (reeval) {
      await ins(t, 'reevaluaciones', { linea_id: a.linea_id, accion_id: a.id, prob_codigo: reeval.prob_codigo, sev_codigo: reeval.sev_codigo, nivel_clave: reeval.nivel_clave, nivel_numero: reeval.numero, comentario, usuario_id: req.user.id });
    }
    await auditar(t, req.user, 'cerrar', 'accion', a.id, { comentario: comentario.slice(0, 200), reevaluacion: reeval ? `${reeval.prob_codigo}${reeval.sev_codigo} → ${reeval.nivel_clave}` : null, a_tiempo: !a.plazo || hoy() <= String(a.plazo).slice(0, 10) }, a.matriz_id);
    if (a.creado_por && a.creado_por !== req.user.id) {
      await notificar(t, a.creado_por, { tipo: 'accion', titulo: `Acción ${a.codigo} cerrada`, mensaje: a.titulo, enlace: '#/acciones' });
    }
  });
  res.json({ ok: true, reevaluacion: reeval });
}));

