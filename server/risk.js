// Motor de evaluación de riesgos. Funciones puras, sin acceso a base de datos.

export const JERARQUIA = [
  { clave: 'eliminacion', etiqueta: 'Eliminación', nivel: 1, efectivo: true },
  { clave: 'sustitucion', etiqueta: 'Sustitución', nivel: 2, efectivo: true },
  { clave: 'ingenieria', etiqueta: 'Controles de ingeniería', nivel: 3, efectivo: true },
  { clave: 'administrativo', etiqueta: 'Controles administrativos', nivel: 4, efectivo: false },
  { clave: 'epp', etiqueta: 'EPP', nivel: 5, efectivo: false },
];

const PROB = [
  { codigo: 'A', etiqueta: 'Común', valor: 5 },
  { codigo: 'B', etiqueta: 'Ha sucedido', valor: 4 },
  { codigo: 'C', etiqueta: 'Podría suceder', valor: 3 },
  { codigo: 'D', etiqueta: 'Raro que suceda', valor: 2 },
  { codigo: 'E', etiqueta: 'Prácticamente imposible que suceda', valor: 1 },
];
const SEV = [
  { codigo: '1', etiqueta: 'Catastrófico', valor: 5 },
  { codigo: '2', etiqueta: 'Mortalidad', valor: 4 },
  { codigo: '3', etiqueta: 'Permanente', valor: 3 },
  { codigo: '4', etiqueta: 'Temporal', valor: 2 },
  { codigo: '5', etiqueta: 'Menor', valor: 1 },
];

// Matriz 5×5 (fila = severidad, columna = probabilidad A..E).
// Valor = número de prioridad (1 = más urgente).
const NUMEROS = {
  1: [1, 2, 4, 7, 11],
  2: [3, 5, 8, 12, 16],
  3: [6, 9, 13, 17, 20],
  4: [10, 14, 18, 21, 23],
  5: [15, 19, 22, 24, 25],
};
const NIVEL_POR_NUMERO = (n) => (n <= 8 ? 'ALTO' : n <= 15 || n === 19 ? 'MEDIO' : 'BAJO');

export function configMatriz5x5() {
  const celdas = {};
  for (const [s, fila] of Object.entries(NUMEROS)) {
    fila.forEach((numero, i) => {
      celdas[`${'ABCDE'[i]}${s}`] = { numero, nivel: NIVEL_POR_NUMERO(numero) };
    });
  }
  return {
    tipo: 'matriz',
    sentido: 'menor_numero_peor',
    probabilidad: PROB.map((x) => ({ ...x })),
    severidad: SEV.map((x) => ({ ...x })),
    niveles: [
      { clave: 'ALTO', etiqueta: 'Alto', color: '#d32f2f', orden: 3, exige_control: true },
      { clave: 'MEDIO', etiqueta: 'Medio', color: '#f9c400', orden: 2, exige_control: false },
      { clave: 'BAJO', etiqueta: 'Bajo', color: '#2e9d4f', orden: 1, exige_control: false },
    ],
    celdas,
  };
}

// Alternativa R = P x S. Mayor número = peor. Umbrales configurables (el material propone R >= 15 como crítico).
export function configProducto() {
  return {
    tipo: 'producto',
    sentido: 'mayor_numero_peor',
    probabilidad: PROB.map((x) => ({ ...x })),
    severidad: SEV.map((x) => ({ ...x })),
    niveles: [
      { clave: 'ALTO', etiqueta: 'Alto', color: '#d32f2f', orden: 3, exige_control: true, min: 15 },
      { clave: 'MEDIO', etiqueta: 'Medio', color: '#f9c400', orden: 2, exige_control: false, min: 8 },
      { clave: 'BAJO', etiqueta: 'Bajo', color: '#2e9d4f', orden: 1, exige_control: false, min: 1 },
    ],
  };
}

// Formato por índices: Probabilidad = A+B+C+D (cada índice 1–3), Severidad (IS) 1–3, Riesgo = P×S (4–36).
// Las etiquetas de cada valor 1–3 son el criterio habitual y se pueden editar en «Metodología de riesgo».
export function configSumaIndices() {
  const escala = (a, b, c) => [{ valor: 1, etiqueta: a }, { valor: 2, etiqueta: b }, { valor: 3, etiqueta: c }];
  const sumas = [];
  for (let n = 4; n <= 12; n++) sumas.push({ codigo: String(n), etiqueta: `Probabilidad ${n}`, valor: n });
  return {
    tipo: 'suma',
    sentido: 'mayor_numero_peor',
    factores: [
      { clave: 'A', etiqueta: 'Personas expuestas', pregunta: '¿Cuántas personas se exponen a este peligro?', opciones: escala('1 a 3 personas', '4 a 12 personas', 'Más de 12 personas') },
      { clave: 'B', etiqueta: 'Procedimientos existentes', pregunta: '¿Existen procedimientos o medidas de trabajo seguro?', opciones: escala('Existen y son satisfactorios', 'Existen pero son parciales', 'No existen') },
      { clave: 'C', etiqueta: 'Capacitación', pregunta: '¿El personal está capacitado y entrenado?', opciones: escala('Personal entrenado', 'Parcialmente entrenado', 'Sin capacitación') },
      { clave: 'D', etiqueta: 'Exposición al riesgo', pregunta: '¿Con qué frecuencia se expone al peligro?', opciones: escala('Esporádica (alguna vez al año)', 'Eventual (alguna vez al mes)', 'Permanente (todos los días)') },
    ],
    probabilidad: sumas,
    severidad: [
      { codigo: '1', etiqueta: 'Ligeramente dañino', valor: 1, ejemplo: 'Molestias, irritación, golpes leves' },
      { codigo: '2', etiqueta: 'Dañino', valor: 2, ejemplo: 'Cortes, quemaduras, torceduras, fracturas menores' },
      { codigo: '3', etiqueta: 'Extremadamente dañino', valor: 3, ejemplo: 'Amputaciones, fracturas mayores, intoxicación, muerte' },
    ],
    niveles: [
      { clave: 'TR', etiqueta: 'Trivial', color: '#2e9d4f', orden: 1, min: 4, significativo: false, exige_control: false, accion: 'Se desarrolla la tarea y se asume el riesgo.' },
      { clave: 'TO', etiqueta: 'Tolerable', color: '#8bc34a', orden: 2, min: 5, significativo: false, exige_control: false, accion: 'Se ejecuta la tarea con los controles implementados; se debe monitorear para que no pase a Moderado.' },
      { clave: 'M', etiqueta: 'Moderado', color: '#f9c400', orden: 3, min: 9, significativo: true, exige_control: false, accion: 'Se ejecuta la tarea con los controles implementados; se debe monitorear para que no pase a Importante.' },
      { clave: 'IM', etiqueta: 'Importante', color: '#f57c00', orden: 4, min: 17, significativo: true, exige_control: true, accion: 'No se ejecuta la tarea si el control no ha sido verificado y no se cuenta con planes de respuesta implementados.' },
      { clave: 'IT', etiqueta: 'Intolerable', color: '#d32f2f', orden: 5, min: 25, significativo: true, exige_control: true, accion: 'No se ejecuta la tarea. Requiere plan de acción inmediato para llevarlo a Importante.' },
    ],
  };
}

/** Formato de impresión de la metodología: «indices» para la suma A+B+C+D; «area» para las demás. */
export const formatoDe = (cfg) => (cfg?.tipo === 'suma' ? 'indices' : 'area');

/** Nombres con que se rotula la escala de severidad y el número de riesgo en pantallas y exportaciones. */
export function etiquetasDe(cfg) {
  const base = cfg?.tipo === 'suma'
    ? { severidad: 'Severidad', sev_abrev: 'IS', prob_abrev: 'P', numero: 'P × IS', nivel: 'Nivel de riesgo' }
    : { severidad: 'Severidad', sev_abrev: 'S', prob_abrev: 'P', numero: cfg?.tipo === 'matriz' ? 'Clasific.' : 'P × S', nivel: 'Clasificación de riesgo' };
  return { ...base, ...(cfg?.etiquetas || {}) };
}

/** Suma de los índices A+B+C+D (solo metodología «suma»). Devuelve el código de probabilidad como texto o null si falta algún índice. */
export function probDesdeIndices(cfg, indices) {
  if (cfg?.tipo !== 'suma' || !indices || typeof indices !== 'object') return null;
  let total = 0;
  for (const f of cfg.factores) {
    const v = Number(indices[f.clave]);
    if (!f.opciones.some((o) => o.valor === v)) return null;
    total += v;
  }
  return String(total);
}

/** Limpia los índices recibidos: solo las claves de la metodología y valores válidos. */
export function limpiarIndices(cfg, indices) {
  if (cfg?.tipo !== 'suma' || !indices || typeof indices !== 'object') return null;
  const o = {};
  for (const f of cfg.factores) {
    const v = Number(indices[f.clave]);
    if (f.opciones.some((x) => x.valor === v)) o[f.clave] = v;
  }
  return Object.keys(o).length ? o : null;
}

const norm = (v) => (v === null || v === undefined ? '' : String(v).trim().toUpperCase());

/** Evalúa una combinación probabilidad/severidad. Devuelve null si la combinación no es válida. */
export function evaluar(cfg, prob, sev) {
  if (!cfg) return null;
  const p = cfg.probabilidad.find((x) => norm(x.codigo) === norm(prob));
  const s = cfg.severidad.find((x) => norm(x.codigo) === norm(sev));
  if (!p || !s) return null;
  let numero, nivel;
  if (cfg.tipo === 'matriz') {
    const celda = cfg.celdas?.[`${p.codigo}${s.codigo}`];
    if (!celda) return null;
    numero = celda.numero;
    nivel = cfg.niveles.find((n) => n.clave === celda.nivel);
  } else {
    numero = p.valor * s.valor;
    const ordenados = [...cfg.niveles].sort((a, b) => (b.min ?? 0) - (a.min ?? 0));
    nivel = ordenados.find((n) => numero >= (n.min ?? 0)) || ordenados[ordenados.length - 1];
  }
  if (!nivel) return null;
  const total = cfg.probabilidad.length * cfg.severidad.length;
  const score = cfg.tipo === 'matriz' ? total + 1 - numero : numero; // a mayor score, peor riesgo
  return {
    prob_codigo: p.codigo,
    sev_codigo: s.codigo,
    nivel_clave: nivel.clave,
    nivel_etiqueta: nivel.etiqueta,
    color: nivel.color,
    numero,
    score,
    exige_control: !!nivel.exige_control,
    significativo: nivel.significativo ?? null,
    accion: nivel.accion ?? null,
  };
}

export function nivelInfo(cfg, clave) {
  return cfg?.niveles?.find((n) => n.clave === clave) || null;
}

/** Valida la estructura de una configuración de metodología editada por el usuario. */
export function validarConfig(cfg) {
  const errs = [];
  if (!cfg || typeof cfg !== 'object') return ['Configuración vacía'];
  if (!['matriz', 'producto', 'suma'].includes(cfg.tipo)) errs.push('Tipo de metodología inválido');
  if (!Array.isArray(cfg.probabilidad) || cfg.probabilidad.length < 2) errs.push('Se necesitan al menos 2 niveles de probabilidad');
  if (!Array.isArray(cfg.severidad) || cfg.severidad.length < 2) errs.push('Se necesitan al menos 2 niveles de severidad');
  if (!Array.isArray(cfg.niveles) || cfg.niveles.length < 2) errs.push('Se necesitan al menos 2 niveles de riesgo');
  if (errs.length) return errs;
  const claves = new Set(cfg.niveles.map((n) => n.clave));
  if (claves.size !== cfg.niveles.length) errs.push('Las claves de nivel deben ser únicas');
  for (const n of cfg.niveles) {
    if (!n.clave || !n.etiqueta) errs.push('Todo nivel necesita clave y etiqueta');
    if (!/^#[0-9a-fA-F]{6}$/.test(n.color || '')) errs.push(`Color inválido en nivel ${n.etiqueta || n.clave}`);
  }
  if (cfg.tipo === 'matriz') {
    for (const p of cfg.probabilidad) for (const s of cfg.severidad) {
      const c = cfg.celdas?.[`${p.codigo}${s.codigo}`];
      if (!c) errs.push(`Falta la celda ${p.codigo}${s.codigo}`);
      else if (!claves.has(c.nivel)) errs.push(`La celda ${p.codigo}${s.codigo} usa un nivel inexistente`);
    }
  } else {
    if (cfg.tipo === 'suma') {
      if (!Array.isArray(cfg.factores) || cfg.factores.length < 2) errs.push('La suma de índices necesita al menos 2 factores');
      else for (const f of cfg.factores) {
        if (!f.clave || !f.etiqueta) errs.push('Todo factor necesita clave y nombre');
        if (!Array.isArray(f.opciones) || f.opciones.length < 2 || f.opciones.some((o) => typeof o.valor !== 'number' || !o.etiqueta)) errs.push(`El factor ${f.etiqueta || f.clave} necesita opciones con valor numérico y texto`);
      }
      if (!errs.length) {
        // la lista de probabilidades debe cubrir todas las sumas posibles
        const min = cfg.factores.reduce((a, f) => a + Math.min(...f.opciones.map((o) => o.valor)), 0);
        const max = cfg.factores.reduce((a, f) => a + Math.max(...f.opciones.map((o) => o.valor)), 0);
        for (let n = min; n <= max; n++) if (!cfg.probabilidad.some((p) => p.valor === n && String(p.codigo) === String(n))) errs.push(`Falta la probabilidad ${n} (suma posible de los factores)`);
      }
    }
    for (const n of cfg.niveles) if (typeof n.min !== 'number') errs.push(`El nivel ${n.etiqueta} necesita un umbral mínimo numérico`);
    for (const x of [...cfg.probabilidad, ...cfg.severidad]) if (typeof x.valor !== 'number') errs.push('Cada escala necesita un valor numérico');
  }
  return errs;
}

/**
 * Reglas de negocio de una línea. Devuelve { errores, alertas }.
 *  - errores: impiden guardar.
 *  - alertas: no impiden guardar, pero sí enviar a revisión si falta la justificación.
 */
export function revisarLinea(cfg, linea, controles = []) {
  const errores = [];
  const alertas = [];
  const ini = evaluar(cfg, linea.prob_codigo, linea.sev_codigo);
  const res = evaluar(cfg, linea.prob_res_codigo, linea.sev_res_codigo);
  if (!ini) errores.push('Falta probabilidad o severidad válidas');
  const tieneRes = linea.prob_res_codigo || linea.sev_res_codigo;
  if (tieneRes && !res) errores.push('La probabilidad y la severidad residuales deben estar completas y ser válidas');
  const justificado = !!(linea.justificacion && linea.justificacion.trim().length >= 5);
  if (ini && res && res.score > ini.score && !justificado) {
    errores.push('El riesgo residual no puede ser mayor que el inicial sin una justificación escrita');
  }
  const propuestos = controles.filter((c) => !c.existente);
  if (ini?.exige_control) {
    if (propuestos.length === 0) alertas.push({ codigo: 'alto_sin_control', nivel: ini.nivel_etiqueta, texto: `Riesgo ${ini.nivel_etiqueta.toLowerCase()} sin ningún control propuesto` });
    else if (!propuestos.some((c) => JERARQUIA.find((j) => j.clave === c.jerarquia)?.efectivo)) {
      alertas.push({
        codigo: 'solo_epp_admin',
        nivel: ini.nivel_etiqueta,
        texto: `Riesgo ${ini.nivel_etiqueta.toLowerCase()} controlado solo con medidas administrativas o EPP: revisa eliminación, sustitución o ingeniería y justifica`,
        requiere_justificacion: !justificado,
      });
    }
  }
  return { errores, alertas, inicial: ini, residual: res };
}
