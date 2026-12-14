import express from 'express';
import { one, query } from '../db.js';
import { ah, id as pid } from '../util.js';

export const notificacionesRouter = express.Router();

notificacionesRouter.get('/', ah(async (req, res) => {
  const items = await query(
    `SELECT id, tipo, titulo, mensaje, enlace, leida, creada_en FROM notificaciones WHERE usuario_id=$1 ORDER BY id DESC LIMIT 60`, [req.user.id]);
  const n = await one('SELECT COUNT(*)::int AS n FROM notificaciones WHERE usuario_id=$1 AND NOT leida', [req.user.id]);
  res.json({ items, no_leidas: n.n });
}));
notificacionesRouter.post('/leer-todas', ah(async (req, res) => {
  await query('UPDATE notificaciones SET leida=TRUE WHERE usuario_id=$1', [req.user.id]);
  res.json({ ok: true });
}));
notificacionesRouter.post('/:id/leer', ah(async (req, res) => {
  await query('UPDATE notificaciones SET leida=TRUE WHERE id=$1 AND usuario_id=$2', [pid(req.params.id), req.user.id]);
  res.json({ ok: true });
}));
