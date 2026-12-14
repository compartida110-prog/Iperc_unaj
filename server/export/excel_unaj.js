// Excel de la matriz: una hoja «Matriz IPERC» que es una tabla real de Excel (una fila de títulos, filtros, sin celdas
// combinadas en los datos, cada fila con su área, actividad y tarea) y una hoja «Registro» con el encabezado del documento,
// el equipo evaluador, las leyendas y las firmas. Además, hojas de participantes y niveles.
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { columnasUnaj, encabezadoUnaj, registroUnaj, leyendaEscalas, LEYENDA_JERARQUIA, nivelTexto, rutaLogo, textoSobre } from './comun.js';

const argb = (hex) => `FF${hex.replace('#', '').toUpperCase()}`;
const NAVY = 'FF1F3A5F';
const CLARO = 'FFB9D8EA';
const GRIS = 'FFF2F4F7';
const borde = { top: { style: 'thin', color: { argb: 'FF8A94A3' } }, left: { style: 'thin', color: { argb: 'FF8A94A3' } }, bottom: { style: 'thin', color: { argb: 'FF8A94A3' } }, right: { style: 'thin', color: { argb: 'FF8A94A3' } } };
const relleno = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });

export async function exportarExcelUnaj(d, stream) {
  const { matriz: m, config: cfg, lineas, participantes } = d;
  const COLS = columnasUnaj(cfg, m).map((c) => ({ ...c, ancho: Math.max(['p', 's', 'pr', 'sr', 'cr', 'cl'].includes(c.k) ? 14 : 9, Math.round(c.w / 3.1)) }));
  const N = COLS.length;
  const reg = registroUnaj(d);
  const wb = new ExcelJS.Workbook();
  wb.creator = d.institucion;
  wb.created = new Date();

  // ================= Hoja 1: tabla de la matriz =================
  const ws = wb.addWorksheet('Matriz IPERC', { properties: { tabColor: { argb: NAVY } }, pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 8, printTitlesRow: '4:5' } });
  ws.columns = COLS.map((c) => ({ width: c.ancho }));
  ws.mergeCells(1, 1, 1, N);
  ws.getCell(1, 1).value = `${d.institucion.toUpperCase()} · MATRIZ DE IDENTIFICACIÓN DE PELIGROS / EVALUACIÓN DE RIESGOS Y DETERMINACIÓN DE CONTROLES`;
  ws.getCell(1, 1).font = { bold: true, size: 13 };
  ws.mergeCells(2, 1, 2, N);
  ws.getCell(2, 1).value = `Código: ${reg.codigo}   ·   Versión: ${reg.version}   ·   Fecha: ${reg.fecha}   ·   Proceso: ${reg.proceso}   ·   Área: ${m.area_nombre}`;
  ws.getCell(2, 1).font = { bold: true, size: 10, color: { argb: 'FF444444' } };
  ws.getRow(1).height = 24; ws.getRow(2).height = 18;

  // Fila de grupos (solo esta fila lleva celdas combinadas): Evaluación, Jerarquía de control, Reevaluación
  const FG = 4; const FH = 5;
  let i = 0;
  while (i < N) {
    const c = COLS[i];
    let j = i + 1;
    if (c.grupo) while (j < N && COLS[j].grupo === c.grupo) j++;
    if (c.grupo) {
      if (j - i > 1) ws.mergeCells(FG, i + 1, FG, j);
      ws.getCell(FG, i + 1).value = c.grupo;
      for (let k = i + 1; k <= j; k++) { const cell = ws.getCell(FG, k); cell.fill = relleno(NAVY); cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.alignment = { horizontal: 'center', vertical: 'middle' }; cell.border = borde; }
    }
    i = j;
  }
  ws.getRow(FG).height = 20;

  // Tabla real de Excel: encabezado en FH, datos desde FH + 1
  const filas = lineas.map((l, idx) => COLS.map((c) => { const v = c.v(l, idx); return v === '' || v == null ? '' : v; }));
  if (!filas.length) filas.push(COLS.map(() => ''));
  ws.addTable({
    name: 'MatrizIPERC', ref: `A${FH}`, headerRow: true, totalsRow: false,
    style: { theme: 'TableStyleLight1', showRowStripes: false },
    columns: COLS.map((c) => ({ name: c.x || c.t, filterButton: true })),
    rows: filas,
  });
  const claro = (c) => !!c.grupo || ['pel', 'rie', 'pue', 'maq'].includes(c.k);
  COLS.forEach((c, ci) => {
    const cell = ws.getCell(FH, ci + 1);
    cell.fill = relleno(claro(c) ? CLARO : NAVY);
    cell.font = { bold: true, color: { argb: claro(c) ? 'FF000000' : 'FFFFFFFF' } };
    cell.alignment = { wrapText: true, horizontal: 'center', vertical: 'middle' };
    cell.border = borde;
  });
  ws.getRow(FH).height = 48;
  lineas.forEach((l, idx) => {
    const r = ws.getRow(FH + 1 + idx);
    const ini = nivelTexto(cfg, l.nivel_clave, l.nivel_numero);
    const res = nivelTexto(cfg, l.nivel_res_clave, l.nivel_res_numero);
    let maxLin = 2;
    COLS.forEach((c, ci) => {
      const cell = r.getCell(ci + 1);
      cell.border = borde;
      cell.alignment = { wrapText: true, vertical: c.nivel || c.al === 'c' ? 'middle' : 'top', horizontal: c.al === 'c' ? 'center' : 'left' };
      cell.font = { size: 10 };
      const nivel = c.nivel === 'ini' ? ini : c.nivel === 'res' ? res : null;
      const v = filas[idx][ci];
      if (nivel?.color && v !== '') { cell.fill = relleno(argb(nivel.color)); cell.font = { size: 10, bold: true, color: { argb: argb(textoSobre(nivel.color)) } }; }
      const n = String(v).split('\n').reduce((a, ln) => a + Math.max(1, Math.ceil(ln.length / Math.max(6, c.ancho - 2))), 0);
      maxLin = Math.max(maxLin, n);
    });
    r.height = Math.max(32, maxLin * 13 + 6);
  });
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: FH }];

  // ================= Hoja 2: registro =================
  const wr = wb.addWorksheet('Registro', { properties: { tabColor: { argb: 'FF5B9BD5' } }, pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  wr.columns = [{ width: 28 }, { width: 46 }, { width: 6 }, { width: 28 }, { width: 46 }];
  const logo = rutaLogo();
  const caja = (r1, c1, r2, c2, valor, op = {}) => {
    wr.mergeCells(r1, c1, r2, c2);
    const c = wr.getCell(r1, c1);
    c.value = valor; c.alignment = { horizontal: op.izq ? 'left' : 'center', vertical: 'middle', wrapText: true };
    c.font = { bold: op.neg !== false, size: op.size || 10 };
    for (let r = r1; r <= r2; r++) for (let k = c1; k <= c2; k++) wr.getCell(r, k).border = borde;
  };
  caja(1, 1, 4, 1, logo ? '' : d.institucion.toUpperCase(), { size: 9 });
  if (logo) { const imgId = wb.addImage({ buffer: fs.readFileSync(logo), extension: 'png' }); wr.addImage(imgId, { tl: { col: 0.1, row: 0.1 }, ext: { width: 120, height: 70 } }); }
  reg.titulo.forEach((t, k) => caja(1 + k, 2, 1 + k, 4, t, { size: [12, 10, 10, 9][k] }));
  caja(1, 5, 1, 5, `Código: ${reg.codigo}`); caja(2, 5, 3, 5, `Versión: ${reg.version}`); caja(4, 5, 4, 5, `Fecha: ${reg.fecha}`);
  [24, 20, 18, 22].forEach((h, k) => { wr.getRow(1 + k).height = h; });
  wr.getCell(6, 1).value = 'PROCESO :'; wr.getCell(6, 1).font = { bold: true };
  wr.mergeCells(6, 2, 6, 5); wr.getCell(6, 2).value = reg.proceso.toUpperCase(); wr.getCell(6, 2).font = { bold: true };

  const { izq, equipo } = encabezadoUnaj(d);
  let r = 8;
  wr.getCell(r, 1).value = 'Datos del documento'; wr.getCell(r, 1).font = { bold: true, size: 11, color: { argb: NAVY } };
  r++;
  for (const [k, v] of izq) {
    wr.getCell(r, 1).value = k; wr.getCell(r, 1).font = { bold: true }; wr.getCell(r, 1).fill = relleno(GRIS); wr.getCell(r, 1).border = borde;
    wr.mergeCells(r, 2, r, 5); wr.getCell(r, 2).value = v; wr.getCell(r, 2).border = borde; r++;
  }
  r++;
  wr.getCell(r, 1).value = 'Equipo evaluador'; wr.getCell(r, 1).font = { bold: true, size: 11, color: { argb: NAVY } }; r++;
  for (const t of (equipo.length ? equipo : ['(sin participantes registrados)'])) { wr.mergeCells(r, 1, r, 5); wr.getCell(r, 1).value = t; wr.getCell(r, 1).border = borde; r++; }
  r++;
  wr.getCell(r, 1).value = 'Jerarquía de control'; wr.getCell(r, 1).font = { bold: true, size: 11, color: { argb: NAVY } }; r++;
  for (const [n, t] of LEYENDA_JERARQUIA) { wr.getCell(r, 1).value = Number(n); wr.getCell(r, 1).alignment = { horizontal: 'center' }; wr.getCell(r, 1).border = borde; wr.mergeCells(r, 2, r, 5); wr.getCell(r, 2).value = t; wr.getCell(r, 2).border = borde; r++; }
  r++;
  const esc = leyendaEscalas(cfg);
  wr.getCell(r, 1).value = 'Escalas y clasificación'; wr.getCell(r, 1).font = { bold: true, size: 11, color: { argb: NAVY } }; r++;
  for (const [t, arr] of [['Probabilidad (P)', esc.p], ['Severidad (S)', esc.s]]) {
    wr.getCell(r, 1).value = t; wr.getCell(r, 1).font = { bold: true }; wr.mergeCells(r, 2, r, 5); wr.getCell(r, 2).value = arr.join('   ·   '); wr.getCell(r, 2).alignment = { wrapText: true }; wr.getRow(r).height = 30; r++;
  }
  [...cfg.niveles].sort((a, b) => (b.orden ?? 0) - (a.orden ?? 0)).forEach((n) => {
    wr.getCell(r, 1).value = 'Clasificación'; wr.getCell(r, 1).font = { bold: true };
    const c = wr.getCell(r, 2); c.value = `${n.etiqueta}${n.min != null ? ` (desde ${n.min})` : ''}`; c.fill = relleno(argb(n.color)); c.font = { bold: true, color: { argb: argb(textoSobre(n.color)) } }; c.border = borde;
    r++;
  });
  if (cfg.tipo === 'matriz') { wr.mergeCells(r, 1, r, 5); wr.getCell(r, 1).value = 'El número es la prioridad de la matriz 5×5: 1 = más urgente, 25 = menos urgente.'; wr.getCell(r, 1).font = { italic: true, color: { argb: 'FF555555' } }; r++; }
  r += 2;
  [['Elaborado por', m.elaborado_nombre], ['Revisado por', m.revisado_nombre], ['Aprobado por', m.aprobado_nombre]].forEach(([t, nombre], k) => {
    const c = k === 0 ? 1 : k === 1 ? 2 : 4;
    wr.getCell(r, c).border = { top: { style: 'thin' } }; wr.getCell(r, c).value = nombre || ''; wr.getCell(r, c).alignment = { horizontal: 'center' };
    wr.getCell(r + 1, c).value = t; wr.getCell(r + 1, c).font = { bold: true }; wr.getCell(r + 1, c).alignment = { horizontal: 'center' };
  });

  // ================= Hojas auxiliares (también como tablas) =================
  const wp = wb.addWorksheet('Participantes');
  wp.columns = [{ width: 36 }, { width: 36 }, { width: 18 }];
  wp.addTable({ name: 'Participantes', ref: 'A1', headerRow: true, style: { theme: 'TableStyleMedium2', showRowStripes: true }, columns: [{ name: 'Nombre', filterButton: true }, { name: 'Cargo', filterButton: true }, { name: 'Tipo', filterButton: true }],
    rows: participantes.length ? participantes.map((p) => [p.nombre, p.cargo || '', p.tipo]) : [['', '', '']] });
  const wl = wb.addWorksheet('Niveles');
  wl.columns = [{ width: 22 }, { width: 12 }, { width: 14 }, { width: 18 }];
  const niv = [...cfg.niveles].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  wl.addTable({ name: 'Niveles', ref: 'A1', headerRow: true, style: { theme: 'TableStyleMedium2', showRowStripes: true }, columns: [{ name: 'Nivel', filterButton: true }, { name: 'Color', filterButton: true }, { name: 'Desde', filterButton: true }, { name: 'Exige control', filterButton: true }],
    rows: niv.map((n) => [n.etiqueta, '', n.min ?? '', n.exige_control ? 'SÍ' : 'NO']) });
  niv.forEach((n, k) => { wl.getCell(k + 2, 2).fill = relleno(argb(n.color)); });
  await wb.xlsx.write(stream);
}
