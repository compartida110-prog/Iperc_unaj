// Lectura de tablas desde Excel (.xlsx) o CSV para las importaciones (RF-03, RF-14).
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { err } from './util.js';

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function valorCelda(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return valorCelda(v.result);
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
}

/** Devuelve { filas: [{ clave_normalizada: valor }], columnas: [...] }. La primera fila no vacía es el encabezado. */
export async function leerTabla(buffer, nombreArchivo = '') {
  const wb = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(nombreArchivo)) await wb.csv.read(Readable.from([buffer]));
    else await wb.xlsx.load(buffer);
  } catch {
    throw err(400, 'No se pudo leer el archivo. Usa un .xlsx o un .csv válido');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw err(400, 'El archivo no tiene hojas');
  let cabecera = null;
  const filas = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const vals = row.values.slice(1).map(valorCelda);
    if (!cabecera) { if (vals.some(Boolean)) cabecera = vals.map(norm); return; }
    if (!vals.some(Boolean)) return;
    const o = { _fila: n };
    cabecera.forEach((k, i) => { if (k) o[k] = vals[i] ?? ''; });
    filas.push(o);
  });
  if (!cabecera) throw err(400, 'El archivo está vacío');
  return { filas, columnas: cabecera };
}

export const aBool = (v, porDefecto = true) => {
  const s = norm(v);
  if (!s) return porDefecto;
  return ['si', 's', '1', 'true', 'x', 'rutinaria', 'yes'].includes(s);
};
