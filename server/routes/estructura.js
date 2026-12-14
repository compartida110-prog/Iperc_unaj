import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { one, query, tx } from '../db.js';
import { ah, err, id as pid, idOpt, texto, tieneRol } from '../util.js';
import { requerirRol } from '../auth.js';
import { getCtx } from '../permisos.js';
import { auditar } from '../audit.js';
import { aBool, leerTabla, norm } from '../tabla.js';

export const estructuraRouter = express.Router();
const TIPOS_AREA = ['facultad', 'departamento', 'escuela', 'laboratorio', 'taller', 'oficina', 'aula', 'planta', 'servicio', 'otro'];
const gestor = requerirRol('responsable_sst', 'admin');
const memoria = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// ---------- Sedes ----------
estructuraRouter.post('/sedes', gestor, ah(async (req, res) => {
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 120 });
  const r = await one('INSERT INTO sedes (nombre, ciudad) VALUES ($1,$2) RETURNING id', [nombre, texto(req.body.ciudad, { max: 120 })]);
  await auditar(null, req.user, 'crear', 'sede', r.id, { nombre });
  res.status(201).json({ id: r.id });
}));
estructuraRouter.put('/sedes/:id', gestor, ah(async (req, res) => {
  const sid = pid(req.params.id);
  const r = await query('UPDATE sedes SET nombre=COALESCE($1,nombre), ciudad=COALESCE($2,ciudad), activo=COALESCE($3,activo) WHERE id=$4 RETURNING id',
    [texto(req.body.nombre, { max: 120 }), texto(req.body.ciudad, { max: 120 }), req.body.activo ?? null, sid]);
  if (!r.length) throw err(404, 'Sede no encontrada');
  await auditar(null, req.user, 'editar', 'sede', sid, req.body);
  res.json({ ok: true });
}));

// ---------- Áreas (RF-01, RF-02) ----------
async function validarArea(body, actualId = null) {
  const sede_id = pid(body.sede_id, 'sede_id');
  if (!(await one('SELECT 1 FROM sedes WHERE id=$1', [sede_id]))) throw err(400, 'La sede no existe');
  const parent_id = idOpt(body.parent_id);
  if (parent_id) {
    if (parent_id === actualId) throw err(400, 'Un área no puede depender de sí misma');
    if (!(await one('SELECT 1 FROM areas WHERE id=$1', [parent_id]))) throw err(400, 'El área superior no existe');
    if (actualId) {
      const ciclo = await one(
        `WITH RECURSIVE t AS (SELECT id FROM areas WHERE parent_id=$1 UNION SELECT a.id FROM areas a JOIN t ON a.parent_id=t.id)
         SELECT 1 FROM t WHERE id=$2`, [actualId, parent_id]);
      if (ciclo) throw err(400, 'El área superior elegida depende de esta área');
    }
  }
  const tipo = body.tipo || 'otro';
  if (!TIPOS_AREA.includes(tipo)) throw err(400, 'Tipo de área inválido');
  const jefe_id = idOpt(body.jefe_id);
  if (jefe_id) {
    const j = await one('SELECT roles, activo FROM usuarios WHERE id=$1', [jefe_id]);
    if (!j?.activo) throw err(400, 'El jefe elegido no existe o está inactivo');
    if (!j.roles.includes('jefe_area')) throw err(400, 'El usuario elegido no tiene el rol de Jefe de laboratorio o área; asígnaselo primero en Usuarios');
  }
  return { sede_id, parent_id, tipo, jefe_id, nombre: texto(body.nombre, { req: true, nombre: 'nombre', max: 160 }), codigo: texto(body.codigo, { max: 30 }) };
}

estructuraRouter.get('/areas', ah(async (_req, res) => {
  res.json(await query(`SELECT a.id, a.sede_id, a.parent_id, a.nombre, a.tipo, a.codigo, a.jefe_id, a.activo, u.nombre AS jefe_nombre,
      (SELECT COUNT(*)::int FROM procesos p WHERE p.area_id=a.id AND p.activo) AS procesos,
      (SELECT COUNT(*)::int FROM matrices m WHERE m.area_id=a.id AND m.estado='vigente') AS matrices_vigentes
    FROM areas a LEFT JOIN usuarios u ON u.id=a.jefe_id ORDER BY a.sede_id, a.nombre`));
}));
estructuraRouter.post('/areas', gestor, ah(async (req, res) => {
  const a = await validarArea(req.body);
  const r = await one('INSERT INTO areas (sede_id,parent_id,nombre,tipo,codigo,jefe_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [a.sede_id, a.parent_id, a.nombre, a.tipo, a.codigo, a.jefe_id]).catch((e) => {
    if (String(e.message).includes('areas_sede_id_nombre_key')) throw err(409, 'Ya existe un área con ese nombre en la sede');
    throw e;
  });
  await auditar(null, req.user, 'crear', 'area', r.id, a);
  res.status(201).json({ id: r.id });
}));
estructuraRouter.put('/areas/:id', gestor, ah(async (req, res) => {
  const aid = pid(req.params.id);
  const antes = await one('SELECT * FROM areas WHERE id=$1', [aid]);
  if (!antes) throw err(404, 'Área no encontrada');
  const a = await validarArea({ ...antes, ...req.body }, aid);
  const activo = req.body.activo === undefined ? antes.activo : !!req.body.activo;
  await query('UPDATE areas SET sede_id=$1,parent_id=$2,nombre=$3,tipo=$4,codigo=$5,jefe_id=$6,activo=$7 WHERE id=$8',
    [a.sede_id, a.parent_id, a.nombre, a.tipo, a.codigo, a.jefe_id, activo, aid]);
  await auditar(null, req.user, 'editar', 'area', aid, { jefe_antes: antes.jefe_id, ...a, activo });
  res.json({ ok: true });
}));

// ---------- Procesos y actividades ----------
async function puedeEditarArea(req, areaId) {
  const ctx = await getCtx(req);
  if (!ctx.editaArea(areaId)) throw err(403, 'Solo el Responsable SST o el jefe del área pueden modificar sus procesos');
}

estructuraRouter.get('/areas/:id/procesos', ah(async (req, res) => {
  const aid = pid(req.params.id);
  res.json(await query(`SELECT p.id, p.nombre, p.descripcion,
      COALESCE((SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre, 'rutinaria', x.rutinaria) ORDER BY x.id)
                FROM actividades x WHERE x.proceso_id=p.id AND x.activo), '[]'::json) AS actividades
    FROM procesos p WHERE p.area_id=$1 AND p.activo ORDER BY p.nombre`, [aid]));
}));
estructuraRouter.post('/areas/:id/procesos', ah(async (req, res) => {
  const aid = pid(req.params.id);
  await puedeEditarArea(req, aid);
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 160 });
  const r = await one(`INSERT INTO procesos (area_id,nombre,descripcion) VALUES ($1,$2,$3)
                       ON CONFLICT (area_id,nombre) DO UPDATE SET activo=TRUE RETURNING id`, [aid, nombre, texto(req.body.descripcion)]);
  await auditar(null, req.user, 'crear', 'proceso', r.id, { area_id: aid, nombre });
  res.status(201).json({ id: r.id });
}));
estructuraRouter.put('/procesos/:id', ah(async (req, res) => {
  const p = await one('SELECT * FROM procesos WHERE id=$1', [pid(req.params.id)]);
  if (!p) throw err(404, 'Proceso no encontrado');
  await puedeEditarArea(req, p.area_id);
  await query('UPDATE procesos SET nombre=$1, descripcion=$2 WHERE id=$3',
    [texto(req.body.nombre ?? p.nombre, { req: true, nombre: 'nombre', max: 160 }), texto(req.body.descripcion ?? p.descripcion), p.id]);
  await auditar(null, req.user, 'editar', 'proceso', p.id, req.body);
  res.json({ ok: true });
}));
estructuraRouter.delete('/procesos/:id', ah(async (req, res) => {
  const p = await one('SELECT * FROM procesos WHERE id=$1', [pid(req.params.id)]);
  if (!p) throw err(404, 'Proceso no encontrado');
  await puedeEditarArea(req, p.area_id);
  await query('UPDATE procesos SET activo=FALSE WHERE id=$1', [p.id]);
  await auditar(null, req.user, 'desactivar', 'proceso', p.id, { nombre: p.nombre });
  res.json({ ok: true });
}));
estructuraRouter.post('/procesos/:id/actividades', ah(async (req, res) => {
  const p = await one('SELECT * FROM procesos WHERE id=$1', [pid(req.params.id)]);
  if (!p) throw err(404, 'Proceso no encontrado');
  await puedeEditarArea(req, p.area_id);
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 200 });
  const r = await one(`INSERT INTO actividades (proceso_id,nombre,rutinaria) VALUES ($1,$2,$3)
                       ON CONFLICT (proceso_id,nombre) DO UPDATE SET activo=TRUE, rutinaria=EXCLUDED.rutinaria RETURNING id`,
    [p.id, nombre, req.body.rutinaria === undefined ? true : !!req.body.rutinaria]);
  await auditar(null, req.user, 'crear', 'actividad', r.id, { proceso_id: p.id, nombre });
  res.status(201).json({ id: r.id });
}));
estructuraRouter.put('/actividades/:id', ah(async (req, res) => {
  const a = await one('SELECT a.*, p.area_id FROM actividades a JOIN procesos p ON p.id=a.proceso_id WHERE a.id=$1', [pid(req.params.id)]);
  if (!a) throw err(404, 'Actividad no encontrada');
  await puedeEditarArea(req, a.area_id);
  await query('UPDATE actividades SET nombre=$1, rutinaria=$2 WHERE id=$3',
    [texto(req.body.nombre ?? a.nombre, { req: true, nombre: 'nombre', max: 200 }), req.body.rutinaria === undefined ? a.rutinaria : !!req.body.rutinaria, a.id]);
  res.json({ ok: true });
}));
estructuraRouter.delete('/actividades/:id', ah(async (req, res) => {
  const a = await one('SELECT a.*, p.area_id FROM actividades a JOIN procesos p ON p.id=a.proceso_id WHERE a.id=$1', [pid(req.params.id)]);
  if (!a) throw err(404, 'Actividad no encontrada');
  await puedeEditarArea(req, a.area_id);
  await query('UPDATE actividades SET activo=FALSE WHERE id=$1', [a.id]);
  res.json({ ok: true });
}));

// ---------- Importación desde Excel/CSV (RF-03) ----------
estructuraRouter.get('/plantilla.xlsx', gestor, ah(async (_req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Inventario');
  ws.addRow(['sede', 'area', 'tipo', 'proceso', 'actividad', 'rutinaria']);
  ws.addRow(['La Capilla', 'Laboratorio de Textil', 'laboratorio', 'Hilado', 'Operar máquina de hilar', 'si']);
  ws.addRow(['La Capilla', 'Laboratorio de Textil', 'laboratorio', 'Tintorería', 'Preparar baño de tintura', 'si']);
  ws.addRow(['Ayabacas', 'Planta de tratamiento de agua', 'planta', 'Dosificación', 'Preparar solución de cloro', 'no']);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 30; });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="plantilla_inventario_v1.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

estructuraRouter.post('/importar', gestor, memoria.single('archivo'), ah(async (req, res) => {
  if (!req.file) throw err(400, 'Adjunta un archivo .xlsx o .csv');
  const { filas, columnas } = await leerTabla(req.file.buffer, req.file.originalname);
  for (const c of ['sede', 'area']) if (!columnas.includes(c)) throw err(400, `Falta la columna obligatoria "${c}"`);
  const resumen = { sedes: 0, areas: 0, procesos: 0, actividades: 0, errores: [] };
  await tx(async (t) => {
    for (const f of filas) {
      try {
        const sedeN = (f.sede || '').trim(); const areaN = (f.area || '').trim();
        if (!sedeN || !areaN) throw new Error('sede y area son obligatorias');
        let sede = (await t.query('SELECT id FROM sedes WHERE lower(nombre)=lower($1)', [sedeN]))[0];
        if (!sede) { sede = (await t.query('INSERT INTO sedes (nombre) VALUES ($1) RETURNING id', [sedeN]))[0]; resumen.sedes++; }
        let area = (await t.query('SELECT id FROM areas WHERE sede_id=$1 AND lower(nombre)=lower($2)', [sede.id, areaN]))[0];
        if (!area) {
          const tipoN = norm(f.tipo);
          const tipo = TIPOS_AREA.includes(tipoN) ? tipoN : 'otro';
          area = (await t.query('INSERT INTO areas (sede_id,nombre,tipo) VALUES ($1,$2,$3) RETURNING id', [sede.id, areaN, tipo]))[0];
          resumen.areas++;
        }
        if (f.proceso) {
          let proc = (await t.query('SELECT id FROM procesos WHERE area_id=$1 AND lower(nombre)=lower($2)', [area.id, f.proceso]))[0];
          if (!proc) { proc = (await t.query('INSERT INTO procesos (area_id,nombre) VALUES ($1,$2) RETURNING id', [area.id, f.proceso]))[0]; resumen.procesos++; }
          if (f.actividad) {
            const ya = (await t.query('SELECT id FROM actividades WHERE proceso_id=$1 AND lower(nombre)=lower($2)', [proc.id, f.actividad]))[0];
            if (!ya) { await t.query('INSERT INTO actividades (proceso_id,nombre,rutinaria) VALUES ($1,$2,$3)', [proc.id, f.actividad, aBool(f.rutinaria)]); resumen.actividades++; }
          }
        }
      } catch (e) {
        resumen.errores.push({ fila: f._fila, error: e.message });
      }
    }
    await auditar(t, req.user, 'importar', 'estructura', null, { ...resumen, errores: resumen.errores.length });
  });
  res.json(resumen);
}));

