// Datos iniciales. Se ejecuta solo cuando la base está vacía.
//   npm run seed            -> carga lo que falte en una base vacía
//   npm run reset           -> BORRA todo y vuelve a cargar los datos
// Variables: SEED_DATOS=0 omite los usuarios y matrices iniciales de muestra; ADMIN_PASSWORD fija la contraseña del administrador.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { initDb, query, one, tx, closeDb, aplicarSchema, motor, DATA_DIR } from './db.js';
import { configMatriz5x5, configProducto } from './risk.js';
import { camposCalculados } from './lineas.js';
import { hoy, sumarDias, sumarMeses, ins, notificar } from './util.js';

export const PASSWORD_DEMO = 'Unaj2026!';

const CATEGORIAS = ['Físicos', 'Químicos', 'Biológicos', 'Ergonómicos', 'Psicosociales', 'Naturales', 'Eléctricos', 'Mecánicos', 'Locativos', 'Tránsito', 'Incendio y explosión'];

// Consecuencias habituales (27 ítems).
const CONSECUENCIAS = [
  'Muerte múltiple', 'Muerte', 'Traumatismo encéfalo craneano grave', 'Traumatismo encéfalo craneano moderado', 'Traumatismo encéfalo craneano leve',
  'Traumatismos múltiples', 'Quemaduras', 'Amputaciones', 'Heridas punzantes', 'Heridas cortantes', 'Herida contusa', 'Lumbalgia', 'Silicosis',
  'Neumoconiosis', 'Intoxicaciones múltiples', 'Laceraciones', 'Irritación', 'Contusiones', 'Fracturas', 'Luxaciones', 'Infecciones', 'Paraplejia',
  'Poli contusiones', 'Intoxicación', 'Mordedura', 'Cuerpos extraños', 'Otros',
];

// [peligro, consecuencia típica, categoría]. Los 18 primeros salen de la diapositiva 22; los últimos, de los peligros documentados en Ayabacas.
const PELIGROS = [
  ['Postura antiergonómica', 'Posición / movimiento antiergonómico', 'Ergonómicos'],
  ['Movimiento repetitivo', 'Sobreesfuerzo', 'Ergonómicos'],
  ['Relaciones personales incompatibles', 'Estrés laboral', 'Psicosociales'],
  ['Trabajo rutinario', 'Cansancio / fatiga', 'Psicosociales'],
  ['Trabajo sin descanso', 'Cansancio / fatiga', 'Psicosociales'],
  ['Escaleras / gradas', 'Caída a distinto nivel', 'Locativos'],
  ['Desorden alimenticio', 'Contraer enfermedades gastrointestinales', 'Biológicos'],
  ['Trabajar fuera del límite laboral', 'Cansancio / fatiga', 'Psicosociales'],
  ['Falta de coordinación', 'Esfuerzo excesivo', 'Ergonómicos'],
  ['Persona reactiva', 'Comportamiento de riesgo', 'Psicosociales'],
  ['Falla de comunicación', 'Personal sin información', 'Psicosociales'],
  ['Tensión mental', 'Fatiga / cansancio', 'Psicosociales'],
  ['Acoso psicológico (mobbing)', 'Estrés laboral', 'Psicosociales'],
  ['Monotonía', 'Fatiga / cansancio', 'Psicosociales'],
  ['Hongos, bacterias, virus, etc.', 'Contraer enfermedades', 'Biológicos'],
  ['Lluvias torrenciales', 'Inundaciones', 'Naturales'],
  ['Movimientos telúricos', 'Aplastamiento', 'Naturales'],
  ['Radiaciones solares', 'Irritación de la piel, fatiga y quemaduras', 'Físicos'],
  ['Variaciones de corriente eléctrica', 'Descarga eléctrica, daño a equipos', 'Eléctricos'],
  ['Contacto con cloro y reactivos químicos', 'Intoxicación, quemaduras', 'Químicos'],
  ['Fuga de líquido a alta presión (bombas de 300 psi)', 'Heridas, traumatismos', 'Mecánicos'],
  ['Ingreso a espacios confinados', 'Intoxicación, asfixia', 'Físicos'],
  ['Frío intenso y vientos fuertes', 'Infecciones respiratorias, hipotermia', 'Naturales'],
];

const TIPOS_DANO = ['Persona', 'Propiedad o equipo', 'Proceso', 'Ambiente'];
// Lista inicial editable por el Responsable SST; conviene contrastarla con las categorías oficiales del Ministerio de Trabajo.
const FORMAS_ACCIDENTE = [
  'Caída de personas a nivel', 'Caída de personas a distinto nivel', 'Caída de objetos', 'Golpe por objetos', 'Golpe contra objetos', 'Atrapamiento',
  'Contacto con electricidad', 'Contacto con sustancias químicas', 'Exposición a temperaturas extremas', 'Incendio o explosión', 'Sobreesfuerzo',
  'Atropello o choque de vehículo', 'Proyección de partículas', 'Otros',
];

const PLANTILLAS = {
  'Laboratorio': ['laboratorio', [
    ['Extintor vigente, señalizado y de acceso libre', true], ['Salidas y rutas de evacuación despejadas y señalizadas', true],
    ['Ducha de emergencia y lavaojos operativos', true], ['Hojas de seguridad (SDS) disponibles para los reactivos', false],
    ['Reactivos etiquetados y almacenados según compatibilidad', true], ['Estudiantes y personal usan EPP (guantes, lentes, mandil)', false],
    ['Instalaciones eléctricas sin cables expuestos ni sobrecarga', true], ['Residuos peligrosos segregados y rotulados', false],
    ['Botiquín completo y con medicamentos vigentes', false], ['Protocolo de seguridad del laboratorio visible', false]]],
  'Taller': ['taller', [
    ['Máquinas con guardas de protección instaladas', true], ['Parada de emergencia accesible y operativa', true],
    ['Extintor vigente, señalizado y de acceso libre', true], ['Piso limpio, seco y sin obstáculos', false],
    ['Herramientas en buen estado y ordenadas', false], ['Personal usa EPP (lentes, guantes, calzado, protección auditiva)', false],
    ['Tableros eléctricos cerrados y señalizados', true], ['Procedimiento de bloqueo y etiquetado (LOTO) conocido', false],
    ['Rutas de evacuación despejadas', true], ['Botiquín disponible', false]]],
  'Oficina y aula': ['oficina', [
    ['Rutas de evacuación y salidas despejadas', true], ['Extintor vigente y señalizado', true], ['Cables ordenados, sin sobrecarga de tomacorrientes', true],
    ['Pisos y escaleras sin obstáculos ni desniveles sin señalizar', false], ['Mobiliario en buen estado y ergonómico', false],
    ['Iluminación y ventilación adecuadas', false], ['Zona de seguridad señalizada', false], ['Botiquín disponible', false]]],
  'Planta de tratamiento': ['planta', [
    ['Almacén de químicos ventilado, rotulado y con contención de derrames', true], ['Personal usa EPP para manejo de cloro y reactivos', true],
    ['Ducha de emergencia y lavaojos operativos', true], ['Bombas y tuberías de alta presión sin fugas, con válvulas de alivio', true],
    ['Espacios confinados con permiso de ingreso y medidor de gases', true], ['Tableros eléctricos protegidos, con diferenciales operativos', true],
    ['Señalización de peligros y rutas de evacuación visible', false], ['Extintores vigentes', false], ['Procedimientos operativos disponibles', false], ['Registro de capacitaciones al día', false]]],
};

export const NOMBRE_MATRIZ = 'Matriz de riesgo 5×5';
const NOMBRE_PRODUCTO = 'Matriz de riesgo por producto (P × S)';
const NOMBRE_PUESTO_ANTIGUO = 'Gravedad × Probabilidad por puesto de trabajo (3×3)';
export const NOMBRES_ANTIGUOS = { 'Matriz 5×5 (plantilla UNAJ)': NOMBRE_MATRIZ, 'Matriz 5×5 por área y tarea': NOMBRE_MATRIZ, 'R = P × S (umbral crítico 15)': NOMBRE_PRODUCTO, 'Producto R = P × S por área y tarea': NOMBRE_PRODUCTO };

/**
 * Bases creadas con versiones anteriores: agrega las metodologías que falten (sin activarlas, para no cambiar lo que ya se usa)
 * y renombra las antiguas. Devuelve los nombres de las metodologías agregadas.
 */
export async function asegurarMetodologias() {
  if (!(await one('SELECT 1 FROM metodologias LIMIT 1'))) return []; // base vacía: la carga inicial las crea
  for (const [antes, ahora] of Object.entries(NOMBRES_ANTIGUOS)) {
    if (!(await one('SELECT 1 FROM metodologias WHERE nombre=$1', [ahora]))) await query('UPDATE metodologias SET nombre=$1 WHERE nombre=$2', [ahora, antes]);
  }
  const agregadas = [];
  // La suma de índices ya no forma parte de la carga inicial: se elimina si ninguna matriz la usa.
  await query(`DELETE FROM metodologias WHERE tipo='suma' AND NOT activa AND NOT EXISTS (SELECT 1 FROM matrices WHERE matrices.metodologia_id=metodologias.id)`);
  await query(`UPDATE metodologias SET nombre=replace(nombre,' (formato EPS Moyobamba)','') WHERE nombre LIKE '%(formato EPS Moyobamba)'`);
  // Nombres de muestra de versiones anteriores sin la etiqueta «(demo)»
  await query(`UPDATE usuarios SET nombre=replace(nombre,' (demo)','') WHERE nombre LIKE '% (demo)'`);
  await query(`UPDATE matriz_participantes SET nombre=replace(nombre,' (demo)','') WHERE nombre LIKE '% (demo)'`);
  // La metodología G × P de la versión 3.2 ya no se usa: se elimina si ninguna matriz la tiene.
  await query(`DELETE FROM metodologias WHERE nombre=$1 AND NOT EXISTS (SELECT 1 FROM matrices WHERE matrices.metodologia_id=metodologias.id)`, [NOMBRE_PUESTO_ANTIGUO]);
  return agregadas;
}

async function hash(p) { return bcrypt.hash(p, 10); }

export async function sembrarBase() {
  await tx(async (t) => {
    await ins(t, 'metodologias', { nombre: NOMBRE_MATRIZ, tipo: 'matriz', activa: true, config: configMatriz5x5() }, ['config']);
    await ins(t, 'metodologias', { nombre: NOMBRE_PRODUCTO, tipo: 'producto', activa: false, config: configProducto() }, ['config']);

    const cat = {};
    for (const n of CATEGORIAS) cat[n] = (await ins(t, 'catalogos', { tipo: 'categoria_peligro', nombre: n })).id;
    for (const [n, c, k] of PELIGROS) await ins(t, 'catalogos', { tipo: 'peligro', nombre: n, descripcion: c, parent_id: cat[k] });
    for (const n of CONSECUENCIAS) await ins(t, 'catalogos', { tipo: 'consecuencia', nombre: n });
    for (const n of TIPOS_DANO) await ins(t, 'catalogos', { tipo: 'tipo_dano', nombre: n });
    for (const n of FORMAS_ACCIDENTE) await ins(t, 'catalogos', { tipo: 'forma_accidente', nombre: n });

    for (const [nombre, [tipo_area, items]] of Object.entries(PLANTILLAS)) {
      const p = await ins(t, 'checklist_plantillas', { nombre, tipo_area });
      let o = 1;
      for (const [texto, critico] of items) await ins(t, 'checklist_items', { plantilla_id: p.id, orden: o++, texto, critico });
    }

    const cap = await ins(t, 'sedes', { nombre: 'La Capilla', ciudad: 'Juliaca' });
    const aya = await ins(t, 'sedes', { nombre: 'Ayabacas', ciudad: 'San Miguel' });
    const fac = {};
    for (const n of ['Facultad de Ciencias de la Ingeniería', 'Facultad de Ingeniería de Procesos Industriales', 'Facultad de Gestión y Emprendimiento Empresarial']) {
      fac[n] = (await ins(t, 'areas', { sede_id: cap.id, nombre: n, tipo: 'facultad' })).id;
    }
    await ins(t, 'areas', { sede_id: cap.id, nombre: 'Oficina de Gestión de la Calidad', tipo: 'oficina' });
    await ins(t, 'areas', { sede_id: cap.id, nombre: 'Unidad de Servicios Generales', tipo: 'servicio' });
    await ins(t, 'areas', { sede_id: cap.id, nombre: 'Dirección de Bienestar Universitario', tipo: 'oficina' });
    const pi = fac['Facultad de Ingeniería de Procesos Industriales'];
    await ins(t, 'areas', { sede_id: cap.id, parent_id: pi, nombre: 'Laboratorio de Textil', tipo: 'laboratorio' });
    await ins(t, 'areas', { sede_id: cap.id, parent_id: pi, nombre: 'Laboratorio de Industrias Alimentarias', tipo: 'laboratorio' });
    await ins(t, 'areas', { sede_id: cap.id, nombre: 'Oficinas y aulas La Capilla', tipo: 'aula' });
    await ins(t, 'areas', { sede_id: aya.id, nombre: 'Planta de tratamiento de agua', tipo: 'planta' });
  });
}

export async function sembrarDemo() {
  const pw = await hash(PASSWORD_DEMO);
  const U = {};
  for (const [clave, nombre, cargo, email, roles] of [
    ['admin', 'Administrador', 'Administrador del sistema (TI)', 'admin@unaj.local', ['admin']],
    ['pres', 'Presidencia', 'Presidente de la Comisión Organizadora', 'presidente@unaj.local', ['autoridad']],
    ['resp', 'Responsable de SST', 'Responsable de SST / Calidad', 'responsable@unaj.local', ['responsable_sst']],
    ['planta', 'Jefe de planta Ayabacas', 'Jefe de la Planta de tratamiento de agua', 'jefe.planta@unaj.local', ['jefe_area']],
    ['textil', 'Jefe Lab. Textil', 'Jefe del Laboratorio de Textil', 'jefe.textil@unaj.local', ['jefe_area']],
    ['alim', 'Jefe Lab. Industrias Alimentarias', 'Jefe del Laboratorio de Industrias Alimentarias', 'jefe.alimentarias@unaj.local', ['jefe_area']],
    ['ofic', 'Jefe de Servicios Generales', 'Jefe de la Unidad de Servicios Generales', 'jefe.oficinas@unaj.local', ['jefe_area']],
    ['comite', 'Representante del Comité', 'Representante del Comité de SST', 'comite@unaj.local', ['comite']],
    ['est', 'Integrante de la comunidad', null, 'estudiante@unaj.local', ['usuario']],
  ]) U[clave] = (await ins({ query }, 'usuarios', { nombre, cargo, email, password_hash: pw, roles }, ['roles'])).id;

  const area = async (n) => (await one('SELECT id FROM areas WHERE nombre=$1', [n])).id;
  const A = { planta: await area('Planta de tratamiento de agua'), textil: await area('Laboratorio de Textil'), alim: await area('Laboratorio de Industrias Alimentarias'), ofic: await area('Oficinas y aulas La Capilla') };
  await query('UPDATE areas SET jefe_id=$1 WHERE id=$2', [U.planta, A.planta]);
  await query('UPDATE areas SET jefe_id=$1 WHERE id=$2', [U.textil, A.textil]);
  await query('UPDATE areas SET jefe_id=$1 WHERE id=$2', [U.alim, A.alim]);
  await query('UPDATE areas SET jefe_id=$1 WHERE id=$2', [U.ofic, A.ofic]);

  const procesos = {
    [A.planta]: { 'Captación y bombeo': [['Operar bombas de alta presión', true], ['Ingresar a cámaras de bombeo (espacio confinado)', false]],
      'Tratamiento químico': [['Preparar solución de cloro', true]], 'Mantenimiento eléctrico': [['Revisar tableros eléctricos', true]] },
    [A.textil]: { 'Hilado': [['Operar máquina de hilar', true]], 'Tintorería': [['Preparar baño de tintura', true]] },
    [A.alim]: { 'Procesamiento': [['Operar marmita y equipos de calor', true]] },
    [A.ofic]: { 'Gestión administrativa': [['Trabajo administrativo en oficina', true]], 'Desplazamiento en el campus': [['Circulación peatonal', true]] },
  };
  for (const [aid, ps] of Object.entries(procesos)) {
    for (const [pn, acts] of Object.entries(ps)) {
      const p = await ins({ query }, 'procesos', { area_id: Number(aid), nombre: pn });
      for (const [an, rut] of acts) await ins({ query }, 'actividades', { proceso_id: p.id, nombre: an, rutinaria: rut });
    }
  }

  const metU = await one(`SELECT id, config FROM metodologias WHERE tipo='matriz'`);
  const cfg = metU.config;
  const h = hoy();
  const LEY = 'Ley N.º 29783 / D.S. N.º 005-2012-TR';
  const nombreCat = async (n) => (await one('SELECT id FROM catalogos WHERE nombre=$1', [n]))?.id ?? null;

  // Crea una matriz con sus participantes, filas y controles. Devuelve la matriz y sus filas (con controles).
  async function crearMatriz({ n, titulo, area, elab, puesto, centro, partic = [], lineas = [], ...resto }) {
    const m = await ins({ query }, 'matrices', {
      codigo: `IPERC-${h.slice(0, 4)}-${String(n).padStart(3, '0')}`, grupo_id: n, version: 1, titulo, area_id: area, metodologia_id: metU.id, puesto_trabajo: puesto, centro_trabajo: centro,
      elaborado_por: elab, fecha_identificacion: sumarDias(h, -12), ...resto,
    }, ['metodologia_snapshot']);
    for (const [nombre, cargo, tipo] of partic) await ins({ query }, 'matriz_participantes', { matriz_id: m.id, nombre, cargo, tipo });
    const filas = [];
    let orden = 1;
    for (const l of lineas) {
      const base = {
        matriz_id: m.id, orden: orden++, proceso_texto: l.proceso, puesto_texto: l.puesto, actividad_texto: l.tarea, maquinas_equipos: l.maquinas || null, rutinaria: l.rutinaria !== false,
        categoria_id: await nombreCat(l.cat), peligro_id: await nombreCat(l.peligro), peligro_texto: l.peligro, riesgo: l.riesgo, consecuencia_id: await nombreCat(l.consecuencia), consecuencia: l.consecuencia || null,
        requisito_legal: LEY, tipos_dano: ['Persona'], expuestos: l.exp ?? null, controles_existentes: l.existentes || null,
        prob_codigo: l.p, sev_codigo: l.s, prob_res_codigo: l.pr ?? null, sev_res_codigo: l.sr ?? null, accion_mejora: l.mejora || null,
        responsable_id: l.resp || null, plazo: l.plazo ? sumarDias(h, l.plazo) : null,
      };
      const linea = await ins({ query }, 'iperc_lineas', { ...base, ...camposCalculados(cfg, base) }, ['tipos_dano', 'indices', 'indices_res']);
      const controles = [];
      for (const [j, dsc] of l.ctrl || []) controles.push(await ins({ query }, 'controles', { linea_id: linea.id, jerarquia: j, descripcion: dsc, existente: false }));
      filas.push({ linea, controles, j: (l.ctrl || []) });
    }
    await query(`INSERT INTO auditoria (usuario_nombre, accion, entidad, entidad_id, matriz_id, detalle) VALUES ('Sistema', 'datos_iniciales', 'matriz', $1, $1, '{"nota":"Documento de ejemplo"}'::jsonb)`, [m.id]);
    return { m, filas };
  }
  const comentar = (matriz, usuario, texto) => ins({ query }, 'comentarios', { entidad: 'matriz', entidad_id: matriz.id, usuario_id: usuario, texto });
  const avisar = (usuario, clave, titulo, mensaje, enlace) => notificar({ query }, usuario, { tipo: 'sistema', titulo, mensaje, enlace, clave });

  // ---- 1. Vigente (la ven todos): planta de tratamiento, con acciones asignadas al jefe de planta ----
  const vig = await crearMatriz({
    n: 1, titulo: 'IPERC – Planta de tratamiento de agua (Ayabacas)', area: A.planta, elab: U.planta, puesto: 'Operadores y técnicos de la planta', centro: 'Planta de tratamiento de agua – Ayabacas',
    estado: 'vigente', metodologia_snapshot: cfg, revisado_por: U.resp, aprobado_por: U.resp, fecha_aprobacion: sumarDias(h, -10), vigente_desde: sumarDias(h, -10), vigente_hasta: sumarMeses(sumarDias(h, -10), 12),
    partic: [['Operador de planta', 'Operario', 'trabajador'], ['Técnico de mantenimiento', 'Técnico', 'trabajador'], ['Representante del Comité', 'Comité SST', 'comite']],
    lineas: [
      { proceso: 'Captación y bombeo', tarea: 'Operar bombas de alta presión', puesto: 'Operador de planta', maquinas: 'Bombas de alta presión', peligro: 'Fuga de líquido a alta presión (bombas de 300 psi)', cat: 'Mecánicos', riesgo: 'Impacto e inyección de fluido a presión', consecuencia: 'Traumatismos múltiples', exp: 3,
        existentes: 'Inspección visual semanal', p: 'B', s: '3', pr: 'D', sr: '4', ctrl: [['ingenieria', 'Instalar válvulas de alivio y guardas en tuberías de alta presión'], ['administrativo', 'Procedimiento de bloqueo y etiquetado (LOTO)'], ['epp', 'Protector facial y guantes']], resp: U.planta, plazo: 20 },
      { proceso: 'Tratamiento químico', tarea: 'Preparar solución de cloro', puesto: 'Operador de planta', maquinas: 'Tanque y dosificador de cloro', peligro: 'Contacto con cloro y reactivos químicos', cat: 'Químicos', riesgo: 'Inhalación y contacto con la piel', consecuencia: 'Intoxicaciones múltiples', exp: 2,
        existentes: 'Hojas de seguridad (SDS) en el área', p: 'C', s: '3', pr: 'E', sr: '4', ctrl: [['sustitucion', 'Evaluar dosificación automática en lugar de preparación manual'], ['epp', 'Respirador con filtro, guantes y lentes']], resp: U.planta, plazo: 20 },
      { proceso: 'Captación y bombeo', tarea: 'Ingresar a cámaras de bombeo (espacio confinado)', rutinaria: false, puesto: 'Operador de planta', maquinas: 'Medidor de gases', peligro: 'Ingreso a espacios confinados', cat: 'Físicos', riesgo: 'Atmósfera deficiente de oxígeno o tóxica', consecuencia: 'Muerte', exp: 2,
        p: 'C', s: '1', pr: 'E', sr: '1', ctrl: [['eliminacion', 'Inspeccionar la cámara con sensor desde el exterior'], ['ingenieria', 'Ventilación forzada y medidor de gases'], ['administrativo', 'Permiso de trabajo en espacio confinado']], resp: U.planta, plazo: 20 },
    ],
  });
  let k = 1;
  for (const f of vig.filas) {
    for (const [i, c] of f.controles.entries()) {
      const [j, dsc] = f.j[i];
      const etiqueta = { eliminacion: 'Eliminación', sustitucion: 'Sustitución', ingenieria: 'Controles de ingeniería', administrativo: 'Controles administrativos', epp: 'EPP' }[j];
      await ins({ query }, 'acciones', {
        codigo: `ACC-${h.slice(0, 4)}-${String(k).padStart(4, '0')}`, origen: 'control', control_id: c.id, linea_id: f.linea.id, matriz_id: vig.m.id, area_id: A.planta,
        titulo: `${etiqueta}: ${dsc}`.slice(0, 200), descripcion: `Peligro: ${f.linea.peligro_texto}. Matriz ${vig.m.codigo} v1.`, responsable_id: U.planta,
        plazo: k === 3 ? sumarDias(h, -4) : sumarDias(h, 10 + k * 3), estado: k === 2 ? 'en_proceso' : 'pendiente', creado_por: U.resp,
      });
      k++;
    }
  }
  await comentar(vig.m, U.comite, 'Revisé la matriz en la reunión del comité. Pido priorizar el control de espacios confinados antes de la próxima temporada.');

  // ---- 2. En revisión (espera al Responsable de SST): laboratorio de alimentos ----
  const rev = await crearMatriz({
    n: 2, titulo: 'IPERC – Laboratorio de Industrias Alimentarias', area: A.alim, elab: U.alim, puesto: 'Técnicos del laboratorio', centro: 'Sede La Capilla – Juliaca',
    estado: 'en_revision', partic: [['Jefe Lab. Industrias Alimentarias', 'Jefe del Laboratorio de Industrias Alimentarias', 'jefe'], ['Técnico de laboratorio', 'Técnico', 'trabajador']],
    lineas: [
      { proceso: 'Procesamiento', tarea: 'Operar marmita y equipos de calor', puesto: 'Técnico de laboratorio', maquinas: 'Marmita', peligro: 'Superficies calientes', cat: 'Físicos', riesgo: 'Quemaduras', consecuencia: 'Quemaduras', exp: 4,
        p: 'C', s: '3', pr: 'E', sr: '3', ctrl: [['ingenieria', 'Aislamiento térmico de las superficies'], ['administrativo', 'Señalización de superficie caliente'], ['epp', 'Guantes térmicos']], resp: U.alim, plazo: 30 },
      { proceso: 'Procesamiento', tarea: 'Limpieza de equipos', puesto: 'Técnico de laboratorio', peligro: 'Pisos resbalosos', cat: 'Mecánicos', riesgo: 'Caída de persona al mismo nivel', consecuencia: 'Contusiones', exp: 4,
        p: 'B', s: '4', pr: 'D', sr: '5', ctrl: [['ingenieria', 'Piso antideslizante en la zona de lavado'], ['administrativo', 'Señalización de piso mojado']], resp: U.alim, plazo: 30 },
    ],
  });

  // ---- 3. Devuelta con observaciones: laboratorio de textil ----
  const dev = await crearMatriz({
    n: 3, titulo: 'IPERC – Laboratorio de Textil', area: A.textil, elab: U.textil, puesto: 'Operarios del laboratorio', centro: 'Laboratorio de Textil – La Capilla',
    estado: 'borrador', revisado_por: U.resp, observaciones_revision: 'Falta un control de ingeniería para el atrapamiento en la máquina de hilar y no hay participantes del Comité. Corrige y vuelve a enviar.',
    partic: [['Jefe Lab. Textil', 'Jefe del Laboratorio de Textil', 'jefe']],
    lineas: [
      { proceso: 'Hilado', tarea: 'Operar máquina de hilar', puesto: 'Operario', maquinas: 'Máquina de hilar', peligro: 'Partes móviles sin protección', cat: 'Mecánicos', riesgo: 'Atrapamiento', consecuencia: 'Amputaciones', exp: 3, p: 'C', s: '1', pr: 'D', sr: '1' },
      { proceso: 'Tintorería', tarea: 'Preparar baño de tintura', puesto: 'Operario', maquinas: 'Olla de tintura', peligro: 'Salpicadura de colorantes y líquidos calientes', cat: 'Químicos', riesgo: 'Quemadura química', consecuencia: 'Quemaduras', exp: 3,
        p: 'B', s: '3', pr: 'D', sr: '4', ctrl: [['administrativo', 'Procedimiento de preparación con hoja de seguridad'], ['epp', 'Delantal, guantes y careta']], resp: U.textil, plazo: 30 },
    ],
  });
  await comentar(dev.m, U.resp, 'Revisa la observación: el atrapamiento en la máquina de hilar es un riesgo alto y necesita un control propuesto.');

  // ---- 4. Borrador nuevo: oficinas y aulas (falta el equipo evaluador y enviar a revisión) ----
  const bor = await crearMatriz({
    n: 4, titulo: 'IPERC – Oficinas y aulas La Capilla', area: A.ofic, elab: U.ofic, puesto: 'Personal administrativo y docente', centro: 'Sede La Capilla – Juliaca',
    lineas: [
      { proceso: 'Trabajo de oficina', tarea: 'Digitación y revisión de documentos', puesto: 'Personal administrativo', maquinas: 'Computadora', peligro: 'Postura prolongada sentado', cat: 'Ergonómicos', riesgo: 'Trastornos musculoesqueléticos', consecuencia: 'Lumbalgia', exp: 25,
        existentes: 'Sillas con regulación de altura', p: 'B', s: '3', pr: 'D', sr: '4', ctrl: [['ingenieria', 'Escritorios y sillas ergonómicos'], ['administrativo', 'Pausas activas cada 2 horas'], ['epp', 'Reposapiés y apoyamuñecas']], resp: U.ofic, plazo: 25 },
      { proceso: 'Desplazamiento', tarea: 'Circulación por pasillos y escaleras', puesto: 'Todo el personal', peligro: 'Pisos resbalosos', cat: 'Mecánicos', riesgo: 'Caída de persona al mismo nivel', consecuencia: 'Fracturas', exp: 300,
        p: 'B', s: '3', pr: 'D', sr: '3', ctrl: [['ingenieria', 'Cinta antideslizante en escaleras y rampas'], ['administrativo', 'Señalización de piso mojado durante la limpieza']], resp: U.ofic, plazo: 15 },
      { proceso: 'Uso de equipos', tarea: 'Conexión de equipos de oficina', puesto: 'Personal administrativo', maquinas: 'Tomacorrientes y extensiones', peligro: 'Cables eléctricos expuestos', cat: 'Eléctricos', riesgo: 'Choque eléctrico, cortocircuito e incendio', consecuencia: 'Quemaduras', exp: 25,
        p: 'C', s: '2', pr: 'E', sr: '2', ctrl: [['ingenieria', 'Canaletas y protección de cables'], ['administrativo', 'Inspección mensual de instalaciones eléctricas']], resp: U.ofic, plazo: 18 },
      { proceso: 'Aulas', tarea: 'Dictado de clases con proyector', puesto: 'Docentes', maquinas: 'Proyector y pizarra', peligro: 'Iluminación deficiente', cat: 'Físicos', riesgo: 'Fatiga visual', consecuencia: 'Irritación', exp: 40,
        p: 'C', s: '4', pr: 'E', sr: '4', ctrl: [['ingenieria', 'Reemplazo de luminarias y cortinas regulables'], ['epp', 'Lentes con filtro para uso prolongado de pantallas']], resp: U.ofic, plazo: 40 },
    ],
  });

  // ---- Reportes de la comunidad ----
  const sede = async (n) => (await one('SELECT id FROM sedes WHERE nombre=$1', [n])).id;
  await ins({ query }, 'reportes', {
    codigo: `REP-${h.slice(0, 4)}-0001-K7Q2`, tipo: 'peligro', sede_id: await sede('Ayabacas'), area_id: A.planta, lugar: 'Frente a la sala de bombas',
    descripcion: 'Charco de agua permanente en el piso frente a la sala de bombas; el suelo resbala cuando hay helada.', gravedad: 'leve', reportado_por: U.est, estado: 'nuevo',
  });
  await ins({ query }, 'reportes', {
    codigo: `REP-${h.slice(0, 4)}-0002-M4T8`, tipo: 'casi_accidente', sede_id: await sede('La Capilla'), area_id: A.alim, lugar: 'Zona de lavado', descripcion: 'Casi me resbalo al entrar a la zona de lavado: el piso estaba mojado y sin señal.',
    gravedad: 'moderada', anonimo: true, estado: 'nuevo',
  });
  await ins({ query }, 'reportes', {
    codigo: `REP-${h.slice(0, 4)}-0003-P9W3`, tipo: 'peligro', sede_id: await sede('La Capilla'), area_id: A.ofic, lugar: 'Pasillo del segundo piso', descripcion: 'Cable de extensión cruzando el pasillo frente a la oficina de Servicios Generales.',
    gravedad: 'leve', reportado_por: U.est, estado: 'aceptado', revisado_por: U.resp, comentario_revision: 'Aceptado. Se incluirá en la próxima actualización de la matriz del área.',
  });

  // ---- Avisos para cada usuario (el punto de partida de su flujo) ----
  await avisar(U.resp, 'ej-rev', 'Matriz esperando tu revisión', `${rev.m.codigo} · ${rev.m.titulo}`, `#/matrices/${rev.m.id}`);
  await avisar(U.resp, 'ej-rep', 'Hay reportes nuevos por revisar', 'Un reporte de peligro y un casi accidente anónimo.', '#/reportes');
  await avisar(U.textil, 'ej-dev', 'Tu matriz fue devuelta con observaciones', dev.m.titulo, `#/matrices/${dev.m.id}`);
  await avisar(U.alim, 'ej-env', 'Tu matriz está en revisión', 'El Responsable de SST la aprobará o la devolverá con observaciones.', `#/matrices/${rev.m.id}`);
  await avisar(U.planta, 'ej-acc', 'Tienes acciones asignadas', 'La matriz vigente de la planta generó acciones para ti; una está vencida.', '#/acciones');
  await avisar(U.ofic, 'ej-bor', 'Tu matriz está en borrador', 'Registra el equipo evaluador y envíala a revisión.', `#/matrices/${bor.m.id}`);
  await avisar(U.est, 'ej-rep2', 'Tu reporte fue aceptado', 'Tu reporte del cable en el pasillo fue aceptado por el Responsable de SST.', '#/seguimiento');
  await avisar(U.comite, 'ej-com', 'Matriz vigente para consulta', vig.m.titulo, `#/matrices/${vig.m.id}`);
  await avisar(U.pres, 'ej-pre', 'Resumen de seguridad y salud en el trabajo', 'Consulta los indicadores y la matriz vigente.', '#/indicadores');

  const anio = Number(h.slice(0, 4));
  for (const [i, meta] of [['acciones_a_tiempo', 80], ['max_incidentes', 5], ['inspecciones', 2], ['matrices_aprobadas', 1]]) {
    for (const q of [1, 2, 3, 4]) await query('INSERT INTO objetivos (anio, trimestre, indicador, meta) VALUES ($1,$2,$3,$4)', [anio, q, i, meta]);
  }
}

export async function sembrarAdminProduccion() {
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  await ins({ query }, 'usuarios', { nombre: 'Administrador', email: process.env.ADMIN_EMAIL || 'admin@unaj.local', password_hash: await hash(pass), roles: ['admin', 'responsable_sst'] }, ['roles']);
  if (!process.env.ADMIN_PASSWORD) console.log(`\n  Contraseña inicial del administrador (guárdala, no se vuelve a mostrar): ${pass}\n`);
}

const marcarMuestra = () => query(`INSERT INTO configuracion (clave, valor) VALUES ('muestra_v35', 'true'::jsonb) ON CONFLICT (clave) DO NOTHING`);

export async function sembrarSiVacia() {
  const n = (await one('SELECT COUNT(*)::int AS n FROM usuarios')).n;
  if (n > 0) return false;
  await sembrarBase();
  if ((process.env.SEED_DATOS ?? process.env.SEED_DEMO) === '0') await sembrarAdminProduccion();
  else { await sembrarDemo(); await marcarMuestra(); }
  return true;
}

const CORREOS_MUESTRA = ['admin', 'presidente', 'responsable', 'jefe.planta', 'jefe.textil', 'jefe.alimentarias', 'jefe.oficinas', 'comite', 'estudiante'].map((x) => `${x}@unaj.local`);

/**
 * Bases con los datos de muestra de versiones anteriores (matrices y nombres «demo» antiguos): se reemplazan por el flujo de ejemplo
 * actual. Solo ocurre si TODO lo que hay en la base viene de la carga inicial (únicamente cuentas de muestra, matrices hechas por ellas)
 * y todavía no se cargó el flujo de ejemplo nuevo. Antes de reemplazar se guarda una copia de la base en data/. Devuelve true si reemplazó.
 */
export async function renovarMuestraAntigua() {
  if ((process.env.SEED_DATOS ?? process.env.SEED_DEMO) === '0') return false;
  if (await one(`SELECT 1 FROM configuracion WHERE clave='muestra_v35'`)) return false;
  if (!(await one('SELECT 1 FROM usuarios WHERE email=$1', ['admin@unaj.local']))) return false; // no es una base de muestra
  const ajenos = await one(`SELECT COUNT(*)::int AS n FROM usuarios WHERE NOT (email = ANY($1) OR nombre LIKE '%(demo)')`, [CORREOS_MUESTRA]);
  const matAjenas = await one(`SELECT COUNT(*)::int AS n FROM matrices m LEFT JOIN usuarios u ON u.id = m.elaborado_por WHERE u.id IS NULL OR NOT (u.email = ANY($1) OR u.nombre LIKE '%(demo)')`, [CORREOS_MUESTRA]);
  if (ajenos.n || matAjenas.n) { await marcarMuestra(); return false; } // ya se usa con datos propios: no se toca
  if (motor !== 'pglite') { console.log('  Aviso: la base tiene datos de muestra antiguos. Vacía la base y reinicia para cargar el flujo de ejemplo nuevo.'); return false; }
  const pg = path.join(DATA_DIR, 'pgdata');
  if (fs.existsSync(pg)) {
    const copia = path.join(DATA_DIR, `respaldo_antes_v3.5_${new Date().toISOString().slice(0, 10)}`);
    if (!fs.existsSync(copia)) fs.cpSync(pg, path.join(copia, 'pgdata'), { recursive: true });
  }
  await query('DROP SCHEMA public CASCADE');
  await query('CREATE SCHEMA public');
  await aplicarSchema();
  fs.rmSync(path.join(DATA_DIR, 'uploads'), { recursive: true, force: true });
  await sembrarBase();
  await sembrarDemo();
  await marcarMuestra();
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--reset')) {
    fs.rmSync(path.join(DATA_DIR, 'pgdata'), { recursive: true, force: true });
    fs.rmSync(path.join(DATA_DIR, 'uploads'), { recursive: true, force: true });
    console.log('Datos anteriores borrados.');
  }
  await initDb();
  console.log((await sembrarSiVacia()) ? 'Datos iniciales cargados.' : 'La base ya tiene datos; no se cambió nada. Usa «npm run reset» para empezar de cero.');
  await closeDb();
}
