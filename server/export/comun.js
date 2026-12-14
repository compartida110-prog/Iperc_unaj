import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT } from '../db.js';
import { JERARQUIA, formatoDe, etiquetasDe } from '../risk.js';
import { fmtFecha } from '../util.js';

export const ESTADO_ETIQUETA = {
  borrador: 'Borrador', en_revision: 'En revisión', aprobada: 'Aprobada', vigente: 'Vigente', vencida: 'Vencida', archivada: 'Archivada',
};
export const CORTO = { eliminacion: 'Elim.', sustitucion: 'Sust.', ingenieria: 'Ing.', administrativo: 'Adm.', epp: 'EPP' };

/** Logo institucional opcional: coloca un PNG en data/logo.png (o public/img/logo.png). */
export function rutaLogo() {
  for (const p of [path.join(DATA_DIR, 'logo.png'), path.join(ROOT, 'public', 'img', 'logo.png')]) if (fs.existsSync(p)) return p;
  return null;
}

export function textoSobre(hex) {
  const h = (hex || '#888888').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16); const g = parseInt(h.slice(2, 4), 16); const b = parseInt(h.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#000000' : '#ffffff';
}

export function nivelTexto(cfg, clave, numero) {
  const n = cfg.niveles.find((x) => x.clave === clave);
  if (!n) return { texto: '', color: null };
  return { texto: `${n.etiqueta.toUpperCase()}${numero != null ? ` (${numero})` : ''}`, color: n.color };
}

export function escalaTexto(cfg, tipo, codigo) {
  const lista = tipo === 'p' ? cfg.probabilidad : cfg.severidad;
  const e = lista.find((x) => String(x.codigo) === String(codigo));
  return e ? String(e.codigo) : '';
}

export function controlesPorTipo(linea) {
  const existentes = [];
  if (linea.controles_existentes) existentes.push(linea.controles_existentes);
  const propuestos = [];
  for (const c of linea.controles || []) {
    if (c.existente) existentes.push(`${CORTO[c.jerarquia]}: ${c.descripcion}`);
    else propuestos.push(`${CORTO[c.jerarquia]}: ${c.descripcion}`);
  }
  return { existentes, propuestos };
}

export function cabeceraDatos(d) {
  const m = d.matriz;
  return [
    ['Código', `${m.codigo}  (versión ${m.version})`],
    ['Estado', ESTADO_ETIQUETA[m.estado] || m.estado],
    ['Sede', m.sede_nombre],
    ['Área', m.area_nombre],
    ['Proceso', m.proceso_nombre || 'Todos los procesos del área'],
    ['Puesto de trabajo', m.puesto_trabajo || ''],
    ['Centro de trabajo', m.centro_trabajo || ''],
    ['Metodología', m.metodologia_nombre],
    ['Fecha de identificación', fmtFecha(m.fecha_identificacion)],
    ['Elaborado por', m.elaborado_nombre || ''],
    ['Revisado por', m.revisado_nombre || ''],
    ['Aprobado por', m.aprobado_nombre ? `${m.aprobado_nombre} (${fmtFecha(m.fecha_aprobacion)})` : ''],
    ['Vigencia', m.vigente_desde ? `${fmtFecha(m.vigente_desde)} al ${fmtFecha(m.vigente_hasta)}` : 'Aún no aprobada'],
  ];
}

export const JERARQUIA_ETIQUETA = Object.fromEntries(JERARQUIA.map((j) => [j.clave, j.etiqueta]));

/**
 * Columnas de la matriz exportada (PDF y Excel). `w` es un peso relativo; cada exportador lo escala al ancho disponible.
 * En la metodología «suma» el orden es: índices A–D, P, IS, P×S, nivel y RS.
 */
export function columnasExport(cfg) {
  const suma = cfg.tipo === 'suma';
  const nivel = (clave) => cfg.niveles.find((n) => n.clave === clave);
  const rs = (clave) => (nivel(clave)?.significativo === undefined || nivel(clave)?.significativo === null ? '' : nivel(clave).significativo ? 'SÍ' : 'NO');
  const ind = (l, k, res) => ((res ? l.indices_res : l.indices) || {})[k] ?? '';
  const ctrl = (l) => controlesPorTipo(l);
  const cols = [
    { k: 'n', t: 'N.º', w: 18, al: 'c', v: (l, i) => String(i + 1) },
    { k: 'act', t: 'Tarea / Actividad', w: suma ? 88 : 82, al: 'l', v: (l) => [l.proceso_texto, l.actividad_texto, l.puesto_texto ? `Puesto: ${l.puesto_texto}` : ''].filter(Boolean).join('\n') },
    { k: 'rut', t: 'Rutinario / No rutinario', w: 36, al: 'c', v: (l) => (l.rutinaria ? 'Rutinario' : 'No rutinario') },
    { k: 'pel', t: 'Peligro', w: suma ? 90 : 90, al: 'l', v: (l) => l.peligro_texto },
    { k: 'tipo', t: 'Tipo', w: 46, al: 'c', v: (l) => l.categoria_nombre || '' },
    { k: 'rie', t: 'Riesgo', w: 82, al: 'l', v: (l) => l.riesgo || '' },
    { k: 'efe', t: 'Efecto / consecuencia', w: 76, al: 'l', v: (l) => l.consecuencia || '' },
  ];
  if (suma) cols.push({ k: 'leg', t: 'Requisitos legales', w: 62, al: 'l', v: (l) => l.requisito_legal || '' });
  else cols.push({ k: 'exp', t: 'Exp.', w: 22, al: 'c', v: (l) => l.expuestos ?? '' });
  cols.push({ k: 'ce', t: 'Controles existentes', w: suma ? 70 : 85, al: 'l', v: (l) => ctrl(l).existentes.join('\n') });
  if (suma) {
    for (const f of cfg.factores) cols.push({ k: `i${f.clave}`, t: `${f.clave} ${f.etiqueta}`, w: 24, al: 'c', v: (l) => ind(l, f.clave, false) });
    cols.push({ k: 'p', t: 'Prob. (A+B+C+D)', w: 28, al: 'c', v: (l) => l.prob_codigo ?? '' });
    cols.push({ k: 's', t: 'Severidad (IS)', w: 26, al: 'c', v: (l) => l.sev_codigo ?? '' });
    cols.push({ k: 'ps', t: 'P × S', w: 22, al: 'c', v: (l) => l.nivel_numero ?? '' });
    cols.push({ k: 'niv', t: 'Nivel de riesgo', w: 50, al: 'c', nivel: 'ini', v: (l) => nivelTexto(cfg, l.nivel_clave, null).texto });
    cols.push({ k: 'rs', t: 'RS', w: 18, al: 'c', v: (l) => rs(l.nivel_clave) });
  } else {
    cols.push({ k: 'p', t: 'P', w: 18, al: 'c', v: (l) => l.prob_codigo ?? '' });
    cols.push({ k: 's', t: 'S', w: 18, al: 'c', v: (l) => l.sev_codigo ?? '' });
    cols.push({ k: 'niv', t: 'Nivel de riesgo', w: 52, al: 'c', nivel: 'ini', v: (l) => nivelTexto(cfg, l.nivel_clave, l.nivel_numero).texto });
  }
  cols.push({ k: 'cp', t: 'Controles propuestos (jerarquía)', w: suma ? 120 : 145, al: 'l', v: (l) => ctrl(l).propuestos.join('\n') });
  if (suma) {
    for (const f of cfg.factores) cols.push({ k: `r${f.clave}`, t: `${f.clave} res.`, w: 20, al: 'c', v: (l) => ind(l, f.clave, true) });
    cols.push({ k: 'pr', t: 'Prob. res.', w: 24, al: 'c', v: (l) => l.prob_res_codigo ?? '' });
    cols.push({ k: 'sr', t: 'Sev. res.', w: 22, al: 'c', v: (l) => l.sev_res_codigo ?? '' });
    cols.push({ k: 'psr', t: 'P × S res.', w: 22, al: 'c', v: (l) => l.nivel_res_numero ?? '' });
    cols.push({ k: 'nr', t: 'Riesgo residual', w: 50, al: 'c', nivel: 'res', v: (l) => nivelTexto(cfg, l.nivel_res_clave, null).texto });
    cols.push({ k: 'rsr', t: 'RS res.', w: 20, al: 'c', v: (l) => rs(l.nivel_res_clave) });
  } else {
    cols.push({ k: 'pr', t: 'P res.', w: 20, al: 'c', v: (l) => l.prob_res_codigo ?? '' });
    cols.push({ k: 'sr', t: 'S res.', w: 20, al: 'c', v: (l) => l.sev_res_codigo ?? '' });
    cols.push({ k: 'nr', t: 'Riesgo residual', w: 52, al: 'c', nivel: 'res', v: (l) => nivelTexto(cfg, l.nivel_res_clave, l.nivel_res_numero).texto });
  }
  cols.push({ k: 'resp', t: 'Responsable / plazo', w: 68, al: 'l', v: (l) => [l.responsable_nombre, l.plazo ? fmtFecha(l.plazo) : ''].filter(Boolean).join('\n') });
  return cols;
}

/** Leyenda de niveles con su acción (se imprime al pie cuando la metodología define acciones por nivel). */
export function leyendaNiveles(cfg) {
  return cfg.niveles.filter((n) => n.accion).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
}

// ---------------------------------------------------------------------------------------------
// Formato por área (matriz 5×5 o R = P × S): ÁREA · Actividad · Tarea · Peligros · Riesgos ·
// Evaluación (P, S, clasificación, tipo de riesgo) · Jerarquía de control (5 columnas) · Reevaluación · Acción de mejora · Responsable.
// ---------------------------------------------------------------------------------------------
export const esUnaj = (cfg) => formatoDe(cfg) === 'area';
export { formatoDe, etiquetasDe };

/** Leyenda numerada de la jerarquía de controles. */
export const LEYENDA_JERARQUIA = [
  ['1', 'Eliminación'], ['2', 'Sustitución'], ['3', 'Controles de Ingeniería'], ['4', 'Señalización, Alertas y/o Control Administrativo'], ['5', 'EPP adecuado'],
];

const numerados = (arr) => (arr.length > 1 ? arr.map((t, i) => `${i + 1}. ${t}`) : arr);
const porJerarquia = (l, clave) => numerados((l.controles || [])
  .filter((c) => c.jerarquia === clave)
  .map((c) => (c.existente ? `${c.descripcion} (existente)` : c.descripcion)));
const etiquetaNivel = (cfg, clave) => cfg.niveles.find((n) => n.clave === clave)?.etiqueta ?? '';

/**
 * Columnas del formato por área. `grupo` agrupa columnas bajo un título (fila superior del encabezado);
 * `fusion` indica qué columnas se combinan entre filas consecutivas iguales (Área, Actividad, Tarea).
 * Además de la estructura base trae «Puesto de trabajo», «Máquinas / equipos» y el tipo de riesgo (nombre del nivel).
 */
export function columnasUnaj(cfg, matriz) {
  return [
    { k: 'area', t: 'ÁREA', w: 38, al: 'c', fusion: 'area', v: () => matriz.area_nombre || '' },
    { k: 'act', t: 'Actividad', w: 56, al: 'l', fusion: 'act', v: (l) => l.proceso_texto || '' },
    { k: 'tar', t: 'Tarea', w: 62, al: 'l', fusion: 'tar', v: (l) => l.actividad_texto || '' },
    { k: 'pue', t: 'Puesto de trabajo', w: 44, al: 'l', v: (l) => l.puesto_texto || matriz.puesto_trabajo || '' },
    { k: 'maq', t: 'Máquinas / equipos', w: 44, al: 'l', v: (l) => l.maquinas_equipos || 'No aplica' },
    { k: 'pel', t: 'Peligros', w: 74, al: 'l', v: (l) => [l.peligro_texto, l.categoria_nombre ? `(${l.categoria_nombre})` : ''].filter(Boolean).join('\n') },
    { k: 'rie', t: 'Riesgos', w: 80, al: 'l', v: (l) => [l.riesgo, l.consecuencia, l.controles_existentes ? `Controles existentes: ${l.controles_existentes}` : ''].filter(Boolean).join('\n') },
    { k: 'p', t: 'Nivel Probab. (P)', x: 'P (evaluación)', w: 30, al: 'c', grupo: 'Evaluación de Riesgos', v: (l) => l.prob_codigo ?? '' },
    { k: 's', t: 'Nivel Sever. (S)', x: 'S (evaluación)', w: 30, al: 'c', grupo: 'Evaluación de Riesgos', v: (l) => l.sev_codigo ?? '' },
    { k: 'cl', t: 'Clasific. de Riesgo (P × S)', x: 'Clasificación de riesgo', w: 34, al: 'c', grupo: 'Evaluación de Riesgos', nivel: 'ini', v: (l) => l.nivel_numero ?? '' },
    { k: 'tr', t: 'Tipo de riesgo', x: 'Tipo de riesgo (evaluación)', w: 40, al: 'c', grupo: 'Evaluación de Riesgos', nivel: 'ini', v: (l) => etiquetaNivel(cfg, l.nivel_clave) },
    ...JERARQUIA.map((j, i) => ({
      k: `j${i}`, t: j.clave === 'ingenieria' ? 'Controles de Ingeniería' : j.clave === 'administrativo' ? 'Control Administrativo' : j.etiqueta,
      w: j.clave === 'eliminacion' || j.clave === 'sustitucion' ? 44 : 60, al: 'l', grupo: 'Jerarquía de Control', claro: true,
      v: (l) => porJerarquia(l, j.clave).join('\n') || 'No aplica',
    })),
    { k: 'pr', t: 'P', x: 'P (reevaluación)', w: 18, al: 'c', grupo: 'Reevaluación', v: (l) => l.prob_res_codigo ?? '' },
    { k: 'sr', t: 'S', x: 'S (reevaluación)', w: 18, al: 'c', grupo: 'Reevaluación', v: (l) => l.sev_res_codigo ?? '' },
    { k: 'cr', t: 'P × S', x: 'P × S (reevaluación)', w: 24, al: 'c', grupo: 'Reevaluación', nivel: 'res', v: (l) => l.nivel_res_numero ?? '' },
    { k: 'trr', t: 'Tipo de riesgo', x: 'Tipo de riesgo (reevaluación)', w: 38, al: 'c', grupo: 'Reevaluación', nivel: 'res', v: (l) => etiquetaNivel(cfg, l.nivel_res_clave) },
    { k: 'mej', t: 'Acción de Mejora', w: 62, al: 'l', v: (l) => l.accion_mejora || 'No aplica' },
    { k: 'resp', t: 'Responsable', w: 50, al: 'l', v: (l) => [l.responsable_nombre, l.plazo ? fmtFecha(l.plazo) : ''].filter(Boolean).join('\n') },
  ];
}

/** Para cada fila, cuántas filas consecutivas abarca su celda fusionada (0 = continúa la de arriba). */
export function rachas(lineas, clave) {
  const out = new Array(lineas.length).fill(0);
  let ini = 0;
  for (let i = 1; i <= lineas.length; i++) {
    if (i === lineas.length || clave(lineas[i]) !== clave(lineas[ini])) { out[ini] = i - ini; ini = i; }
  }
  return out;
}
export const claveFusion = {
  area: () => 'area',
  act: (l) => l.proceso_texto || '',
  tar: (l) => `${l.proceso_texto || ''}\u0001${l.actividad_texto || ''}`,
};

/** Recuadro de registro del encabezado (título del sistema de gestión, código, versión, fecha y proceso). */
export function registroUnaj(d) {
  const m = d.matriz;
  return {
    titulo: ['SISTEMA DE GESTIÓN DE SEGURIDAD Y SALUD EN EL TRABAJO', 'LEY N.º 29783 – LEY DE SEGURIDAD Y SALUD EN EL TRABAJO', 'REGISTRO', 'MATRIZ DE IDENTIFICACIÓN DE PELIGROS / EVALUACIÓN DE RIESGOS Y DETERMINACIÓN DE CONTROLES'],
    codigo: m.codigo,
    version: String(m.version).padStart(2, '0'),
    fecha: fmtFecha(m.fecha_aprobacion || m.fecha_identificacion || m.actualizado_en),
    proceso: m.proceso_nombre || m.area_nombre || '',
  };
}

/** Datos del encabezado del formato por área. */
export function encabezadoUnaj(d) {
  const m = d.matriz;
  const izq = [
    ['Responsable de SST', d.responsable_sst || m.aprobado_nombre || ''],
    ['Fecha de actualización', fmtFecha(m.actualizado_en || m.fecha_identificacion)],
    ['Estado', ESTADO_ETIQUETA[m.estado] || m.estado],
    ['Sede / Área', `${m.sede_nombre} · ${m.area_nombre}`],
    ['Puesto de trabajo', m.puesto_trabajo || ''],
    ['Centro de trabajo', m.centro_trabajo || ''],
    ['Metodología', m.metodologia_nombre],
    ['Vigencia', m.vigente_desde ? `${fmtFecha(m.vigente_desde)} al ${fmtFecha(m.vigente_hasta)}` : 'Aún no aprobada'],
  ];
  const etiquetaTipo = { autoridad: 'Autoridad', responsable_sst: 'Responsable de SST', comite: 'Representante del Comité de SST', jefe: 'Jefe de oficina o laboratorio', trabajador: 'Empleados', otro: 'Otro' };
  const equipo = (d.participantes || []).map((p) => `${p.cargo || etiquetaTipo[p.tipo] || p.tipo}: ${p.nombre}`);
  return { izq, equipo };
}

/** Escalas P y S con su significado, para imprimir al pie (las letras y números solos no se entienden). */
export function leyendaEscalas(cfg) {
  return {
    p: cfg.probabilidad.map((x) => `${x.codigo} = ${x.etiqueta}`),
    s: cfg.severidad.map((x) => `${x.codigo} = ${x.etiqueta}`),
    nombreS: etiquetasDe(cfg).severidad,
    abrevS: etiquetasDe(cfg).sev_abrev,
  };
}
