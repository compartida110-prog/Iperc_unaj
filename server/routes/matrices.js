import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { one, query, tx } from '../db.js';
import {
  ah, err, id as pid, idOpt, texto, fecha, hoy, sumarDias, sumarMeses, fmtFecha, getConfig, ins, upd,
  notificar, responsablesSst, jefeDeArea, nextCodigo, tieneRol,
} from '../util.js';
import { requerirRol } from '../auth.js';
import { getCtx } from '../permisos.js';
import { auditar, diff } from '../audit.js';
import { evaluar, revisarLinea, JERARQUIA, probDesdeIndices, limpiarIndices, formatoDe } from '../risk.js';
import { camposCalculados } from '../lineas.js';
import { leerTabla, aBool } from '../tabla.js';
import { exportarPdf } from '../export/pdf.js';
import { exportarExcel } from '../export/excel.js';

export const matricesRouter = express.Router();
const memoria = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const SEL = `SELECT m.*, a.nombre AS area_nombre, a.sede_id, s.nombre AS sede_nombre, p.nombre AS proceso_nombre,
    ue.nombre AS elaborado_nombre, ur.nombre AS revisado_nombre, ua.nombre AS aprobado_nombre,
    mt.nombre AS metodologia_nombre, mt.config AS metodologia_config
  FROM matrices m JOIN areas a ON a.id=m.area_id JOIN sedes s ON s.id=a.sede_id
  LEFT JOIN procesos p ON p.id=m.proceso_id LEFT JOIN usuarios ue ON ue.id=m.elaborado_por
  LEFT JOIN usuarios ur ON ur.id=m.revisado_por LEFT JOIN usuarios ua ON ua.id=m.aprobado_por
  JOIN metodologias mt ON mt.id=m.metodologia_id`;

export const configDe = (m) => m.metodologia_snapshot ?? m.metodologia_config;
const JSONB_LINEA = ['tipos_dano', 'indices', 'indices_res'];
const TIPOS_PARTICIPANTE = ['autoridad', 'responsable_sst', 'comite', 'jefe', 'trabajador', 'otro'];

// ---------- Permisos ----------
async function puedeVer(req, m) {
  const ctx = await getCtx(req);
  if (ctx.todo || m.elaborado_por === ctx.user.id || ctx.areas.has(m.area_id)) return true;
  if (m.estado !== 'vigente') return false;
  if (tieneRol(ctx.user, 'jefe_area', 'admin')) return true;
  if (tieneRol(ctx.user, 'usuario')) return (await getConfig()).ver_matrices_usuarios;
  return false;
}
async function cargar(req, mid, { editar = false } = {}) {
  const m = await one(`${SEL} WHERE m.id=$1`, [mid]);
  if (!m || !(await puedeVer(req, m))) throw err(404, 'Matriz no encontrada');
  if (editar) {
    const ctx = await getCtx(req);
    if (!ctx.editaArea(m.area_id)) throw err(403, 'Solo el Responsable SST o el jefe del área pueden modificar esta matriz');
    if (m.estado !== 'borrador') throw err(409, 'La matriz solo se puede modificar en estado borrador');
  }
  return m;
}
async function permisosDe(req, m) {
  const ctx = await getCtx(req);
  const edita = ctx.editaArea(m.area_id);
  const grupoAbierto = await one(`SELECT id FROM matrices WHERE grupo_id=$1 AND estado IN ('borrador','en_revision') AND id<>$2`, [m.grupo_id, m.id]);
  return {
    editar: edita && m.estado === 'borrador',
    enviar: edita && m.estado === 'borrador',
    aprobar: ctx.resp && m.estado === 'en_revision' && m.elaborado_por !== ctx.user.id,
    rechazar: ctx.resp && m.estado === 'en_revision',
    archivar: ctx.resp && ['vigente', 'vencida', 'aprobada'].includes(m.estado),
    eliminar: edita && m.estado === 'borrador',
    nueva_version: edita && ['vigente', 'vencida', 'aprobada'].includes(m.estado) && !grupoAbierto,
    comentar: ctx.resp || ctx.comite || edita,
    exportar: true,
  };
}

// ---------- Listado ----------
matricesRouter.get('/', ah(async (req, res) => {
  const ctx = await getCtx(req);
  const w = [];
  const p = [];
  const add = (cond, v) => { p.push(v); w.push(cond.replace('?', `$${p.length}`)); };
  if (req.query.estado) add('m.estado = ?', String(req.query.estado));
  if (req.query.area_id) add('m.area_id = ?', pid(req.query.area_id));
  if (req.query.sede_id) add('a.sede_id = ?', pid(req.query.sede_id));
  if (req.query.q) {
    p.push(`%${String(req.query.q).slice(0, 80)}%`);
    w.push(`(m.titulo ILIKE $${p.length} OR m.codigo ILIKE $${p.length})`);
  }
  if (!ctx.todo) {
    const cfg = await getConfig();
    const verVigentes = tieneRol(ctx.user, 'jefe_area', 'admin') || (tieneRol(ctx.user, 'usuario') && cfg.ver_matrices_usuarios);
    const alcance = [`m.elaborado_por = ${ctx.user.id}`];
    if (ctx.areas.size) alcance.push(`m.area_id IN (${[...ctx.areas].join(',')})`);
    if (verVigentes) alcance.push(`m.estado = 'vigente'`);
    w.push(`(${alcance.join(' OR ')})`);
  }
  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const filas = await query(`SELECT m.id, m.codigo, m.grupo_id, m.version, m.titulo, m.estado, m.area_id, a.nombre AS area_nombre, s.nombre AS sede_nombre,
      a.sede_id, ue.nombre AS elaborado_nombre, m.vigente_desde, m.vigente_hasta, m.requiere_revision, m.actualizado_en,
      (SELECT COUNT(*)::int FROM iperc_lineas l WHERE l.matriz_id=m.id) AS n_lineas,
      COALESCE((SELECT json_object_agg(q.nivel_clave, q.n) FROM (SELECT nivel_clave, COUNT(*)::int AS n FROM iperc_lineas
                 WHERE matriz_id=m.id AND nivel_clave IS NOT NULL GROUP BY nivel_clave) q), '{}'::json) AS niveles
    FROM matrices m JOIN areas a ON a.id=m.area_id JOIN sedes s ON s.id=a.sede_id JOIN usuarios ue ON ue.id=m.elaborado_por
    ${where} ORDER BY a.nombre, m.codigo, m.version DESC LIMIT 500`, p);
  res.json(filas);
}));

// ---------- Datos completos (también los usan las exportaciones) ----------
export async function cargarCompleta(mid) {
  const m = await one(`${SEL} WHERE m.id=$1`, [mid]);
  if (!m) return null;
  const [participantes, lineas] = await Promise.all([
    query('SELECT id, nombre, cargo, tipo FROM matriz_participantes WHERE matriz_id=$1 ORDER BY id', [mid]),
    query(`SELECT l.*, u.nombre AS responsable_nombre, (SELECT nombre FROM catalogos WHERE id=l.categoria_id) AS categoria_nombre,
        COALESCE((SELECT json_agg(json_build_object('id', c.id, 'jerarquia', c.jerarquia, 'descripcion', c.descripcion, 'existente', c.existente,
              'accion_id', (SELECT ac.id FROM acciones ac WHERE ac.control_id=c.id ORDER BY ac.id DESC LIMIT 1),
              'accion_estado', (SELECT ac.estado FROM acciones ac WHERE ac.control_id=c.id ORDER BY ac.id DESC LIMIT 1)) ORDER BY c.id)
            FROM controles c WHERE c.linea_id=l.id), '[]'::json) AS controles,
        (SELECT row_to_json(r) FROM (SELECT prob_codigo, sev_codigo, nivel_clave, nivel_numero, fecha, comentario
            FROM reevaluaciones WHERE linea_id=l.id ORDER BY id DESC LIMIT 1) r) AS ultima_reeval
      FROM iperc_lineas l LEFT JOIN usuarios u ON u.id=l.responsable_id
      WHERE l.matriz_id=$1 ORDER BY l.orden, l.id`, [mid]),
  ]);
  const cfg = configDe(m);
  for (const l of lineas) {
    const r = revisarLinea(cfg, l, l.controles);
    l.alertas = r.alertas;
  }
  const { metodologia_config, ...resto } = m;
  return { matriz: resto, config: cfg, participantes, lineas };
}

matricesRouter.get('/plantilla-importacion.xlsx', requerirRol('responsable_sst', 'jefe_area'), ah(async (req, res) => {
  const mid = idOpt(req.query.metodologia_id);
  const met = mid ? await one('SELECT config FROM metodologias WHERE id=$1', [mid]) : await one('SELECT config FROM metodologias WHERE activa');
  const formato = formatoDe(met?.config);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Matriz');
  const ctrl = ['eliminacion', 'sustitucion', 'ingenieria', 'administrativo', 'epp'];
  let cab; let ejemplo; let nota;
  if (formato === 'indices') {
    cab = ['proceso', 'puesto', 'actividad', 'rutinaria', 'peligro', 'riesgo', 'consecuencia', 'requisito legal', 'expuestos', 'controles existentes', 'a', 'b', 'c', 'd', 'severidad',
      ...ctrl, 'a residual', 'b residual', 'c residual', 'd residual', 'severidad residual', 'accion de mejora', 'justificacion'];
    ejemplo = ['Oficina', 'Asistente administrativo', 'Uso de computadora', 'si', 'Postura prolongada frente a la pantalla', 'Trastornos musculoesqueléticos', 'Dolor lumbar', 'R.M. 375-2008-TR', 3, 'Sillas ergonómicas',
      1, 2, 2, 3, 2, '', '', 'Pausas activas cada 2 horas', 'Capacitación en ergonomía', '', 1, 1, 1, 3, 1, '', ''];
    nota = 'Índices A (personas expuestas), B (procedimientos), C (capacitación) y D (exposición): valores de 1 a 3. Severidad: 1 a 3. La probabilidad y el nivel se calculan solos. Los controles propuestos van en las columnas por jerarquía.';
  } else {
    cab = ['actividad', 'tarea', 'puesto', 'maquinas', 'peligro', 'riesgo', 'consecuencia', 'probabilidad', 'severidad', ...ctrl, 'probabilidad residual', 'severidad residual', 'accion de mejora',
      'rutinaria', 'requisito legal', 'expuestos', 'controles existentes', 'justificacion'];
    ejemplo = ['Gestión administrativa', 'Revisión documentaria', 'Asistente administrativo', 'Computadora', 'Pisos resbalosos', 'Caída de persona al mismo nivel', 'Fracturas', 'B', '4', '', '', 'Cambio de piso por un material menos resbaloso', 'Señalización de advertencia y pasamanos', 'Uso de zapatos antideslizantes', 'E', '5', 'Capacitación anual en prevención de caídas',
      'si', 'Ley N.º 29783', 3, '', ''];
    nota = 'Actividad agrupa varias tareas. Probabilidad: A a E. Severidad: 1 a 5 (según la metodología elegida). Los controles propuestos van en las columnas por jerarquía.';
  }
  ws.addRow(cab);
  ws.addRow(ejemplo);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 22; });
  ws.addRow([]);
  ws.addRow([nota]);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="plantilla_matriz_iperc_${formato}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));

// ---------- Crear (RF-04, RF-13) ----------
matricesRouter.post('/', requerirRol('responsable_sst', 'jefe_area'), ah(async (req, res) => {
  const ctx = await getCtx(req);
  const area_id = pid(req.body.area_id, 'area_id');
  if (!ctx.editaArea(area_id)) throw err(403, 'No puedes crear matrices para esta área');
  const area = await one('SELECT id, nombre FROM areas WHERE id=$1 AND activo', [area_id]);
  if (!area) throw err(400, 'El área no existe');
  const proceso_id = idOpt(req.body.proceso_id);
  if (proceso_id && !(await one('SELECT 1 FROM procesos WHERE id=$1 AND area_id=$2', [proceso_id, area_id]))) throw err(400, 'El proceso no pertenece al área');
  const titulo = texto(req.body.titulo, { req: true, nombre: 'título', max: 200 });
  const copiarDe = idOpt(req.body.copiar_de);
  let metodologia_id;
  let origen = null;
  if (copiarDe) {
    origen = await one(`${SEL} WHERE m.id=$1`, [copiarDe]);
    if (!origen || !(await puedeVer(req, origen))) throw err(404, 'La matriz de origen no existe');
    metodologia_id = origen.metodologia_id;
  } else {
    const act = await one('SELECT id FROM metodologias WHERE activa');
    if (!act) throw err(409, 'No hay una metodología activa. Pide al Responsable SST que active una');
    metodologia_id = idOpt(req.body.metodologia_id) ?? act.id;
    if (!(await one('SELECT 1 FROM metodologias WHERE id=$1', [metodologia_id]))) throw err(400, 'La metodología no existe');
  }
  const nueva = await tx(async (t) => {
    const anio = hoy().slice(0, 4);
    const n = (await t.query(`SELECT COUNT(DISTINCT codigo)::int AS n FROM matrices WHERE codigo LIKE $1`, [`IPERC-${anio}-%`]))[0].n;
    const codigo = `IPERC-${anio}-${String(n + 1).padStart(3, '0')}`;
    const grupo = (await t.query('SELECT COALESCE(MAX(grupo_id),0)+1 AS g FROM matrices'))[0].g;
    const m = await ins(t, 'matrices', {
      codigo, grupo_id: grupo, version: 1, titulo, area_id, proceso_id, metodologia_id, estado: 'borrador',
      puesto_trabajo: texto(req.body.puesto_trabajo ?? origen?.puesto_trabajo, { max: 200 }), centro_trabajo: texto(req.body.centro_trabajo ?? origen?.centro_trabajo, { max: 200 }),
      elaborado_por: req.user.id, fecha_identificacion: fecha(req.body.fecha_identificacion) ?? hoy(), copiada_de_id: copiarDe,
    });
    if (origen) {
      const lineas = await t.query('SELECT * FROM iperc_lineas WHERE matriz_id=$1 ORDER BY orden, id', [copiarDe]);
      const cfg = (await t.query('SELECT config FROM metodologias WHERE id=$1', [metodologia_id]))[0].config;
      for (const l of lineas) {
        const { id: lid, matriz_id, ...resto } = l;
        const nl = await ins(t, 'iperc_lineas', { ...resto, ...camposCalculados(cfg, l), matriz_id: m.id, copiada: true, origen_reporte_id: null }, JSONB_LINEA);
        const cs = await t.query('SELECT jerarquia, descripcion, existente FROM controles WHERE linea_id=$1 ORDER BY id', [lid]);
        for (const c of cs) await ins(t, 'controles', { ...c, linea_id: nl.id });
      }
    }
    await auditar(t, req.user, 'crear', 'matriz', m.id, { codigo, titulo, area: area.nombre, copiada_de: copiarDe }, m.id);
    return m;
  });
  res.status(201).json({ id: nueva.id, codigo: nueva.codigo });
}));

// ---------- Detalle ----------
matricesRouter.get('/:id', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  const datos = await cargarCompleta(m.id);
  const permisos = await permisosDe(req, m);
  const ctx = await getCtx(req);
  // Las observaciones internas y las acciones solo se muestran a quien participa del proceso.
  res.json({ ...datos, permisos, jerarquia: JERARQUIA, es_responsable: ctx.resp });
}));

matricesRouter.put('/:id', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const nuevo = {
    titulo: texto(req.body.titulo ?? m.titulo, { req: true, nombre: 'título', max: 200 }),
    fecha_identificacion: req.body.fecha_identificacion === undefined ? m.fecha_identificacion : fecha(req.body.fecha_identificacion),
    proceso_id: req.body.proceso_id === undefined ? m.proceso_id : idOpt(req.body.proceso_id),
    motivo_version: req.body.motivo_version === undefined ? m.motivo_version : texto(req.body.motivo_version, { max: 500 }),
    puesto_trabajo: req.body.puesto_trabajo === undefined ? m.puesto_trabajo : texto(req.body.puesto_trabajo, { max: 200 }),
    centro_trabajo: req.body.centro_trabajo === undefined ? m.centro_trabajo : texto(req.body.centro_trabajo, { max: 200 }),
  };
  if (nuevo.proceso_id && !(await one('SELECT 1 FROM procesos WHERE id=$1 AND area_id=$2', [nuevo.proceso_id, m.area_id]))) throw err(400, 'El proceso no pertenece al área');
  await tx(async (t) => {
    await t.query('UPDATE matrices SET titulo=$1, fecha_identificacion=$2, proceso_id=$3, motivo_version=$4, puesto_trabajo=$5, centro_trabajo=$6, actualizado_en=now() WHERE id=$7',
      [nuevo.titulo, nuevo.fecha_identificacion, nuevo.proceso_id, nuevo.motivo_version, nuevo.puesto_trabajo, nuevo.centro_trabajo, m.id]);
    await auditar(t, req.user, 'editar', 'matriz', m.id, diff(m, nuevo), m.id);
  });
  res.json({ ok: true });
}));

matricesRouter.delete('/:id', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  await tx(async (t) => {
    await t.query('DELETE FROM matrices WHERE id=$1', [m.id]);
    await auditar(t, req.user, 'eliminar_borrador', 'matriz', m.id, { codigo: m.codigo, version: m.version }, null);
  });
  res.json({ ok: true });
}));

// ---------- Participantes (RF-08) ----------
matricesRouter.post('/:id/participantes', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 150 });
  const tipo = req.body.tipo || 'trabajador';
  if (!TIPOS_PARTICIPANTE.includes(tipo)) throw err(400, 'Tipo de participante inválido');
  const r = await ins({ query }, 'matriz_participantes', { matriz_id: m.id, nombre, cargo: texto(req.body.cargo, { max: 150 }), tipo });
  await auditar(null, req.user, 'agregar_participante', 'matriz', m.id, { nombre, tipo }, m.id);
  res.status(201).json({ id: r.id });
}));
matricesRouter.delete('/:id/participantes/:pid', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const r = await query('DELETE FROM matriz_participantes WHERE id=$1 AND matriz_id=$2 RETURNING nombre', [pid(req.params.pid), m.id]);
  if (!r.length) throw err(404, 'Participante no encontrado');
  await auditar(null, req.user, 'quitar_participante', 'matriz', m.id, { nombre: r[0].nombre }, m.id);
  res.json({ ok: true });
}));

// ---------- Líneas IPERC ----------
const TXT = (v, max = 1000) => texto(v, { max });
const INT_OPT = (v, nombre) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) throw err(400, `${nombre} inválido`);
  return n;
};

async function construirLinea(base, body, cfg) {
  const b = { ...base, ...body };
  const o = {
    actividad_id: idOpt(b.actividad_id),
    proceso_texto: TXT(b.proceso_texto, 200),
    puesto_texto: TXT(b.puesto_texto, 200),
    requisito_legal: TXT(b.requisito_legal, 500),
    actividad_texto: TXT(b.actividad_texto, 300),
    rutinaria: b.rutinaria === undefined || b.rutinaria === null ? true : !!b.rutinaria,
    categoria_id: idOpt(b.categoria_id),
    peligro_id: idOpt(b.peligro_id),
    peligro_texto: TXT(b.peligro_texto, 400),
    riesgo: TXT(b.riesgo, 400),
    consecuencia_id: idOpt(b.consecuencia_id),
    consecuencia: TXT(b.consecuencia, 400),
    tipos_dano: Array.isArray(b.tipos_dano) ? [...new Set(b.tipos_dano.map(String))].slice(0, 6) : [],
    forma_accidente_id: idOpt(b.forma_accidente_id),
    expuestos: INT_OPT(b.expuestos, 'Personas expuestas'),
    controles_existentes: TXT(b.controles_existentes, 1500),
    accion_mejora: TXT(b.accion_mejora, 1000),
    maquinas_equipos: TXT(b.maquinas_equipos, 300),
    prob_codigo: TXT(b.prob_codigo, 5)?.toUpperCase() ?? null,
    sev_codigo: TXT(b.sev_codigo, 5) ?? null,
    prob_res_codigo: TXT(b.prob_res_codigo, 5)?.toUpperCase() ?? null,
    sev_res_codigo: TXT(b.sev_res_codigo, 5) ?? null,
    justificacion: TXT(b.justificacion, 1500),
    responsable_id: idOpt(b.responsable_id),
    plazo: fecha(b.plazo),
    copiada: !!b.copiada,
    indices: null,
    indices_res: null,
  };
  if (cfg?.tipo === 'suma') {
    // En la suma de índices la probabilidad se calcula siempre en el servidor a partir de A+B+C+D.
    for (const [kInd, kProb, nombre] of [['indices', 'prob_codigo', 'iniciales'], ['indices_res', 'prob_res_codigo', 'residuales']]) {
      if (body[kInd] !== undefined) {
        const ind = limpiarIndices(cfg, body[kInd]);
        o[kInd] = ind;
        o[kProb] = probDesdeIndices(cfg, ind);
        if (ind && !o[kProb]) throw err(422, `Completa los ${cfg.factores.length} índices de probabilidad ${nombre}`, { errores: [`Completa los ${cfg.factores.length} índices de probabilidad ${nombre}`] });
      } else {
        o[kInd] = limpiarIndices(cfg, base[kInd]);
        // si cambió la probabilidad a mano (importación), se descarta el desglose que ya no coincide
        if (o[kInd] && probDesdeIndices(cfg, o[kInd]) !== o[kProb]) o[kInd] = null;
      }
    }
  }
  if (o.actividad_id && !o.actividad_texto) {
    const a = await one('SELECT a.nombre, p.nombre AS proceso FROM actividades a JOIN procesos p ON p.id=a.proceso_id WHERE a.id=$1', [o.actividad_id]);
    if (a) { o.actividad_texto = a.nombre; o.proceso_texto ??= a.proceso; }
  }
  if (o.peligro_id && !o.peligro_texto) o.peligro_texto = (await one('SELECT nombre FROM catalogos WHERE id=$1', [o.peligro_id]))?.nombre ?? null;
  if (o.consecuencia_id && !o.consecuencia) o.consecuencia = (await one('SELECT nombre FROM catalogos WHERE id=$1', [o.consecuencia_id]))?.nombre ?? null;
  if (!o.actividad_texto) throw err(400, 'Indica la actividad');
  if (!o.peligro_texto) throw err(400, 'Indica el peligro');
  if (o.responsable_id && !(await one('SELECT 1 FROM usuarios WHERE id=$1 AND activo', [o.responsable_id]))) throw err(400, 'El responsable no existe');
  return o;
}

function normalizarControles(lista) {
  if (lista === undefined) return undefined;
  if (!Array.isArray(lista)) throw err(400, 'Controles inválidos');
  return lista.map((c) => {
    if (!JERARQUIA.some((j) => j.clave === c.jerarquia)) throw err(400, 'Cada control necesita un nivel de la jerarquía');
    const descripcion = texto(c.descripcion, { req: true, nombre: 'descripción del control', max: 600 });
    return { id: c.id ? Number(c.id) : null, jerarquia: c.jerarquia, descripcion, existente: !!c.existente };
  });
}

async function sincronizarControles(t, lineaId, controles) {
  const actuales = (await t.query('SELECT id FROM controles WHERE linea_id=$1', [lineaId])).map((r) => r.id);
  const recibidos = new Set(controles.filter((c) => c.id).map((c) => c.id));
  for (const idc of actuales) if (!recibidos.has(idc)) await t.query('DELETE FROM controles WHERE id=$1', [idc]);
  for (const c of controles) {
    if (c.id && actuales.includes(c.id)) await t.query('UPDATE controles SET jerarquia=$1, descripcion=$2, existente=$3 WHERE id=$4', [c.jerarquia, c.descripcion, c.existente, c.id]);
    else await t.query('INSERT INTO controles (linea_id, jerarquia, descripcion, existente) VALUES ($1,$2,$3,$4)', [lineaId, c.jerarquia, c.descripcion, c.existente]);
  }
}

async function guardarLinea(req, m, base, body, lineaId = null) {
  const cfg = configDe(m);
  const o = await construirLinea(base, body, cfg);
  const controles = normalizarControles(body.controles);
  const ctrlParaRevisar = controles ?? (lineaId ? await query('SELECT jerarquia, descripcion, existente FROM controles WHERE linea_id=$1', [lineaId]) : []);
  if ((o.prob_codigo && !o.sev_codigo) || (!o.prob_codigo && o.sev_codigo)) throw err(422, 'Completa probabilidad y severidad', { errores: ['Completa probabilidad y severidad'] });
  const rev = revisarLinea(cfg, o, ctrlParaRevisar);
  if (rev.errores.length) throw err(422, rev.errores[0], { errores: rev.errores });
  const completo = { ...o, ...camposCalculados(cfg, o) };
  return tx(async (t) => {
    let linea;
    if (lineaId) {
      completo.copiada = body.copiada === undefined ? false : !!body.copiada;
      linea = await upd(t, 'iperc_lineas', lineaId, completo, JSONB_LINEA);
    } else {
      const orden = (await t.query('SELECT COALESCE(MAX(orden),0)+1 AS n FROM iperc_lineas WHERE matriz_id=$1', [m.id]))[0].n;
      linea = await ins(t, 'iperc_lineas', { ...completo, matriz_id: m.id, orden, origen_reporte_id: body.origen_reporte_id ?? null }, JSONB_LINEA);
    }
    if (controles) await sincronizarControles(t, linea.id, controles);
    await t.query('UPDATE matrices SET actualizado_en=now() WHERE id=$1', [m.id]);
    const cambios = lineaId ? diff(base, completo) : { peligro: completo.peligro_texto, nivel: completo.nivel_clave };
    await auditar(t, req.user, lineaId ? 'editar_linea' : 'crear_linea', 'iperc_linea', linea.id, { actividad: completo.actividad_texto, cambios }, m.id);
    return { id: linea.id, alertas: rev.alertas };
  });
}

matricesRouter.post('/:id/lineas', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  res.status(201).json(await guardarLinea(req, m, {}, req.body));
}));
matricesRouter.put('/:id/lineas/:lid', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const base = await one('SELECT * FROM iperc_lineas WHERE id=$1 AND matriz_id=$2', [pid(req.params.lid), m.id]);
  if (!base) throw err(404, 'Línea no encontrada');
  res.json(await guardarLinea(req, m, base, req.body, base.id));
}));
matricesRouter.delete('/:id/lineas/:lid', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const l = await one('SELECT id, actividad_texto, peligro_texto FROM iperc_lineas WHERE id=$1 AND matriz_id=$2', [pid(req.params.lid), m.id]);
  if (!l) throw err(404, 'Línea no encontrada');
  await tx(async (t) => {
    await t.query('DELETE FROM iperc_lineas WHERE id=$1', [l.id]);
    await auditar(t, req.user, 'borrar_linea', 'iperc_linea', l.id, { actividad: l.actividad_texto, peligro: l.peligro_texto }, m.id);
  });
  res.json({ ok: true });
}));
matricesRouter.post('/:id/lineas-revisadas', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const r = await query('UPDATE iperc_lineas SET copiada=FALSE WHERE matriz_id=$1 AND copiada RETURNING id', [m.id]);
  await auditar(null, req.user, 'marcar_revisadas', 'matriz', m.id, { lineas: r.length }, m.id);
  res.json({ revisadas: r.length });
}));

// ---------- Importar desde Excel (RF-14) ----------
matricesRouter.post('/:id/importar', memoria.single('archivo'), ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  if (!req.file) throw err(400, 'Adjunta un archivo .xlsx o .csv');
  const { filas, columnas } = await leerTabla(req.file.buffer, req.file.originalname);
  // Formato por área: «actividad» agrupa varias «tarea». Formato por índices: «proceso» y «actividad».
  const formato = formatoDe(configDe(m));
  const conTarea = formato === 'area' && columnas.includes('tarea');
  if (!conTarea && !columnas.includes('actividad')) throw err(400, 'Falta la columna obligatoria "tarea" (o "actividad")');
  if (!columnas.includes('peligro')) throw err(400, 'Falta la columna obligatoria "peligro"');
  const resumen = { importadas: 0, errores: [] };
  for (const f of filas) {
    try {
      const controles = [];
      for (const j of JERARQUIA) if (f[j.clave]) controles.push({ jerarquia: j.clave, descripcion: f[j.clave], existente: false });
      await guardarLinea(req, m, {}, {
        proceso_texto: conTarea ? f.actividad : f.proceso, maquinas_equipos: f.maquinas ?? f['maquinas equipos'], puesto_texto: f.puesto, requisito_legal: f['requisito legal'], actividad_texto: conTarea ? f.tarea : f.actividad, accion_mejora: f['accion de mejora'] ?? f['accion mejora'], peligro_texto: f.peligro, riesgo: f.riesgo, consecuencia: f.consecuencia,
        ...(f.a || f.b || f.c || f.d ? { indices: { A: f.a, B: f.b, C: f.c, D: f.d } } : {}),
        ...(f['a residual'] || f['b residual'] || f['c residual'] || f['d residual'] ? { indices_res: { A: f['a residual'], B: f['b residual'], C: f['c residual'], D: f['d residual'] } } : {}),
        expuestos: f.expuestos || null, controles_existentes: f['controles existentes'],
        prob_codigo: f.probabilidad, sev_codigo: f.severidad, prob_res_codigo: f['probabilidad residual'], sev_res_codigo: f['severidad residual'],
        justificacion: f.justificacion, rutinaria: aBool(f.rutinaria), controles, copiada: true,
      });
      resumen.importadas++;
    } catch (e) {
      resumen.errores.push({ fila: f._fila, error: e.extra?.errores?.[0] ?? e.message });
    }
  }
  await auditar(null, req.user, 'importar_lineas', 'matriz', m.id, { importadas: resumen.importadas, errores: resumen.errores.length }, m.id);
  res.json(resumen);
}));

// ---------- Flujo de estados (RF-10) ----------
async function problemasParaRevision(m) {
  const cfg = configDe(m);
  const problemas = [];
  const [parts, lineas] = await Promise.all([
    query('SELECT id FROM matriz_participantes WHERE matriz_id=$1', [m.id]),
    query(`SELECT l.*, COALESCE((SELECT json_agg(json_build_object('jerarquia', c.jerarquia, 'existente', c.existente)) FROM controles c WHERE c.linea_id=l.id), '[]'::json) AS controles
           FROM iperc_lineas l WHERE l.matriz_id=$1 ORDER BY l.orden, l.id`, [m.id]),
  ]);
  if (!parts.length) problemas.push('Registra al menos un integrante del equipo evaluador (pestaña Participantes)');
  if (!lineas.length) problemas.push('La matriz no tiene ninguna fila');
  lineas.forEach((l, i) => {
    const n = `Fila ${i + 1} («${l.actividad_texto}» – ${l.peligro_texto})`;
    if (!evaluar(cfg, l.prob_codigo, l.sev_codigo)) problemas.push(`${n}: falta evaluar probabilidad y severidad`);
    if (l.copiada) problemas.push(`${n}: fue copiada o importada y aún no se revisó`);
    const r = revisarLinea(cfg, l, l.controles);
    for (const e of r.errores) if (!e.startsWith('Falta probabilidad')) problemas.push(`${n}: ${e}`);
    for (const a of r.alertas) {
      if (a.codigo === 'alto_sin_control') problemas.push(`${n}: riesgo ${(a.nivel || 'alto').toLowerCase()} sin ningún control propuesto`);
      if (a.codigo === 'solo_epp_admin' && a.requiere_justificacion) problemas.push(`${n}: riesgo ${(a.nivel || 'alto').toLowerCase()} controlado solo con medidas administrativas o EPP; escribe la justificación`);
    }
  });
  return problemas;
}

matricesRouter.post('/:id/enviar', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id), { editar: true });
  const problemas = await problemasParaRevision(m);
  if (problemas.length) throw err(422, 'La matriz aún no está lista para revisión', { problemas });
  await tx(async (t) => {
    await t.query(`UPDATE matrices SET estado='en_revision', observaciones_revision=NULL, actualizado_en=now() WHERE id=$1`, [m.id]);
    await auditar(t, req.user, 'enviar_revision', 'matriz', m.id, { version: m.version }, m.id);
    for (const r of await responsablesSst(t)) {
      if (r.id !== req.user.id) await notificar(t, r.id, { tipo: 'matriz', titulo: 'Matriz IPERC pendiente de revisión', mensaje: `${m.codigo} v${m.version} – ${m.area_nombre}`, enlace: `#/matrices/${m.id}` });
    }
  });
  res.json({ estado: 'en_revision' });
}));

matricesRouter.post('/:id/rechazar', requerirRol('responsable_sst'), ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  if (m.estado !== 'en_revision') throw err(409, 'Solo se pueden devolver matrices en revisión');
  const obs = texto(req.body.observaciones, { req: true, nombre: 'observaciones', max: 1500 });
  await tx(async (t) => {
    await t.query(`UPDATE matrices SET estado='borrador', observaciones_revision=$1, revisado_por=$2, actualizado_en=now() WHERE id=$3`, [obs, req.user.id, m.id]);
    await auditar(t, req.user, 'devolver', 'matriz', m.id, { observaciones: obs }, m.id);
    await notificar(t, m.elaborado_por, { tipo: 'matriz', titulo: 'Tu matriz fue devuelta con observaciones', mensaje: `${m.codigo} v${m.version}: ${obs.slice(0, 120)}`, enlace: `#/matrices/${m.id}` });
  });
  res.json({ estado: 'borrador' });
}));

matricesRouter.post('/:id/aprobar', requerirRol('responsable_sst'), ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  if (m.estado !== 'en_revision') throw err(409, 'Solo se pueden aprobar matrices en revisión');
  if (m.elaborado_por === req.user.id) throw err(403, 'Quien elabora una matriz no puede aprobarla');
  const problemas = await problemasParaRevision(m);
  if (problemas.length) throw err(422, 'La matriz no cumple las reglas para aprobarse', { problemas });
  const cfgApp = await getConfig();
  const meses = Math.min(Number(req.body.vigencia_meses) || cfgApp.vigencia_meses, 12);
  const desde = fecha(req.body.vigente_desde) ?? hoy();
  const hasta = sumarMeses(desde, meses);
  const estado = desde <= hoy() ? 'vigente' : 'aprobada';
  const resultado = await tx(async (t) => {
    await t.query(
      `UPDATE matrices SET estado=$1, metodologia_snapshot=$2::jsonb, aprobado_por=$3, revisado_por=$3, fecha_aprobacion=$4,
         vigente_desde=$5, vigente_hasta=$6, requiere_revision=FALSE, motivo_revision=NULL, actualizado_en=now() WHERE id=$7`,
      [estado, JSON.stringify(m.metodologia_config), req.user.id, hoy(), desde, hasta, m.id]);
    if (estado === 'vigente') {
      await t.query(`UPDATE matrices SET estado='archivada', actualizado_en=now() WHERE grupo_id=$1 AND id<>$2 AND estado IN ('vigente','aprobada','vencida')`, [m.grupo_id, m.id]);
    }
    // Una acción por cada control propuesto (RF-17).
    const ctrls = await t.query(
      `SELECT c.id, c.jerarquia, c.descripcion, l.id AS linea_id, l.responsable_id, l.plazo, l.actividad_texto, l.peligro_texto
       FROM controles c JOIN iperc_lineas l ON l.id=c.linea_id
       WHERE l.matriz_id=$1 AND NOT c.existente AND NOT EXISTS (SELECT 1 FROM acciones a WHERE a.control_id=c.id) ORDER BY l.orden, c.id`, [m.id]);
    const jefe = await jefeDeArea(m.area_id, t);
    let creadas = 0;
    for (const c of ctrls) {
      const etiqueta = JERARQUIA.find((j) => j.clave === c.jerarquia).etiqueta;
      const resp = c.responsable_id ?? jefe ?? m.elaborado_por;
      const codigo = await nextCodigo(t, 'ACC', 'acciones');
      await ins(t, 'acciones', {
        codigo, origen: 'control', control_id: c.id, linea_id: c.linea_id, matriz_id: m.id, area_id: m.area_id,
        titulo: `${etiqueta}: ${c.descripcion}`.slice(0, 200), descripcion: `Peligro: ${c.peligro_texto}. Actividad: ${c.actividad_texto}. Matriz ${m.codigo} v${m.version}.`,
        responsable_id: resp, plazo: c.plazo ?? sumarDias(hoy(), cfgApp.plazo_accion_dias), creado_por: req.user.id,
      });
      await notificar(t, resp, { tipo: 'accion', titulo: 'Se te asignó una acción de control', mensaje: `${etiqueta}: ${c.descripcion.slice(0, 100)}`, enlace: '#/acciones' });
      creadas++;
    }
    await auditar(t, req.user, 'aprobar', 'matriz', m.id, { version: m.version, estado, vigente_desde: desde, vigente_hasta: hasta, acciones_creadas: creadas }, m.id);
    await notificar(t, m.elaborado_por, { tipo: 'matriz', titulo: 'Tu matriz fue aprobada', mensaje: `${m.codigo} v${m.version} vigente hasta ${fmtFecha(hasta)}`, enlace: `#/matrices/${m.id}` });
    return { estado, vigente_desde: desde, vigente_hasta: hasta, acciones_creadas: creadas };
  });
  res.json(resultado);
}));

matricesRouter.post('/:id/archivar', requerirRol('responsable_sst'), ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  if (!['vigente', 'vencida', 'aprobada'].includes(m.estado)) throw err(409, 'Solo se archivan versiones aprobadas');
  await tx(async (t) => {
    await t.query(`UPDATE matrices SET estado='archivada', actualizado_en=now() WHERE id=$1`, [m.id]);
    await auditar(t, req.user, 'archivar', 'matriz', m.id, { version: m.version }, m.id);
  });
  res.json({ estado: 'archivada' });
}));

// Nueva versión a partir de una aprobada (RF-09): la anterior sigue vigente hasta aprobar la nueva.
matricesRouter.post('/:id/nueva-version', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  const ctx = await getCtx(req);
  if (!ctx.editaArea(m.area_id)) throw err(403, 'No puedes crear versiones de esta matriz');
  if (!['vigente', 'vencida', 'aprobada'].includes(m.estado)) throw err(409, 'Solo se crean versiones a partir de una matriz aprobada');
  if (await one(`SELECT 1 FROM matrices WHERE grupo_id=$1 AND estado IN ('borrador','en_revision')`, [m.grupo_id])) throw err(409, 'Ya existe una versión en elaboración o revisión');
  const motivo = texto(req.body.motivo, { req: true, nombre: 'motivo de la nueva versión', max: 500 });
  const nueva = await tx(async (t) => {
    const v = (await t.query('SELECT MAX(version)+1 AS v FROM matrices WHERE grupo_id=$1', [m.grupo_id]))[0].v;
    const nm = await ins(t, 'matrices', {
      codigo: m.codigo, grupo_id: m.grupo_id, version: v, titulo: m.titulo, area_id: m.area_id, proceso_id: m.proceso_id,
      metodologia_id: m.metodologia_id, puesto_trabajo: m.puesto_trabajo, centro_trabajo: m.centro_trabajo, estado: 'borrador', elaborado_por: req.user.id, fecha_identificacion: hoy(), motivo_version: motivo,
    });
    const cfg = configDe(m);
    const ps = await t.query('SELECT nombre, cargo, tipo FROM matriz_participantes WHERE matriz_id=$1', [m.id]);
    for (const p of ps) await ins(t, 'matriz_participantes', { ...p, matriz_id: nm.id });
    const lineas = await t.query('SELECT * FROM iperc_lineas WHERE matriz_id=$1 ORDER BY orden, id', [m.id]);
    for (const l of lineas) {
      const { id: lid, matriz_id, ...resto } = l;
      const nl = await ins(t, 'iperc_lineas', { ...resto, ...camposCalculados(cfg, l), matriz_id: nm.id, copiada: false }, JSONB_LINEA);
      const cs = await t.query('SELECT jerarquia, descripcion, existente FROM controles WHERE linea_id=$1 ORDER BY id', [lid]);
      // Los controles propuestos de la versión anterior pasan como existentes solo si su acción se cerró.
      for (const c of cs) {
        const cerrada = await t.query(`SELECT 1 FROM acciones a JOIN controles x ON x.id=a.control_id WHERE x.linea_id=$1 AND x.jerarquia=$2 AND x.descripcion=$3 AND a.estado='cerrada' LIMIT 1`, [lid, c.jerarquia, c.descripcion]);
        await ins(t, 'controles', { ...c, existente: c.existente || cerrada.length > 0, linea_id: nl.id });
      }
    }
    await auditar(t, req.user, 'nueva_version', 'matriz', nm.id, { desde_version: m.version, version: v, motivo }, nm.id);
    return nm;
  });
  res.status(201).json({ id: nueva.id, version: nueva.version });
}));

// ---------- Historial y comentarios ----------
matricesRouter.get('/:id/historial', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  const versiones = await query(
    `SELECT m.id, m.version, m.estado, m.motivo_version, m.vigente_desde, m.vigente_hasta, m.fecha_aprobacion, ue.nombre AS elaborado_nombre, ua.nombre AS aprobado_nombre
     FROM matrices m LEFT JOIN usuarios ue ON ue.id=m.elaborado_por LEFT JOIN usuarios ua ON ua.id=m.aprobado_por
     WHERE m.grupo_id=$1 ORDER BY m.version DESC`, [m.grupo_id]);
  const ids = (await query('SELECT id FROM matrices WHERE grupo_id=$1', [m.grupo_id])).map((r) => r.id);
  const eventos = await query(
    `SELECT a.id, a.fecha, a.usuario_nombre, a.accion, a.entidad, a.detalle, a.matriz_id,
            (SELECT version FROM matrices x WHERE x.id=a.matriz_id) AS version
     FROM auditoria a WHERE a.matriz_id = ANY($1::int[]) ORDER BY a.id DESC LIMIT 500`, [ids]);
  res.json({ versiones, eventos });
}));

matricesRouter.get('/:id/comentarios', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  const ctx = await getCtx(req);
  if (!(ctx.resp || ctx.comite || ctx.areas.has(m.area_id) || m.elaborado_por === req.user.id)) return res.json([]);
  res.json(await query(`SELECT c.id, c.texto, c.creado_en, u.nombre AS usuario_nombre FROM comentarios c JOIN usuarios u ON u.id=c.usuario_id
    WHERE c.entidad='matriz' AND c.entidad_id=$1 ORDER BY c.id`, [m.id]));
}));
matricesRouter.post('/:id/comentarios', ah(async (req, res) => {
  const m = await cargar(req, pid(req.params.id));
  const p = await permisosDe(req, m);
  if (!p.comentar) throw err(403, 'No puedes comentar en esta matriz');
  const txt = texto(req.body.texto, { req: true, nombre: 'comentario', max: 1500 });
  const r = await one(`INSERT INTO comentarios (entidad, entidad_id, usuario_id, texto) VALUES ('matriz',$1,$2,$3) RETURNING id`, [m.id, req.user.id, txt]);
  await auditar(null, req.user, 'comentar', 'matriz', m.id, { texto: txt.slice(0, 200) }, m.id);
  const destinos = new Set([m.elaborado_por, ...(await responsablesSst()).map((x) => x.id)]);
  destinos.delete(req.user.id);
  for (const d of destinos) await notificar({ query }, d, { tipo: 'matriz', titulo: `Nuevo comentario en ${m.codigo}`, mensaje: txt.slice(0, 120), enlace: `#/matrices/${m.id}` });
  res.status(201).json({ id: r.id });
}));

// ---------- Exportación (RF-11, RNF-11) ----------
async function datosExport(req) {
  const m = await cargar(req, pid(req.params.id));
  const datos = await cargarCompleta(m.id);
  const cfg = await getConfig();
  return { ...datos, institucion: cfg.institucion, sigla: cfg.sigla, responsable_sst: cfg.responsable_sst_nombre || '' };
}
const nombreArchivo = (m, ext) => `${m.codigo}_v${m.version}.${ext}`;

matricesRouter.get('/:id/export.pdf', ah(async (req, res) => {
  const d = await datosExport(req);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo(d.matriz, 'pdf')}"`);
  await auditar(null, req.user, 'exportar_pdf', 'matriz', d.matriz.id, { version: d.matriz.version }, d.matriz.id);
  exportarPdf(d, res);
}));
matricesRouter.get('/:id/export.xlsx', ah(async (req, res) => {
  const d = await datosExport(req);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo(d.matriz, 'xlsx')}"`);
  await auditar(null, req.user, 'exportar_excel', 'matriz', d.matriz.id, { version: d.matriz.version }, d.matriz.id);
  await exportarExcel(d, res);
  res.end();
}));
