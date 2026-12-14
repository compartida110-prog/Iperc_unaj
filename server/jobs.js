// Tareas periódicas: vigencia de matrices y recordatorios de acciones (RF-18).
import { tx } from './db.js';
import { getConfig, hoy, sumarDias, notificar, responsablesSst, jefeDeArea, fmtFecha } from './util.js';
import { auditar } from './audit.js';

export async function ejecutarRecordatorios() {
  const cfg = await getConfig();
  const h = hoy();
  const res = { matrices_activadas: 0, matrices_vencidas: 0, recordatorios: 0, vencidas_avisadas: 0, matrices_por_vencer: 0 };
  const sst = await responsablesSst();

  await tx(async (t) => {
    // Matrices aprobadas cuya fecha de inicio llegó pasan a vigentes y archivan la versión anterior.
    const activar = await t.query(`SELECT id, grupo_id, codigo, version FROM matrices WHERE estado='aprobada' AND vigente_desde <= $1::date`, [h]);
    for (const m of activar) {
      await t.query(`UPDATE matrices SET estado='archivada' WHERE grupo_id=$1 AND id<>$2 AND estado IN ('vigente','vencida')`, [m.grupo_id, m.id]);
      await t.query(`UPDATE matrices SET estado='vigente' WHERE id=$1`, [m.id]);
      await auditar(t, null, 'activar_vigencia', 'matriz', m.id, { version: m.version }, m.id);
      res.matrices_activadas++;
    }
    // Matrices vencidas.
    const vencidas = await t.query(`SELECT m.id, m.codigo, m.version, m.area_id, m.elaborado_por FROM matrices m WHERE m.estado='vigente' AND m.vigente_hasta < $1::date`, [h]);
    for (const m of vencidas) {
      await t.query(`UPDATE matrices SET estado='vencida' WHERE id=$1`, [m.id]);
      await auditar(t, null, 'vencer', 'matriz', m.id, { version: m.version }, m.id);
      const jefe = await jefeDeArea(m.area_id, t);
      for (const d of new Set([...sst.map((x) => x.id), jefe, m.elaborado_por].filter(Boolean))) {
        await notificar(t, d, { tipo: 'matriz', titulo: 'Matriz IPERC vencida', mensaje: `${m.codigo} v${m.version} venció; crea una nueva versión`, enlace: `#/matrices/${m.id}`, clave: `mat-vencida-${m.id}` });
      }
      res.matrices_vencidas++;
    }
    // Matrices por vencer.
    const porVencer = await t.query(
      `SELECT id, codigo, version, area_id, vigente_hasta, elaborado_por FROM matrices WHERE estado='vigente' AND vigente_hasta BETWEEN $1::date AND $2::date`,
      [h, sumarDias(h, cfg.aviso_matriz_dias)]);
    for (const m of porVencer) {
      const jefe = await jefeDeArea(m.area_id, t);
      for (const d of new Set([...sst.map((x) => x.id), jefe, m.elaborado_por].filter(Boolean))) {
        await notificar(t, d, { tipo: 'matriz', titulo: 'Matriz IPERC por vencer', mensaje: `${m.codigo} v${m.version} vence el ${fmtFecha(m.vigente_hasta)}`, enlace: `#/matrices/${m.id}`, clave: `mat-por-vencer-${m.id}` });
      }
      res.matrices_por_vencer++;
    }
    // Acciones por vencer: aviso al responsable.
    const proximas = await t.query(
      `SELECT id, codigo, titulo, plazo, responsable_id FROM acciones WHERE estado IN ('pendiente','en_proceso') AND plazo BETWEEN $1::date AND $2::date AND responsable_id IS NOT NULL`,
      [h, sumarDias(h, cfg.recordatorio_dias)]);
    for (const a of proximas) {
      await notificar(t, a.responsable_id, { tipo: 'accion', titulo: 'Una acción vence pronto', mensaje: `${a.codigo}: ${a.titulo.slice(0, 90)} (plazo ${fmtFecha(a.plazo)})`, enlace: '#/acciones', clave: `acc-por-vencer-${a.id}-${a.plazo}` });
      res.recordatorios++;
    }
    // Acciones vencidas: aviso al responsable y a los Responsables SST.
    const vencidasAcc = await t.query(
      `SELECT id, codigo, titulo, plazo, responsable_id FROM acciones WHERE estado IN ('pendiente','en_proceso') AND plazo < $1::date`, [h]);
    for (const a of vencidasAcc) {
      const destinos = new Set([a.responsable_id, ...sst.map((x) => x.id)].filter(Boolean));
      for (const d of destinos) {
        await notificar(t, d, { tipo: 'accion', titulo: 'Acción vencida', mensaje: `${a.codigo}: ${a.titulo.slice(0, 90)} (venció el ${fmtFecha(a.plazo)})`, enlace: '#/acciones?vencidas=1', clave: `acc-vencida-${a.id}-${a.plazo}` });
      }
      res.vencidas_avisadas++;
    }
  });
  return res;
}

let timer = null;
export function iniciarTareas() {
  const correr = () => ejecutarRecordatorios().catch((e) => console.error('[tareas] error:', e.message));
  setTimeout(correr, 3000);
  timer = setInterval(correr, 60 * 60 * 1000);
  timer.unref?.();
}
export const detenerTareas = () => timer && clearInterval(timer);
