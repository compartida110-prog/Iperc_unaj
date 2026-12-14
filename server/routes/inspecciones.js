import express from 'express';
import { one, query, tx } from '../db.js';
import { ah, err, id as pid, idOpt, texto, fecha, hoy, sumarDias, notificar, jefeDeArea, nextCodigo, ins } from '../util.js';
import { requerirRol } from '../auth.js';
import { getCtx } from '../permisos.js';
import { auditar } from '../audit.js';
import { archivosDe } from '../files.js';

export const inspeccionesRouter = express.Router();

// ---------- Plantillas de lista de verificación (RF-22, RF-23) ----------
inspeccionesRouter.get('/plantillas', ah(async (_req, res) => {
  res.json(await query(`SELECT p.id, p.nombre, p.tipo_area, p.activo, (SELECT COUNT(*)::int FROM checklist_items i WHERE i.plantilla_id=p.id) AS n_items
    FROM checklist_plantillas p ORDER BY p.tipo_area, p.nombre`));
}));
inspeccionesRouter.get('/plantillas/:id', ah(async (req, res) => {
  const p = await one('SELECT * FROM checklist_plantillas WHERE id=$1', [pid(req.params.id)]);
  if (!p) throw err(404, 'Plantilla no encontrada');
  p.items = await query('SELECT id, orden, texto, critico FROM checklist_items WHERE plantilla_id=$1 ORDER BY orden, id', [p.id]);
  res.json(p);
}));

function itemsValidos(items) {
  if (!Array.isArray(items) || !items.length) throw err(400, 'Agrega al menos un ítem a la lista de verificación');
  return items.map((it) => ({ texto: texto(it.texto, { req: true, nombre: 'ítem', max: 300 }), critico: !!it.critico }));
}
async function guardarPlantilla(t, pidv, body) {
  const items = itemsValidos(body.items);
  await t.query('DELETE FROM checklist_items WHERE plantilla_id=$1', [pidv]);
  let orden = 1;
  for (const it of items) await t.query('INSERT INTO checklist_items (plantilla_id, orden, texto, critico) VALUES ($1,$2,$3,$4)', [pidv, orden++, it.texto, it.critico]);
}
inspeccionesRouter.post('/plantillas', requerirRol('responsable_sst'), ah(async (req, res) => {
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 150 });
  if (await one('SELECT 1 FROM checklist_plantillas WHERE nombre=$1', [nombre])) throw err(409, 'Ya existe una plantilla con ese nombre');
  const nuevo = await tx(async (t) => {
    const p = (await t.query('INSERT INTO checklist_plantillas (nombre, tipo_area) VALUES ($1,$2) RETURNING id', [nombre, texto(req.body.tipo_area, { max: 40 }) ?? 'general']))[0];
    await guardarPlantilla(t, p.id, req.body);
    await auditar(t, req.user, 'crear', 'plantilla_inspeccion', p.id, { nombre });
    return p;
  });
  res.status(201).json({ id: nuevo.id });
}));
inspeccionesRouter.put('/plantillas/:id', requerirRol('responsable_sst'), ah(async (req, res) => {
  const pidv = pid(req.params.id);
  const p = await one('SELECT * FROM checklist_plantillas WHERE id=$1', [pidv]);
  if (!p) throw err(404, 'Plantilla no encontrada');
  await tx(async (t) => {
    await t.query('UPDATE checklist_plantillas SET nombre=$1, tipo_area=$2, activo=$3 WHERE id=$4',
      [texto(req.body.nombre ?? p.nombre, { req: true, nombre: 'nombre', max: 150 }), texto(req.body.tipo_area ?? p.tipo_area, { max: 40 }) ?? 'general', req.body.activo === undefined ? p.activo : !!req.body.activo, pidv]);
    if (req.body.items) await guardarPlantilla(t, pidv, req.body);
    await auditar(t, req.user, 'editar', 'plantilla_inspeccion', pidv, { nombre: p.nombre });
  });
  res.json({ ok: true });
}));

// ---------- Inspecciones ----------
const SEL = `SELECT i.*, a.nombre AS area_nombre, s.nombre AS sede_nombre, u.nombre AS inspector_nombre, p.nombre AS plantilla_nombre,
    (SELECT COUNT(*)::int FROM inspeccion_respuestas r WHERE r.inspeccion_id=i.id AND r.resultado='no_cumple') AS hallazgos,
    (SELECT COUNT(*)::int FROM inspeccion_respuestas r WHERE r.inspeccion_id=i.id) AS items
  FROM inspecciones i JOIN areas a ON a.id=i.area_id JOIN sedes s ON s.id=a.sede_id JOIN usuarios u ON u.id=i.inspector_id
  LEFT JOIN checklist_plantillas p ON p.id=i.plantilla_id`;

async function cargar(req, iid) {
  const i = await one(`${SEL} WHERE i.id=$1`, [iid]);
  const ctx = await getCtx(req);
  if (!i || !(ctx.todo || i.inspector_id === ctx.user.id || ctx.areas.has(i.area_id))) throw err(404, 'Inspección no encontrada');
  return { i, ctx };
}

inspeccionesRouter.get('/', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const w = [];
  const p = [];
  if (req.query.area_id) { p.push(pid(req.query.area_id)); w.push(`i.area_id=$${p.length}`); }
  if (req.query.estado) { p.push(String(req.query.estado)); w.push(`i.estado=$${p.length}`); }
  if (!ctx.todo) {
    const alcance = [`i.inspector_id = ${ctx.user.id}`];
    if (ctx.areas.size) alcance.push(`i.area_id IN (${[...ctx.areas].join(',')})`);
    w.push(`(${alcance.join(' OR ')})`);
  }
  res.json(await query(`${SEL} ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY i.fecha DESC, i.id DESC LIMIT 500`, p));
}));

inspeccionesRouter.post('/', requerirRol('responsable_sst', 'jefe_area'), ah(async (req, res) => {
  const ctx = await getCtx(req);
  const area_id = pid(req.body.area_id, 'area_id');
  if (!ctx.editaArea(area_id)) throw err(403, 'No puedes inspeccionar esta área');
  if (!(await one('SELECT 1 FROM areas WHERE id=$1 AND activo', [area_id]))) throw err(400, 'El área no existe');
  const plantilla_id = pid(req.body.plantilla_id, 'plantilla');
  const items = await query('SELECT id, texto, critico FROM checklist_items WHERE plantilla_id=$1 ORDER BY orden, id', [plantilla_id]);
  if (!items.length) throw err(400, 'La plantilla no existe o no tiene ítems');
  const r = await tx(async (t) => {
    const codigo = await nextCodigo(t, 'INS', 'inspecciones');
    const ins1 = await ins(t, 'inspecciones', { codigo, area_id, plantilla_id, inspector_id: req.user.id, fecha: fecha(req.body.fecha) ?? hoy() });
    for (const it of items) await t.query('INSERT INTO inspeccion_respuestas (inspeccion_id, item_id, texto, critico) VALUES ($1,$2,$3,$4)', [ins1.id, it.id, it.texto, it.critico]);
    await auditar(t, req.user, 'crear', 'inspeccion', ins1.id, { codigo, area_id });
    return ins1;
  });
  res.status(201).json({ id: r.id, codigo: r.codigo });
}));

inspeccionesRouter.get('/:id', ah(async (req, res) => {
  const { i, ctx } = await cargar(req, pid(req.params.id));
  const [respuestas, fotos] = await Promise.all([
    query(`SELECT r.*, u.nombre AS responsable_nombre, a.codigo AS accion_codigo, a.estado AS accion_estado
           FROM inspeccion_respuestas r LEFT JOIN usuarios u ON u.id=r.responsable_id LEFT JOIN acciones a ON a.id=r.accion_id
           WHERE r.inspeccion_id=$1 ORDER BY r.id`, [i.id]),
    archivosDe('inspeccion', i.id),
  ]);
  res.json({ ...i, respuestas, fotos, puede_editar: i.estado === 'borrador' && (i.inspector_id === ctx.user.id || ctx.resp) });
}));

inspeccionesRouter.put('/:id', ah(async (req, res) => {
  const { i, ctx } = await cargar(req, pid(req.params.id));
  if (i.estado !== 'borrador') throw err(409, 'La inspección ya fue completada');
  if (!(i.inspector_id === ctx.user.id || ctx.resp)) throw err(403, 'Solo quien inspecciona puede editarla');
  await tx(async (t) => {
    if (req.body.observaciones !== undefined) await t.query('UPDATE inspecciones SET observaciones=$1 WHERE id=$2', [texto(req.body.observaciones, { max: 2000 }), i.id]);
    for (const r of req.body.respuestas || []) {
      const resultado = ['pendiente', 'cumple', 'no_cumple', 'na'].includes(r.resultado) ? r.resultado : 'pendiente';
      const resp = idOpt(r.responsable_id);
      const act = await t.query(
        `UPDATE inspeccion_respuestas SET resultado=$1, observacion=$2, responsable_id=$3, plazo=$4 WHERE id=$5 AND inspeccion_id=$6 RETURNING id`,
        [resultado, texto(r.observacion, { max: 1000 }), resp, fecha(r.plazo), pid(r.id), i.id]);
      if (!act.length) throw err(400, 'Una respuesta no pertenece a esta inspección');
    }
  });
  res.json({ ok: true });
}));

// Completar: cada hallazgo genera una acción (RF-22).
inspeccionesRouter.post('/:id/completar', ah(async (req, res) => {
  const { i, ctx } = await cargar(req, pid(req.params.id));
  if (i.estado !== 'borrador') throw err(409, 'La inspección ya fue completada');
  if (!(i.inspector_id === ctx.user.id || ctx.resp)) throw err(403, 'Solo quien inspecciona puede completarla');
  const resp = await query('SELECT * FROM inspeccion_respuestas WHERE inspeccion_id=$1 ORDER BY id', [i.id]);
  const pendientes = resp.filter((r) => r.resultado === 'pendiente').length;
  if (pendientes) throw err(422, `Faltan ${pendientes} ítem(s) por responder`, { problemas: [`Faltan ${pendientes} ítem(s) por responder`] });
  const faltaObs = resp.filter((r) => r.resultado === 'no_cumple' && !r.observacion);
  if (faltaObs.length) throw err(422, 'Describe cada hallazgo (ítems que no cumplen)', { problemas: faltaObs.map((r) => `Describe el hallazgo: «${r.texto}»`) });
  const creadas = await tx(async (t) => {
    const jefe = await jefeDeArea(i.area_id, t);
    let n = 0;
    for (const r of resp.filter((x) => x.resultado === 'no_cumple')) {
      const responsable = r.responsable_id ?? jefe ?? i.inspector_id;
      const codigo = await nextCodigo(t, 'ACC', 'acciones');
      const a = await ins(t, 'acciones', {
        codigo, origen: 'inspeccion', origen_id: i.id, area_id: i.area_id, titulo: `Hallazgo: ${r.texto}`.slice(0, 200),
        descripcion: `${r.observacion}\nInspección ${i.codigo}.`, responsable_id: responsable,
        plazo: r.plazo ?? sumarDias(hoy(), r.critico ? 7 : 15), creado_por: req.user.id,
      });
      await t.query('UPDATE inspeccion_respuestas SET accion_id=$1 WHERE id=$2', [a.id, r.id]);
      await notificar(t, responsable, { tipo: 'accion', titulo: `Hallazgo de inspección ${i.codigo}`, mensaje: r.texto, enlace: '#/acciones' });
      n++;
    }
    await t.query(`UPDATE inspecciones SET estado='completada' WHERE id=$1`, [i.id]);
    await auditar(t, req.user, 'completar', 'inspeccion', i.id, { codigo: i.codigo, hallazgos: n });
    return n;
  });
  res.json({ ok: true, acciones_creadas: creadas });
}));
