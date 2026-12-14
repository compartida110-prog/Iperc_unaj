import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { DATA_DIR, one } from './db.js';
import { err, tieneRol } from './util.js';

export const COOKIE = 'iperc_token';
export const ROLES = ['admin', 'responsable_sst', 'jefe_area', 'usuario', 'comite', 'autoridad'];
export const ROL_ETIQUETA = {
  admin: 'Administrador del sistema',
  responsable_sst: 'Responsable SST / Calidad',
  jefe_area: 'Jefe de oficina o laboratorio',
  usuario: 'Integrante de la comunidad universitaria',
  comite: 'Miembro del Comité de SST',
  autoridad: 'Autoridad (Comisión Organizadora)',
};

function secreto() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const f = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const s = crypto.randomBytes(48).toString('hex');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
let SECRET;
const getSecret = () => (SECRET ??= secreto());

export const firmar = (u) => jwt.sign({ uid: u.id }, getSecret(), { expiresIn: '10h' });

export function leerCookie(req, nombre) {
  const h = req.headers.cookie;
  if (!h) return null;
  for (const p of h.split(';')) {
    const [k, ...v] = p.trim().split('=');
    if (k === nombre) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function setSesion(res, user) {
  res.cookie(COOKIE, firmar(user), {
    httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', maxAge: 10 * 3600 * 1000, path: '/',
  });
}

/** Carga el usuario desde la cookie. No falla si no hay sesión; usa `requerirSesion` para exigirla. */
export async function cargarUsuario(req, _res, next) {
  try {
    const token = leerCookie(req, COOKIE);
    if (token) {
      const { uid } = jwt.verify(token, getSecret());
      const u = await one('SELECT id, nombre, email, roles, activo FROM usuarios WHERE id = $1', [uid]);
      if (u?.activo) req.user = u;
    }
  } catch { /* token inválido o vencido: se trata como sin sesión */ }
  next();
}

export function requerirSesion(req, _res, next) {
  if (!req.user) return next(err(401, 'Debes iniciar sesión'));
  next();
}
export const requerirRol = (...roles) => (req, _res, next) => {
  if (!req.user) return next(err(401, 'Debes iniciar sesión'));
  if (!tieneRol(req.user, ...roles)) return next(err(403, 'No tienes permiso para esta acción'));
  next();
};
