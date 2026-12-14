import { areasDeJefe, tieneRol } from './util.js';

/** Contexto de permisos del usuario de la petición (se calcula una sola vez por petición). */
export async function getCtx(req) {
  if (req._ctx) return req._ctx;
  const u = req.user;
  const resp = tieneRol(u, 'responsable_sst');
  const autoridad = tieneRol(u, 'autoridad');
  const comite = tieneRol(u, 'comite') || autoridad; // la autoridad y el comité consultan todo, sin editar
  const jefe = tieneRol(u, 'jefe_area');
  const areas = jefe ? new Set(await areasDeJefe(u.id)) : new Set();
  req._ctx = {
    user: u,
    resp,
    comite,
    autoridad,
    jefe,
    admin: tieneRol(u, 'admin'),
    areas,
    todo: resp || comite,                       // ve todo (comité solo lectura)
    veArea: (areaId) => resp || comite || areas.has(areaId),
    editaArea: (areaId) => resp || areas.has(areaId),
  };
  return req._ctx;
}
