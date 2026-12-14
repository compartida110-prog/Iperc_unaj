import fs from 'node:fs';
import express from 'express';
import bcrypt from 'bcryptjs';
import { one, query } from '../db.js';
import { ah, err, texto, getConfig, tieneRol } from '../util.js';
import { COOKIE, ROL_ETIQUETA, requerirSesion, setSesion } from '../auth.js';
import { auditar } from '../audit.js';
import { JERARQUIA } from '../risk.js';

export const authRouter = express.Router();
const DUMMY = bcrypt.hashSync('no-existe', 10);

authRouter.post('/login', ah(async (req, res) => {
  const email = texto(req.body.email, { req: true, nombre: 'correo', max: 200 }).toLowerCase();
  const password = String(req.body.password ?? '');
  const u = await one('SELECT * FROM usuarios WHERE email = $1', [email]);
  const ok = await bcrypt.compare(password, u?.password_hash || DUMMY);
  if (!u || !ok || !u.activo) {
    await auditar(null, null, 'login_fallido', 'usuario', u?.id ?? null, { email });
    throw err(401, 'Correo o contraseña incorrectos');
  }
  setSesion(res, u);
  await auditar(null, u, 'login', 'usuario', u.id);
  res.json({ ok: true });
}));

authRouter.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.post('/password', requerirSesion, ah(async (req, res) => {
  const actual = String(req.body.actual ?? '');
  const nueva = String(req.body.nueva ?? '');
  if (nueva.length < 8) throw err(400, 'La nueva contraseña debe tener al menos 8 caracteres');
  const u = await one('SELECT * FROM usuarios WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(actual, u.password_hash))) throw err(400, 'La contraseña actual no es correcta');
  await query('UPDATE usuarios SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(nueva, 10), u.id]);
  await auditar(null, req.user, 'cambiar_password', 'usuario', u.id);
  res.json({ ok: true });
}));

// Datos que la SPA necesita al abrir: una sola petición (RNF-05).
const VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
authRouter.get('/bootstrap', ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const cfg = await getConfig();
  const [metodologia, catalogos, sedes, areas, noLeidas] = await Promise.all([
    one('SELECT id, nombre, tipo, config FROM metodologias WHERE activa LIMIT 1'),
    query(`SELECT id, tipo, nombre, descripcion, parent_id, estado FROM catalogos WHERE activo AND estado <> 'rechazado' ORDER BY tipo, nombre`),
    query('SELECT id, nombre, ciudad FROM sedes WHERE activo ORDER BY id'),
    query('SELECT id, sede_id, parent_id, nombre, tipo, codigo, jefe_id FROM areas WHERE activo ORDER BY sede_id, nombre'),
    one('SELECT COUNT(*)::int AS n FROM notificaciones WHERE usuario_id=$1 AND NOT leida', [req.user.id]),
  ]);
  const puedeAsignar = tieneRol(req.user, 'responsable_sst', 'jefe_area', 'admin');
  const usuarios = puedeAsignar
    ? await query(`SELECT id, nombre, cargo, roles FROM usuarios WHERE activo ORDER BY nombre`)
    : [];
  res.json({
    user: { id: req.user.id, nombre: req.user.nombre, email: req.user.email, roles: req.user.roles },
    rolesEtiqueta: ROL_ETIQUETA,
    config: { version: VERSION, institucion: cfg.institucion, sigla: cfg.sigla, ver_matrices_usuarios: cfg.ver_matrices_usuarios, vigencia_meses: cfg.vigencia_meses, responsable_sst_nombre: cfg.responsable_sst_nombre || '' },
    jerarquia: JERARQUIA,
    metodologia,
    catalogos: catalogos.filter((c) => c.estado === 'aprobado' || tieneRol(req.user, 'responsable_sst', 'jefe_area')),
    sedes,
    areas,
    usuarios,
    noLeidas: noLeidas.n,
  });
}));
