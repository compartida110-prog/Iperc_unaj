import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { fmtFecha } from '../util.js';
import { exportarExcelUnaj } from './excel_unaj.js';
import { formatoDe, cabeceraDatos, columnasExport, nivelTexto, rutaLogo, textoSobre } from './comun.js';

const argb = (hex) => `FF${hex.replace('#', '').toUpperCase()}`;

export async function exportarExcel(d, stream) {
  const { matriz: m, config: cfg, lineas, participantes } = d;
  const formato = formatoDe(cfg);
  if (formato === 'area') return exportarExcelUnaj(d, stream);
  const COLS = columnasExport(cfg).map((c) => ({ ...c, ancho: Math.max(6, Math.round(c.w / 5.2)) }));
  const wb = new ExcelJS.Workbook();
  wb.creator = d.institucion;
  wb.created = new Date();
  const ws = wb.addWorksheet('IPERC', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 }, views: [{ state: 'frozen', ySplit: 0 }] });
  ws.columns = COLS.map((c) => ({ width: c.ancho }));

  ws.mergeCells(1, 3, 1, COLS.length);
  ws.getCell(1, 3).value = d.institucion.toUpperCase();
  ws.getCell(1, 3).font = { bold: true, size: 14 };
  ws.mergeCells(2, 3, 2, COLS.length);
  ws.getCell(2, 3).value = 'MATRIZ DE IDENTIFICACIÓN DE PELIGROS, EVALUACIÓN DE RIESGOS Y MEDIDAS DE CONTROL (IPERC)';
  ws.getCell(2, 3).font = { bold: true, size: 11 };
  const logo = rutaLogo();
  if (logo) {
    const imgId = wb.addImage({ buffer: fs.readFileSync(logo), extension: 'png' });
    ws.addImage(imgId, { tl: { col: 0, row: 0 }, ext: { width: 90, height: 54 } });
  }
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 20;

  let fila = 4;
  for (const [k, v] of cabeceraDatos(d)) {
    ws.getCell(fila, 1).value = k;
    ws.mergeCells(fila, 1, fila, 2);
    ws.getCell(fila, 1).font = { bold: true };
    ws.mergeCells(fila, 3, fila, 6);
    ws.getCell(fila, 3).value = v;
    fila++;
  }
  fila++;
  const filaCab = fila;
  const cab = ws.getRow(filaCab);
  COLS.forEach((col, i) => {
    const c = cab.getCell(i + 1);
    c.value = col.t;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    c.alignment = { wrapText: true, horizontal: 'center', vertical: 'middle' };
  });
  cab.height = 32;
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: filaCab }];
  ws.autoFilter = { from: { row: filaCab, column: 1 }, to: { row: filaCab, column: COLS.length } };

  lineas.forEach((l, i) => {
    const ini = nivelTexto(cfg, l.nivel_clave, l.nivel_numero);
    const res = nivelTexto(cfg, l.nivel_res_clave, l.nivel_res_numero);
    const r = ws.addRow(COLS.map((c) => c.v(l, i)));
    r.alignment = { wrapText: true, vertical: 'top' };
    r.eachCell((c) => { c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }; });
    COLS.forEach((col, ci) => {
      const cell = r.getCell(ci + 1);
      if (col.al === 'c') cell.alignment = { horizontal: 'center', vertical: 'top', wrapText: true };
      const nivel = col.nivel === 'ini' ? ini : col.nivel === 'res' ? res : null;
      if (nivel?.color) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(nivel.color) } };
        cell.font = { bold: true, color: { argb: argb(textoSobre(nivel.color)) } };
      }
    });
  });

  const wp = wb.addWorksheet('Participantes');
  wp.columns = [{ header: 'Nombre', width: 36 }, { header: 'Cargo', width: 30 }, { header: 'Tipo', width: 16 }];
  wp.getRow(1).font = { bold: true };
  for (const p of participantes) wp.addRow([p.nombre, p.cargo || '', p.tipo]);

  const wl = wb.addWorksheet('Niveles');
  wl.columns = [{ header: 'Nivel', width: 18 }, { header: 'Color', width: 12 }, { header: 'Desde', width: 10 }, { header: 'Riesgo significativo', width: 20 }, { header: 'Acción a tomar', width: 90 }];
  wl.getRow(1).font = { bold: true };
  for (const n of [...cfg.niveles].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))) {
    const r = wl.addRow([n.etiqueta, '', n.min ?? '', n.significativo === undefined || n.significativo === null ? '' : n.significativo ? 'SÍ' : 'NO', n.accion || '']);
    r.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(n.color) } };
  }
  await wb.xlsx.write(stream);
}
