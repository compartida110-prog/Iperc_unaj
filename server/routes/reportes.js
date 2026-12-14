import express from 'express';
import { one, query, tx } from '../db.js';
import { ah, err, id as pid, idOpt, texto, fecha, hoy, notificar, responsablesSst, jefeDeArea, ins } from '../util.js';
import { requerirRol } from '../auth.js';
import { getCtx } from '../permisos.js';
import { auditar } from '../audit.js';
import { upload, guardarArchivos, archivosDe } from '../files.js';

export const reportesRouter = express.Router();
const TIPOS = ['peligro', 'incidente', 'casi_accidente'];
const GRAVEDAD = ['leve', 'moderada', 'grave', 'mortal'];

const SEL = `SELECT r.*, s.nombre AS sede_nombre, a.nombre AS area_nombre, u.nombre AS reportante_nombre, fa.nombre AS forma_accidente,
    (SELECT COUNT(*)::int FROM archivos x WHERE x.entidad='reporte' AND x.entidad_id=r.id) AS n_fotos
  FROM reportes r JOIN sedes s ON s.id=r.sede_id LEFT JOIN areas a ON a.id=r.area_id
  LEFT JOIN usuarios u ON u.id=r.reportado_por LEFT JOIN catalogos fa ON fa.id=r.forma_accidente_id`;

// Reportar peligro o incidente (RF-20). El usuario debe iniciar sesión, pero si elige anonimato no se guarda su identidad.
reportesRouter.post('/', upload.array('fotos', 4), ah(async (req, res) => {
  const b = req.body;
  const tipo = String(b.tipo || '');
  if (!TIPOS.includes(tipo)) throw err(400, 'Elige si es un peligro, un incidente o un casi accidente');
  const sede_id = pid(b.sede_id, 'sede');
  if (!(await one('SELECT 1 FROM sedes WHERE id=$1', [sede_id]))) throw err(400, 'La sede no existe');
  const area_id = idOpt(b.area_id);
  if (area_id && !(await one('SELECT 1 FROM areas WHERE id=$1 AND sede_id=$2', [area_id, sede_id]))) throw err(400, 'El área no pertenece a esa sede');
  const descripcion = texto(b.descripcion, { req: true, nombre: 'descripción', max: 2000 });
  if (descripcion.length < 10) throw err(400, 'Describe lo ocurrido con un poco más de detalle');
  const gravedad = tipo === 'peligro' ? 'leve' : (GRAVEDAD.includes(b.gravedad) ? b.gravedad : 'leve');
  const anonimo = ['1', 'true', 'on', 'si'].includes(String(b.anonimo ?? '').toLowerCase());
  const forma = idOpt(b.forma_accidente_id);
  const afectadas = Math.max(0, Math.min(500, Number(b.personas_afectadas) || 0));

  const r = await tx(async (t) => {
    const anio = hoy().slice(0, 4);
    const n = (await t.query('SELECT COUNT(*)::int AS n FROM reportes WHERE codigo LIKE $1', [`REP-${anio}-%`]))[0].n;
    const sufijo = Math.random().toString(36).slice(2, 6).toUpperCase();
    const codigo = `REP-${anio}-${String(n + 1).padStart(4, '0')}-${sufijo}`;
    const rep = await ins(t, 'reportes', {
      codigo, tipo, sede_id, area_id, lugar: texto(b.lugar, { max: 200 }), descripcion, fecha_evento: fecha(b.fecha_evento) ?? hoy(),
      gravedad, forma_accidente_id: forma, personas_afectadas: afectadas, anonimo, reportado_por: anonimo ? null : req.user.id,
    });
    await guardarArchivos(t, 'reporte', rep.id, req.files, anonimo ? null : req.user);
    // En reportes anónimos la auditoría no guarda quién fue (Ley 29733, RNF-07).
    await auditar(t, anonimo ? null : req.user, 'crear', 'reporte', rep.id, { codigo, tipo, gravedad, anonimo });

    const destinos = new Set((await responsablesSst(t)).map((x) => x.id));
    if (area_id) { const j = await jefeDeArea(area_id, t); if (j) destinos.add(j); }
    if (!anonimo) destinos.delete(req.user.id);
    const grave = ['grave', 'mortal'].includes(gravedad);
    for (const d of destinos) {
      await notificar(t, d, {
        tipo: 'reporte', titulo: grave ? `⚠ Incidente ${gravedad} reportado` : 'Nuevo reporte de seguridad',
        mensaje: `${codigo}: ${descripcion.slice(0, 110)}`, enlace: `#/reportes/${rep.id}`,
      });
    }
    // Un incidente grave obliga a reabrir la matriz vigente del área antes de su vencimiento.
    let matricesMarcadas = 0;
    if (grave && area_id) {
      const ms = await t.query(
        `UPDATE matrices SET requiere_revision=TRUE, motivo_revision=$2
         WHERE area_id=$1 AND estado='vigente' RETURNING id`, [area_id, `Incidente ${gravedad} ${codigo}`]);
      matricesMarcadas = ms.length;
    }
    return { id: rep.id, codigo, matricesMarcadas };
  });
  res.status(201).json({ id: r.id, codigo: r.codigo, anonimo });
}));

reportesRouter.get('/', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const w = [];
  const p = [];
  const add = (cond, v) => { p.push(v); w.push(cond.replace('?', `$${p.length}`)); };
  if (req.query.estado) add('r.estado = ?', String(req.query.estado));
  if (req.query.tipo) add('r.tipo = ?', String(req.query.tipo));
  if (req.query.gravedad) add('r.gravedad = ?', String(req.query.gravedad));
  if (req.query.sede_id) add('r.sede_id = ?', pid(req.query.sede_id));
  if (req.query.area_id) add('r.area_id = ?', pid(req.query.area_id));
  if (req.query.desde) add('r.fecha_evento >= ?::date', fecha(req.query.desde));
  if (req.query.hasta) add('r.fecha_evento <= ?::date', fecha(req.query.hasta));
  if (!ctx.todo) {
    const alcance = [`r.reportado_por = ${ctx.user.id}`];
    if (ctx.areas.size) alcance.push(`r.area_id IN (${[...ctx.areas].join(',')})`);
    w.push(`(${alcance.join(' OR ')})`);
  }
  res.json(await query(`${SEL} ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY r.id DESC LIMIT 500`, p));
}));

// Seguimiento por código: sirve para reportes anónimos (solo muestra el estado).
reportesRouter.get('/seguimiento/:codigo', ah(async (req, res) => {
  const r = await one('SELECT codigo, estado, tipo, fecha_evento, creado_en FROM reportes WHERE codigo=$1', [String(req.params.codigo).toUpperCase()]);
  if (!r) throw err(404, 'No existe un reporte con ese código');
  res.json(r);
}));

async function cargarReporte(req, rid) {
  const r = await one(`${SEL} WHERE r.id=$1`, [rid]);
  const ctx = await getCtx(req);
  if (!r || !(ctx.todo || r.reportado_por === ctx.user.id || (r.area_id && ctx.areas.has(r.area_id)))) throw err(404, 'Reporte no encontrado');
  return r;
}

reportesRouter.get('/:id', ah(async (req, res) => {
  const r = await cargarReporte(req, pid(req.params.id));
  const [fotos, acciones, linea] = await Promise.all([
    archivosDe('reporte', r.id),
    query(`SELECT id, codigo, titulo, estado, plazo FROM acciones WHERE origen='reporte' AND origen_id=$1 ORDER BY id`, [r.id]),
    r.linea_id ? one(`SELECT l.id, l.peligro_texto, l.actividad_texto, m.id AS matriz_id, m.codigo, m.version, m.estado FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id WHERE l.id=$1`, [r.linea_id]) : null,
  ]);
  const ctx = await getCtx(req);
  let borradores = [];
  if (ctx.resp && r.area_id) {
    borradores = await query(`SELECT id, codigo, version, titulo FROM matrices WHERE area_id=$1 AND estado='borrador' ORDER BY id DESC`, [r.area_id]);
  }
  res.json({ ...r, fotos, acciones, linea, borradores, puede_revisar: ctx.resp });
}));

// Revisión del reporte (RF-21).
reportesRouter.post('/:id/revisar', requerirRol('responsable_sst'), ah(async (req, res) => {
  const r = await cargarReporte(req, pid(req.params.id));
  const accion = String(req.body.accion || '');
  const comentario = texto(req.body.comentario, { max: 1000 });
  let estado; let linea_id = r.linea_id;
  await tx(async (t) => {
    if (accion === 'aceptar') estado = 'aceptado';
    else if (accion === 'cerrar') estado = 'cerrado';
    else if (accion === 'descartar') {
      if (!comentario) throw err(400, 'Explica por qué se descarta el reporte');
      estado = 'descartado';
    } else if (accion === 'vincular') {
      linea_id = pid(req.body.linea_id, 'peligro');
      if (!(await t.query('SELECT 1 FROM iperc_lineas WHERE id=$1', [linea_id])).length) throw err(404, 'El peligro elegido no existe');
      estado = 'vinculado';
    } else if (accion === 'crear_peligro') {
      const mid = pid(req.body.matriz_id, 'matriz');
      const m = (await t.query(`SELECT id, estado, codigo FROM matrices WHERE id=$1`, [mid]))[0];
      if (!m || m.estado !== 'borrador') throw err(400, 'Elige una matriz en borrador');
      const orden = (await t.query('SELECT COALESCE(MAX(orden),0)+1 AS n FROM iperc_lineas WHERE matriz_id=$1', [mid]))[0].n;
      const l = await ins(t, 'iperc_lineas', {
        matriz_id: mid, orden, actividad_texto: texto(req.body.actividad_texto, { max: 300 }) ?? 'Por definir (reporte)',
        peligro_texto: texto(req.body.peligro_texto, { max: 400 }) ?? r.descripcion.slice(0, 200), consecuencia: texto(req.body.consecuencia, { max: 400 }),
        copiada: true, origen_reporte_id: r.id, rutinaria: true, tipos_dano: [],
      }, ['tipos_dano']);
      linea_id = l.id;
      estado = 'vinculado';
      await auditar(t, req.user, 'crear_linea', 'iperc_linea', l.id, { desde_reporte: r.codigo }, mid);
    } else throw err(400, 'Acción de revisión inválida');
    await t.query('UPDATE reportes SET estado=$1, linea_id=$2, revisado_por=$3, comentario_revision=COALESCE($4, comentario_revision) WHERE id=$5', [estado, linea_id, req.user.id, comentario, r.id]);
    await auditar(t, req.user, `revisar_${accion}`, 'reporte', r.id, { codigo: r.codigo, estado, comentario });
    if (r.reportado_por) {
      await notificar(t, r.reportado_por, { tipo: 'reporte', titulo: `Tu reporte ${r.codigo} cambió a «${estado}»`, mensaje: comentario, enlace: `#/reportes/${r.id}` });
    }
  });
  res.json({ estado, linea_id });
}));

