import express from 'express';
import bcrypt from 'bcryptjs';
import { one, query } from '../db.js';
import { ah, err, id as pid, texto, getConfig, CONFIG_DEFAULTS, tieneRol } from '../util.js';
import { requerirRol, ROLES } from '../auth.js';
import { auditar, diff } from '../audit.js';
import { ejecutarRecordatorios } from '../jobs.js';
import { crearRespaldo, listarRespaldos } from '../backup.js';

export const adminRouter = express.Router();

// ---------- Usuarios (RF-27) ----------
adminRouter.get('/usuarios', requerirRol('admin', 'responsable_sst'), ah(async (_req, res) => {
  res.json(await query(`SELECT u.id, u.nombre, u.email, u.cargo, u.roles, u.activo, u.creado_en,
      COALESCE((SELECT json_agg(a.nombre ORDER BY a.nombre) FROM areas a WHERE a.jefe_id = u.id AND a.activo), '[]'::json) AS areas_a_cargo
    FROM usuarios u ORDER BY u.nombre`));
}));

function validarRoles(roles) {
  if (!Array.isArray(roles) || roles.length === 0) throw err(400, 'Asigna al menos un rol');
  for (const r of roles) if (!ROLES.includes(r)) throw err(400, `Rol inválido: ${r}`);
  return [...new Set(roles)];
}

adminRouter.post('/usuarios', requerirRol('admin'), ah(async (req, res) => {
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 150 });
  const email = texto(req.body.email, { req: true, nombre: 'correo', max: 200 }).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err(400, 'Correo inválido');
  const password = String(req.body.password ?? '');
  if (password.length < 8) throw err(400, 'La contraseña inicial debe tener al menos 8 caracteres');
  const roles = validarRoles(req.body.roles);
  const cargo = texto(req.body.cargo, { max: 150 });
  if (await one('SELECT 1 FROM usuarios WHERE email=$1', [email])) throw err(409, 'Ya existe un usuario con ese correo');
  const r = await one(
    'INSERT INTO usuarios (nombre,email,cargo,password_hash,roles) VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING id',
    [nombre, email, cargo, await bcrypt.hash(password, 10), JSON.stringify(roles)]);
  await auditar(null, req.user, 'crear', 'usuario', r.id, { nombre, email, cargo, roles });
  res.status(201).json({ id: r.id });
}));

adminRouter.put('/usuarios/:id', requerirRol('admin'), ah(async (req, res) => {
  const uid = pid(req.params.id);
  const antes = await one('SELECT nombre, email, cargo, roles, activo FROM usuarios WHERE id=$1', [uid]);
  if (!antes) throw err(404, 'Usuario no encontrado');
  const nuevo = {
    nombre: texto(req.body.nombre ?? antes.nombre, { req: true, nombre: 'nombre', max: 150 }),
    email: texto(req.body.email ?? antes.email, { req: true, nombre: 'correo', max: 200 }).toLowerCase(),
    cargo: req.body.cargo === undefined ? antes.cargo : texto(req.body.cargo, { max: 150 }),
    roles: req.body.roles ? validarRoles(req.body.roles) : antes.roles,
    activo: req.body.activo === undefined ? antes.activo : !!req.body.activo,
  };
  if (uid === req.user.id && (!nuevo.activo || !nuevo.roles.includes('admin'))) {
    throw err(400, 'No puedes quitarte a ti mismo el rol de administrador ni desactivarte');
  }
  await query('UPDATE usuarios SET nombre=$1, email=$2, cargo=$3, roles=$4::jsonb, activo=$5 WHERE id=$6',
    [nuevo.nombre, nuevo.email, nuevo.cargo, JSON.stringify(nuevo.roles), nuevo.activo, uid]);
  await auditar(null, req.user, 'editar', 'usuario', uid, diff(antes, nuevo));
  res.json({ ok: true });
}));

adminRouter.post('/usuarios/:id/password', requerirRol('admin'), ah(async (req, res) => {
  const uid = pid(req.params.id);
  const password = String(req.body.password ?? '');
  if (password.length < 8) throw err(400, 'La contraseña debe tener al menos 8 caracteres');
  const r = await query('UPDATE usuarios SET password_hash=$1 WHERE id=$2 RETURNING id', [await bcrypt.hash(password, 10), uid]);
  if (!r.length) throw err(404, 'Usuario no encontrado');
  await auditar(null, req.user, 'restablecer_password', 'usuario', uid);
  res.json({ ok: true });
}));

// ---------- Configuración ----------
adminRouter.get('/configuracion', requerirRol('admin', 'responsable_sst'), ah(async (_req, res) => {
  res.json(await getConfig());
}));
adminRouter.put('/configuracion', requerirRol('admin', 'responsable_sst'), ah(async (req, res) => {
  const antes = await getConfig();
  const nuevo = {};
  for (const k of Object.keys(CONFIG_DEFAULTS)) {
    if (req.body[k] === undefined) continue;
    const def = CONFIG_DEFAULTS[k];
    let v = req.body[k];
    if (typeof def === 'number') {
      v = Number(v);
      if (!Number.isInteger(v) || v < 1 || v > 120) throw err(400, `Valor inválido para ${k}`);
      if (k === 'vigencia_meses' && v > 12) throw err(400, 'La vigencia máxima de una matriz es de 12 meses');
    } else if (typeof def === 'boolean') v = !!v;
    else v = texto(v, { req: true, nombre: k, max: 200 });
    nuevo[k] = v;
  }
  for (const [k, v] of Object.entries(nuevo)) {
    await query(`INSERT INTO configuracion (clave, valor) VALUES ($1,$2::jsonb) ON CONFLICT (clave) DO UPDATE SET valor=EXCLUDED.valor`, [k, JSON.stringify(v)]);
  }
  await auditar(null, req.user, 'editar', 'configuracion', null, diff(antes, nuevo));
  res.json(await getConfig());
}));

// ---------- Auditoría (RF-29) ----------
export function filtrosAuditoria(q) {
  const w = [];
  const p = [];
  const add = (cond, v) => { p.push(v); w.push(cond.replace('?', `$${p.length}`)); };
  if (q.entidad) add('a.entidad = ?', String(q.entidad));
  if (q.accion) add('a.accion = ?', String(q.accion));
  if (q.usuario_id) add('a.usuario_id = ?', pid(q.usuario_id));
  if (q.matriz_id) add('a.matriz_id = ?', pid(q.matriz_id));
  if (q.desde) add('a.fecha >= ?::date', String(q.desde).slice(0, 10));
  if (q.hasta) add("a.fecha < (?::date + 1)", String(q.hasta).slice(0, 10));
  return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', p };
}
adminRouter.get('/auditoria', requerirRol('admin', 'responsable_sst', 'comite'), ah(async (req, res) => {
  const { where, p } = filtrosAuditoria(req.query);
  const limite = Math.min(Number(req.query.limite) || 200, 1000);
  const filas = await query(`SELECT a.* FROM auditoria a ${where} ORDER BY a.id DESC LIMIT ${limite}`, p);
  res.json(filas);
}));

// ---------- Mantenimiento ----------
adminRouter.post('/recordatorios', requerirRol('admin', 'responsable_sst'), ah(async (req, res) => {
  res.json(await ejecutarRecordatorios());
}));
adminRouter.get('/respaldos', requerirRol('admin'), ah(async (_req, res) => res.json(listarRespaldos())));
adminRouter.post('/respaldos', requerirRol('admin'), ah(async (req, res) => {
  const r = await crearRespaldo();
  await auditar(null, req.user, 'respaldo', 'sistema', null, { carpeta: r.carpeta, filas: r.filas });
  res.status(201).json(r);
}));

