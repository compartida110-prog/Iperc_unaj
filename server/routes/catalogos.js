import express from 'express';
import { one, query } from '../db.js';
import { ah, err, id as pid, idOpt, texto, tieneRol, responsablesSst, notificar } from '../util.js';
import { requerirRol } from '../auth.js';
import { auditar } from '../audit.js';

export const catalogosRouter = express.Router();
export const TIPOS_CATALOGO = ['categoria_peligro', 'peligro', 'consecuencia', 'tipo_dano', 'forma_accidente'];

catalogosRouter.get('/', ah(async (req, res) => {
  const ve = tieneRol(req.user, 'responsable_sst', 'admin', 'comite');
  const filtros = [];
  const p = [];
  if (req.query.tipo) { p.push(String(req.query.tipo)); filtros.push(`c.tipo = $${p.length}`); }
  if (!ve) filtros.push(`c.estado = 'aprobado' AND c.activo`);
  const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  res.json(await query(`SELECT c.id, c.tipo, c.nombre, c.descripcion, c.parent_id, c.estado, c.activo, u.nombre AS propuesto_por_nombre,
      p.nombre AS parent_nombre
    FROM catalogos c LEFT JOIN usuarios u ON u.id=c.propuesto_por LEFT JOIN catalogos p ON p.id=c.parent_id
    ${where} ORDER BY c.tipo, c.nombre`, p));
}));

// El Responsable SST crea entradas aprobadas; el jefe de área puede proponer nuevas (RF-06).
catalogosRouter.post('/', requerirRol('responsable_sst', 'jefe_area'), ah(async (req, res) => {
  const tipo = String(req.body.tipo || '');
  if (!TIPOS_CATALOGO.includes(tipo)) throw err(400, 'Tipo de catálogo inválido');
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 200 });
  const parent_id = idOpt(req.body.parent_id);
  if (tipo === 'peligro' && parent_id) {
    const cat = await one(`SELECT tipo FROM catalogos WHERE id=$1`, [parent_id]);
    if (cat?.tipo !== 'categoria_peligro') throw err(400, 'El peligro debe pertenecer a una categoría de peligro');
  }
  const esResp = tieneRol(req.user, 'responsable_sst');
  const estado = esResp ? 'aprobado' : 'propuesto';
  const dup = await one('SELECT id FROM catalogos WHERE tipo=$1 AND lower(nombre)=lower($2)', [tipo, nombre]);
  if (dup) throw err(409, 'Ya existe una entrada con ese nombre en el catálogo');
  const r = await one(
    'INSERT INTO catalogos (tipo,nombre,descripcion,parent_id,estado,propuesto_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [tipo, nombre, texto(req.body.descripcion, { max: 400 }), parent_id, estado, esResp ? null : req.user.id]);
  await auditar(null, req.user, esResp ? 'crear' : 'proponer', 'catalogo', r.id, { tipo, nombre });
  if (!esResp) {
    for (const rs of await responsablesSst()) {
      await notificar({ query }, rs.id, { tipo: 'catalogo', titulo: 'Nuevo elemento propuesto para un catálogo', mensaje: `${req.user.nombre} propone «${nombre}» (${tipo.replace('_', ' ')})`, enlace: '#/catalogos' });
    }
  }
  res.status(201).json({ id: r.id, estado });
}));

catalogosRouter.put('/:id', requerirRol('responsable_sst'), ah(async (req, res) => {
  const cid = pid(req.params.id);
  const antes = await one('SELECT * FROM catalogos WHERE id=$1', [cid]);
  if (!antes) throw err(404, 'Elemento no encontrado');
  const nombre = texto(req.body.nombre ?? antes.nombre, { req: true, nombre: 'nombre', max: 200 });
  const dup = await one('SELECT id FROM catalogos WHERE tipo=$1 AND lower(nombre)=lower($2) AND id<>$3', [antes.tipo, nombre, cid]);
  if (dup) throw err(409, 'Ya existe una entrada con ese nombre');
  await query('UPDATE catalogos SET nombre=$1, descripcion=$2, parent_id=$3, activo=$4 WHERE id=$5', [
    nombre, req.body.descripcion === undefined ? antes.descripcion : texto(req.body.descripcion, { max: 400 }),
    req.body.parent_id === undefined ? antes.parent_id : idOpt(req.body.parent_id),
    req.body.activo === undefined ? antes.activo : !!req.body.activo, cid]);
  await auditar(null, req.user, 'editar', 'catalogo', cid, { antes: antes.nombre, despues: nombre, activo: req.body.activo });
  res.json({ ok: true });
}));

for (const [accion, estado] of [['aprobar', 'aprobado'], ['rechazar', 'rechazado']]) {
  catalogosRouter.post(`/:id/${accion}`, requerirRol('responsable_sst'), ah(async (req, res) => {
    const cid = pid(req.params.id);
    const c = await one('SELECT * FROM catalogos WHERE id=$1', [cid]);
    if (!c) throw err(404, 'Elemento no encontrado');
    await query('UPDATE catalogos SET estado=$1 WHERE id=$2', [estado, cid]);
    await notificar({ query }, c.propuesto_por, { tipo: 'catalogo', titulo: `Tu propuesta «${c.nombre}» fue ${estado === 'aprobado' ? 'aprobada' : 'rechazada'}` });
    await auditar(null, req.user, accion, 'catalogo', cid, { nombre: c.nombre });
    res.json({ ok: true });
  }));
}
