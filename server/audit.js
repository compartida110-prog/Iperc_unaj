import { query } from './db.js';

/**
 * Registra un evento en la auditoría (tabla inmutable).
 * `q` puede ser una transacción (con .query) o null para usar la conexión normal.
 */
export async function auditar(q, user, accion, entidad, entidadId, detalle = null, matrizId = null) {
  const sql = `INSERT INTO auditoria (usuario_id, usuario_nombre, accion, entidad, entidad_id, matriz_id, detalle)
               VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`;
  const params = [user?.id ?? null, user?.nombre ?? null, accion, entidad, entidadId ?? null, matrizId, detalle ? JSON.stringify(detalle) : null];
  if (q) await q.query(sql, params); else await query(sql, params);
}

/** Diferencias entre dos objetos planos (solo campos presentes en `despues`). */
export function diff(antes, despues) {
  const out = {};
  for (const k of Object.keys(despues)) {
    const a = antes?.[k] ?? null;
    const b = despues[k] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { antes: a, despues: b };
  }
  return out;
}
