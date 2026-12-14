import express from 'express';
import ExcelJS from 'exceljs';
import { query } from '../db.js';
import { ah, err, id as pid, hoy, sumarDias, fmtFecha } from '../util.js';
import { requerirRol } from '../auth.js';
import { getCtx } from '../permisos.js';
import { auditar } from '../audit.js';
import { filtrosAuditoria } from './admin.js';
import { filtrosAcciones, SEL_ACCION } from './acciones.js';

// «Riesgo alto» = nivel que la metodología de la matriz marca como «exige control» (ALTO en el 5×5; Importante e Intolerable en el formato por índices).
const esAlto = (l, m) => `EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(${m}.metodologia_snapshot, (SELECT config FROM metodologias WHERE id=${m}.metodologia_id))->'niveles') nv
  WHERE nv->>'clave'=${l}.nivel_clave AND COALESCE((nv->>'exige_control')::boolean, FALSE))`;

export const dashboardRouter = express.Router();

/** Cláusula SQL para limitar a las áreas que el usuario puede ver (y a los filtros pedidos). */
function alcanceAreas(ctx, q, alias = 'a') {
  const w = [];
  if (q.sede_id) w.push(`${alias}.sede_id = ${pid(q.sede_id)}`);
  if (q.area_id) w.push(`${alias}.id = ${pid(q.area_id)}`);
  if (!ctx.todo) w.push(ctx.areas.size ? `${alias}.id IN (${[...ctx.areas].join(',')})` : 'FALSE');
  return w.length ? ` AND ${w.join(' AND ')}` : '';
}

// ---------- Panel por sede y área (RF-24) ----------
dashboardRouter.get('/dashboard', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const h = hoy();
  const sc = alcanceAreas(ctx, req.query);
  const limitado = !ctx.todo && !ctx.areas.size; // usuarios sin áreas: solo datos propios

  const [estados, nivIni, nivRes, top, accAgg, aTiempo, porVencer, revision, repMes, porArea, repNuevos] = await Promise.all([
    query(`SELECT m.estado, COUNT(*)::int AS n FROM matrices m JOIN areas a ON a.id=m.area_id WHERE TRUE ${sc} GROUP BY m.estado`),
    query(`SELECT l.nivel_clave AS clave, COUNT(*)::int AS n FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id JOIN areas a ON a.id=m.area_id
           WHERE m.estado='vigente' AND l.nivel_clave IS NOT NULL ${sc} GROUP BY l.nivel_clave`),
    query(`SELECT COALESCE(l.nivel_res_clave, l.nivel_clave) AS clave, COUNT(*)::int AS n FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id JOIN areas a ON a.id=m.area_id
           WHERE m.estado='vigente' AND l.nivel_clave IS NOT NULL ${sc} GROUP BY 1`),
    query(`SELECT l.id, l.peligro_texto, l.actividad_texto, l.nivel_clave, l.nivel_numero, l.nivel_res_clave, m.id AS matriz_id, m.codigo, a.nombre AS area_nombre
           FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id JOIN areas a ON a.id=m.area_id
           WHERE m.estado='vigente' AND l.nivel_score IS NOT NULL ${sc} ORDER BY l.nivel_score DESC, l.id LIMIT 8`),
    query(`SELECT
        COUNT(*) FILTER (WHERE x.estado IN ('pendiente','en_proceso'))::int AS abiertas,
        COUNT(*) FILTER (WHERE x.estado IN ('pendiente','en_proceso') AND x.plazo < $1::date)::int AS vencidas,
        COUNT(*) FILTER (WHERE x.estado IN ('pendiente','en_proceso') AND x.plazo BETWEEN $1::date AND $2::date)::int AS por_vencer,
        COUNT(*) FILTER (WHERE x.estado='cerrada' AND x.fecha_cierre >= $3::date)::int AS cerradas_30d
       FROM acciones x LEFT JOIN areas a ON a.id=x.area_id
       WHERE ${ctx.todo ? 'TRUE' : `(x.responsable_id=${ctx.user.id}${ctx.areas.size ? ` OR x.area_id IN (${[...ctx.areas].join(',')})` : ''})`}
       ${req.query.sede_id ? `AND a.sede_id=${pid(req.query.sede_id)}` : ''} ${req.query.area_id ? `AND x.area_id=${pid(req.query.area_id)}` : ''}`,
    [h, sumarDias(h, 7), sumarDias(h, -30)]),
    query(`SELECT COUNT(*) FILTER (WHERE x.fecha_cierre <= x.plazo)::int AS a_tiempo, COUNT(*)::int AS total FROM acciones x LEFT JOIN areas a ON a.id=x.area_id
           WHERE x.estado='cerrada' AND x.plazo IS NOT NULL AND x.fecha_cierre >= $1::date ${sc.replace(/a\./g, 'a.')}`, [sumarDias(h, -90)]),
    query(`SELECT m.id, m.codigo, m.version, m.vigente_hasta, a.nombre AS area_nombre FROM matrices m JOIN areas a ON a.id=m.area_id
           WHERE m.estado='vigente' AND m.vigente_hasta <= $1::date ${sc} ORDER BY m.vigente_hasta LIMIT 20`, [sumarDias(h, 30)]),
    query(`SELECT m.id, m.codigo, m.version, m.motivo_revision, a.nombre AS area_nombre FROM matrices m JOIN areas a ON a.id=m.area_id
           WHERE m.requiere_revision AND m.estado='vigente' ${sc} ORDER BY m.id LIMIT 20`),
    query(`SELECT to_char(date_trunc('month', r.fecha_evento), 'YYYY-MM') AS mes, r.tipo, COUNT(*)::int AS n FROM reportes r LEFT JOIN areas a ON a.id=r.area_id
           WHERE r.fecha_evento >= (date_trunc('month', $1::date) - interval '5 months') ${ctx.todo ? '' : `AND (r.reportado_por=${ctx.user.id}${ctx.areas.size ? ` OR r.area_id IN (${[...ctx.areas].join(',')})` : ''})`}
           ${req.query.sede_id ? `AND r.sede_id=${pid(req.query.sede_id)}` : ''} ${req.query.area_id ? `AND r.area_id=${pid(req.query.area_id)}` : ''} GROUP BY 1, 2 ORDER BY 1`, [h]),
    limitado ? [] : query(`SELECT a.id, a.nombre, s.nombre AS sede_nombre,
        (SELECT COUNT(*)::int FROM matrices m WHERE m.area_id=a.id AND m.estado='vigente') AS matrices_vigentes,
        (SELECT COUNT(*)::int FROM matrices m WHERE m.area_id=a.id AND m.estado IN ('borrador','en_revision')) AS matrices_en_proceso,
        (SELECT COUNT(*)::int FROM iperc_lineas l JOIN matrices m ON m.id=l.matriz_id WHERE m.area_id=a.id AND m.estado='vigente' AND ${esAlto('l', 'm')})::int AS riesgos_altos,
        (SELECT COUNT(*)::int FROM acciones x WHERE x.area_id=a.id AND x.estado IN ('pendiente','en_proceso') AND x.plazo < CURRENT_DATE) AS acciones_vencidas
      FROM areas a JOIN sedes s ON s.id=a.sede_id WHERE a.activo ${sc} ORDER BY acciones_vencidas DESC, riesgos_altos DESC, a.nombre LIMIT 60`),
    ctx.resp ? query(`SELECT COUNT(*)::int AS n FROM reportes WHERE estado='nuevo'`) : [{ n: 0 }],
  ]);
  const acc = accAgg[0];
  res.json({
    estados: Object.fromEntries(estados.map((e) => [e.estado, e.n])),
    riesgos_iniciales: nivIni, riesgos_residuales: nivRes, riesgos_top: top,
    acciones: { ...acc, a_tiempo_90d: aTiempo[0].total ? Math.round((aTiempo[0].a_tiempo / aTiempo[0].total) * 100) : null, cerradas_90d: aTiempo[0].total },
    matrices_por_vencer: porVencer, matrices_requieren_revision: revision, reportes_mensuales: repMes, por_area: porArea,
    reportes_nuevos: repNuevos[0].n,
  });
}));

// ---------- Indicadores y objetivos trimestrales (RF-25) ----------
const INDICADORES = {
  acciones_a_tiempo: { etiqueta: 'Acciones cerradas a tiempo (%)', tipo: 'min' },
  max_incidentes: { etiqueta: 'Incidentes y casi accidentes (máximo)', tipo: 'max' },
  inspecciones: { etiqueta: 'Inspecciones completadas (mínimo)', tipo: 'min' },
  matrices_aprobadas: { etiqueta: 'Matrices aprobadas (mínimo)', tipo: 'min' },
};
const TRIM = [[1, 3], [4, 6], [7, 9], [10, 12]];

dashboardRouter.get('/indicadores', ah(async (req, res) => {
  const ctx = await getCtx(req);
  if (!(ctx.todo || ctx.admin)) throw err(403, 'No tienes permiso para ver los indicadores');
  const anio = Number(req.query.anio) || Number(hoy().slice(0, 4));
  const sede = req.query.sede_id ? pid(req.query.sede_id) : null;
  const sedeR = sede ? `AND r.sede_id=${sede}` : '';
  const sedeA = sede ? `AND a.sede_id=${sede}` : '';

  const [porMes, porForma, accMes, insMes, objetivos] = await Promise.all([
    query(`SELECT EXTRACT(MONTH FROM r.fecha_evento)::int AS mes, r.tipo, COUNT(*)::int AS n FROM reportes r
           WHERE EXTRACT(YEAR FROM r.fecha_evento)=$1 AND r.tipo IN ('incidente','casi_accidente') ${sedeR} GROUP BY 1, 2 ORDER BY 1`, [anio]),
    query(`SELECT COALESCE(c.nombre, 'Sin clasificar') AS forma, COUNT(*)::int AS n FROM reportes r LEFT JOIN catalogos c ON c.id=r.forma_accidente_id
           WHERE EXTRACT(YEAR FROM r.fecha_evento)=$1 AND r.tipo IN ('incidente','casi_accidente') ${sedeR} GROUP BY 1 ORDER BY 2 DESC`, [anio]),
    query(`SELECT EXTRACT(MONTH FROM x.fecha_cierre)::int AS mes, COUNT(*)::int AS cerradas, COUNT(*) FILTER (WHERE x.fecha_cierre <= x.plazo)::int AS a_tiempo
           FROM acciones x LEFT JOIN areas a ON a.id=x.area_id WHERE x.estado='cerrada' AND EXTRACT(YEAR FROM x.fecha_cierre)=$1 ${sedeA} GROUP BY 1 ORDER BY 1`, [anio]),
    query(`SELECT EXTRACT(MONTH FROM i.fecha)::int AS mes, COUNT(*)::int AS n FROM inspecciones i JOIN areas a ON a.id=i.area_id
           WHERE i.estado='completada' AND EXTRACT(YEAR FROM i.fecha)=$1 ${sedeA} GROUP BY 1 ORDER BY 1`, [anio]),
    query('SELECT trimestre, indicador, meta FROM objetivos WHERE anio=$1 ORDER BY trimestre', [anio]),
  ]);

  const meses = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, incidentes: 0, casi_accidentes: 0, acciones_cerradas: 0, acciones_a_tiempo: 0, inspecciones: 0 }));
  for (const r of porMes) meses[r.mes - 1][r.tipo === 'incidente' ? 'incidentes' : 'casi_accidentes'] = r.n;
  for (const r of accMes) { meses[r.mes - 1].acciones_cerradas = r.cerradas; meses[r.mes - 1].acciones_a_tiempo = r.a_tiempo; }
  for (const r of insMes) meses[r.mes - 1].inspecciones = r.n;
  const aprobadas = await query(
    `SELECT EXTRACT(MONTH FROM m.fecha_aprobacion)::int AS mes, COUNT(*)::int AS n FROM matrices m JOIN areas a ON a.id=m.area_id
     WHERE m.fecha_aprobacion IS NOT NULL AND EXTRACT(YEAR FROM m.fecha_aprobacion)=$1 ${sedeA} GROUP BY 1`, [anio]);
  const aprobMes = Array(12).fill(0);
  for (const r of aprobadas) aprobMes[r.mes - 1] = r.n;

  const valorTrim = (ind, [a, b]) => {
    const sl = meses.slice(a - 1, b);
    if (ind === 'acciones_a_tiempo') {
      const c = sl.reduce((s, m) => s + m.acciones_cerradas, 0);
      return c ? Math.round((sl.reduce((s, m) => s + m.acciones_a_tiempo, 0) / c) * 100) : null;
    }
    if (ind === 'max_incidentes') return sl.reduce((s, m) => s + m.incidentes + m.casi_accidentes, 0);
    if (ind === 'inspecciones') return sl.reduce((s, m) => s + m.inspecciones, 0);
    return aprobMes.slice(a - 1, b).reduce((s, n) => s + n, 0);
  };
  const avance = objetivos.map((o) => {
    const def = INDICADORES[o.indicador];
    const valor = valorTrim(o.indicador, TRIM[o.trimestre - 1]);
    let cumplimiento = null;
    if (valor !== null) cumplimiento = def.tipo === 'max' ? (valor <= o.meta ? 100 : Math.max(0, Math.round((o.meta / valor) * 100))) : Math.min(100, Math.round((valor / o.meta) * 100));
    return { ...o, etiqueta: def?.etiqueta ?? o.indicador, tipo: def?.tipo, valor, cumplimiento };
  });
  res.json({ anio, meses, por_forma_accidente: porForma, avance, indicadores: INDICADORES });
}));

dashboardRouter.put('/indicadores/objetivos', requerirRol('responsable_sst'), ah(async (req, res) => {
  const anio = Number(req.body.anio);
  if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) throw err(400, 'Año inválido');
  for (const o of req.body.objetivos || []) {
    if (!INDICADORES[o.indicador] || !(o.trimestre >= 1 && o.trimestre <= 4)) throw err(400, 'Objetivo inválido');
    if (o.meta === '' || o.meta === null || o.meta === undefined) {
      await query('DELETE FROM objetivos WHERE anio=$1 AND trimestre=$2 AND indicador=$3', [anio, o.trimestre, o.indicador]);
      continue;
    }
    const meta = Number(o.meta);
    if (!Number.isFinite(meta) || meta < 0) throw err(400, 'La meta debe ser un número positivo');
    await query(`INSERT INTO objetivos (anio, trimestre, indicador, meta) VALUES ($1,$2,$3,$4)
                 ON CONFLICT (anio, trimestre, indicador) DO UPDATE SET meta=EXCLUDED.meta`, [anio, o.trimestre, o.indicador, meta]);
  }
  await auditar(null, req.user, 'editar', 'objetivos', null, { anio, objetivos: (req.body.objetivos || []).length });
  res.json({ ok: true });
}));

// ---------- Exportar listados filtrados (RF-26) ----------
async function enviarExcel(res, nombre, columnas, filas) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Datos');
  ws.columns = columnas.map(([, , width]) => ({ width: width || 18 }));
  const filasTabla = filas.map((f) => columnas.map(([, key]) => { const v = f[key]; return v === undefined || v === null ? '' : v; }));
  // Tabla de Excel real: una fila de títulos con filtros y una fila por registro
  ws.addTable({
    name: 'Datos', ref: 'A1', headerRow: true, style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columnas.map(([header]) => ({ name: header, filterButton: true })),
    rows: filasTabla.length ? filasTabla : [columnas.map(() => '')],
  });
  ws.eachRow((row, n) => row.eachCell((c) => { c.alignment = { vertical: 'top', wrapText: true, horizontal: 'left' }; if (n === 1) c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
  await wb.xlsx.write(res);
  res.end();
}

dashboardRouter.get('/exportar/acciones.xlsx', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const { where, p } = filtrosAcciones(req.query, ctx);
  const filas = await query(`${SEL_ACCION} ${where} ORDER BY x.plazo NULLS LAST, x.id LIMIT 5000`, p);
  await auditar(null, req.user, 'exportar', 'acciones', null, { filas: filas.length });
  await enviarExcel(res, 'acciones_v1.xlsx', [['Código', 'codigo', 16], ['Acción', 'titulo', 50], ['Origen', 'origen', 12], ['Sede', 'sede_nombre', 16], ['Área', 'area_nombre', 28],
    ['Responsable', 'responsable_nombre', 24], ['Plazo', 'plazo', 12], ['Estado', 'estado', 12], ['Vencida', 'vencida_txt', 9], ['Cierre', 'fecha_cierre', 12], ['Matriz', 'matriz_codigo', 16]],
  filas.map((f) => ({ ...f, plazo: fmtFecha(f.plazo), fecha_cierre: fmtFecha(f.fecha_cierre), vencida_txt: f.vencida ? 'Sí' : 'No' })));
}));

dashboardRouter.get('/exportar/reportes.xlsx', ah(async (req, res) => {
  const ctx = await getCtx(req);
  if (!ctx.todo) throw err(403, 'No tienes permiso para exportar reportes');
  const filas = await query(`SELECT r.codigo, r.tipo, r.gravedad, s.nombre AS sede, a.nombre AS area, r.lugar, r.descripcion, r.fecha_evento, r.estado,
      CASE WHEN r.anonimo THEN 'Anónimo' ELSE u.nombre END AS reportante, fa.nombre AS forma
    FROM reportes r JOIN sedes s ON s.id=r.sede_id LEFT JOIN areas a ON a.id=r.area_id LEFT JOIN usuarios u ON u.id=r.reportado_por LEFT JOIN catalogos fa ON fa.id=r.forma_accidente_id
    ORDER BY r.id DESC LIMIT 5000`);
  await auditar(null, req.user, 'exportar', 'reportes', null, { filas: filas.length });
  await enviarExcel(res, 'reportes_v1.xlsx', [['Código', 'codigo', 22], ['Tipo', 'tipo', 14], ['Gravedad', 'gravedad', 11], ['Sede', 'sede', 16], ['Área', 'area', 28], ['Lugar', 'lugar', 22],
    ['Descripción', 'descripcion', 60], ['Fecha', 'fecha_evento', 12], ['Estado', 'estado', 12], ['Reportante', 'reportante', 24], ['Forma de accidente', 'forma', 24]],
  filas.map((f) => ({ ...f, fecha_evento: fmtFecha(f.fecha_evento) })));
}));

dashboardRouter.get('/exportar/auditoria.xlsx', requerirRol('admin', 'responsable_sst', 'comite'), ah(async (req, res) => {
  const { where, p } = filtrosAuditoria(req.query);
  const filas = await query(`SELECT a.* FROM auditoria a ${where} ORDER BY a.id DESC LIMIT 20000`, p);
  await enviarExcel(res, 'auditoria_v1.xlsx', [['Fecha', 'fecha', 22], ['Usuario', 'usuario_nombre', 24], ['Acción', 'accion', 22], ['Entidad', 'entidad', 18], ['N.º', 'entidad_id', 8], ['Detalle', 'detalle', 80]],
    filas.map((f) => ({ ...f, fecha: new Date(f.fecha).toLocaleString('es-PE', { timeZone: 'America/Lima' }), detalle: f.detalle ? JSON.stringify(f.detalle) : '' })));
}));

dashboardRouter.get('/exportar/matrices.xlsx', ah(async (req, res) => {
  const ctx = await getCtx(req);
  if (!ctx.todo) throw err(403, 'No tienes permiso para exportar este listado');
  const filas = await query(`SELECT m.codigo, m.version, m.titulo, m.estado, s.nombre AS sede, a.nombre AS area, ue.nombre AS elaborado, m.vigente_desde, m.vigente_hasta,
      (SELECT COUNT(*)::int FROM iperc_lineas l WHERE l.matriz_id=m.id) AS filas,
      (SELECT COUNT(*)::int FROM iperc_lineas l WHERE l.matriz_id=m.id AND ${esAlto('l', 'm')}) AS riesgos_altos
    FROM matrices m JOIN areas a ON a.id=m.area_id JOIN sedes s ON s.id=a.sede_id JOIN usuarios ue ON ue.id=m.elaborado_por ORDER BY a.nombre, m.codigo, m.version DESC`);
  await enviarExcel(res, 'matrices_v1.xlsx', [['Código', 'codigo', 16], ['Versión', 'version', 9], ['Título', 'titulo', 40], ['Estado', 'estado', 12], ['Sede', 'sede', 16], ['Área', 'area', 28],
    ['Elaborado por', 'elaborado', 24], ['Vigente desde', 'vigente_desde', 13], ['Vigente hasta', 'vigente_hasta', 13], ['Filas', 'filas', 8], ['Riesgos altos', 'riesgos_altos', 12]],
  filas.map((f) => ({ ...f, vigente_desde: fmtFecha(f.vigente_desde), vigente_hasta: fmtFecha(f.vigente_hasta) })));
}));
