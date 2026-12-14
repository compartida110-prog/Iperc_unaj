// Respaldo y restauración lógica (RNF-06): una carpeta con cada tabla en JSON y una copia de las fotos/evidencias.
// Funciona igual con PGlite y con PostgreSQL. Para restaurar con PGlite, detén antes el servidor.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, query, tx, closeDb, DATA_DIR } from './db.js';

export const TABLAS = [
  'usuarios', 'configuracion', 'sedes', 'areas', 'procesos', 'actividades', 'catalogos', 'metodologias', 'matrices', 'matriz_participantes',
  'iperc_lineas', 'controles', 'reportes', 'archivos', 'acciones', 'reevaluaciones', 'checklist_plantillas', 'checklist_items',
  'inspecciones', 'inspeccion_respuestas', 'objetivos', 'comentarios', 'notificaciones', 'auditoria',
];
const AUTORREFERENCIAS = { areas: 'parent_id', catalogos: 'parent_id', matrices: 'copiada_de_id' };
export const DIR_RESPALDOS = path.join(DATA_DIR, 'respaldos');
const UPLOADS = path.join(DATA_DIR, 'uploads');

const sello = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

export async function crearRespaldo() {
  const carpeta = path.join(DIR_RESPALDOS, sello());
  fs.mkdirSync(carpeta, { recursive: true });
  let filas = 0;
  for (const t of TABLAS) {
    const rows = await query(`SELECT * FROM ${t} ORDER BY 1`);
    fs.writeFileSync(path.join(carpeta, `${t}.json`), JSON.stringify(rows));
    filas += rows.length;
  }
  if (fs.existsSync(UPLOADS)) fs.cpSync(UPLOADS, path.join(carpeta, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'LEEME.txt'), `Respaldo del sistema IPERC UNAJ\nCreado: ${new Date().toISOString()}\nFilas: ${filas}\nRestaurar: detén el servidor y ejecuta: npm run restaurar -- "${carpeta}"\n`);
  podarRespaldos(14);
  return { carpeta: path.basename(carpeta), filas };
}

export function listarRespaldos() {
  if (!fs.existsSync(DIR_RESPALDOS)) return [];
  return fs.readdirSync(DIR_RESPALDOS).filter((d) => fs.statSync(path.join(DIR_RESPALDOS, d)).isDirectory()).sort().reverse();
}
function podarRespaldos(maximo) {
  for (const viejo of listarRespaldos().slice(maximo)) fs.rmSync(path.join(DIR_RESPALDOS, viejo), { recursive: true, force: true });
}

export async function restaurarRespaldo(carpetaArg) {
  const carpeta = path.isAbsolute(carpetaArg) ? carpetaArg : path.join(DIR_RESPALDOS, carpetaArg);
  if (!fs.existsSync(path.join(carpeta, 'usuarios.json'))) throw new Error(`No es una carpeta de respaldo válida: ${carpeta}`);
  const jsonb = new Set((await query(`SELECT table_name || '.' || column_name AS k FROM information_schema.columns WHERE table_schema='public' AND data_type='jsonb'`)).map((r) => r.k));
  const conteo = {};
  await tx(async (t) => {
    await t.query(`TRUNCATE ${TABLAS.join(', ')} RESTART IDENTITY CASCADE`);
    for (const tabla of TABLAS) {
      const rows = JSON.parse(fs.readFileSync(path.join(carpeta, `${tabla}.json`), 'utf8'));
      conteo[tabla] = rows.length;
      const auto = AUTORREFERENCIAS[tabla];
      for (const r of rows) {
        const cols = Object.keys(r);
        const vals = cols.map((c) => {
          const v = r[c];
          if (v === null || v === undefined) return null;
          return jsonb.has(`${tabla}.${c}`) || typeof v === 'object' ? JSON.stringify(v) : v;
        });
        const ph = cols.map((c, i) => `$${i + 1}${jsonb.has(`${tabla}.${c}`) ? '::jsonb' : ''}`);
        if (auto) vals[cols.indexOf(auto)] = null; // se completa después para no violar la clave foránea
        await t.query(`INSERT INTO ${tabla} (${cols.join(',')}) VALUES (${ph.join(',')})`, vals);
      }
      if (auto) for (const r of rows.filter((x) => x[auto] != null)) await t.query(`UPDATE ${tabla} SET ${auto}=$1 WHERE id=$2`, [r[auto], r.id]);
      if (rows.length && 'id' in rows[0]) await t.query(`SELECT setval(pg_get_serial_sequence('${tabla}','id'), (SELECT MAX(id) FROM ${tabla}))`);
    }
  });
  const fotos = path.join(carpeta, 'uploads');
  if (fs.existsSync(fotos)) { fs.mkdirSync(UPLOADS, { recursive: true }); fs.cpSync(fotos, UPLOADS, { recursive: true }); }
  return conteo;
}

let timer = null;
/** Respaldo diario automático: revisa cada hora y crea uno si hoy aún no hay. */
export function iniciarRespaldoDiario() {
  const revisar = async () => {
    try {
      const hoy = new Date().toISOString().slice(0, 10);
      if (!listarRespaldos().some((d) => d.startsWith(hoy))) await crearRespaldo();
    } catch (e) { console.error('[respaldo] error:', e.message); }
  };
  setTimeout(revisar, 10000);
  timer = setInterval(revisar, 3600 * 1000);
  timer.unref?.();
}
export const detenerRespaldoDiario = () => timer && clearInterval(timer);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , cmd, arg] = process.argv;
  await initDb();
  try {
    if (cmd === 'crear') console.log('Respaldo creado:', await crearRespaldo());
    else if (cmd === 'restaurar' && arg) console.log('Restaurado:', await restaurarRespaldo(arg));
    else console.log('Uso: node server/backup.js crear | restaurar <carpeta>');
  } finally { await closeDb(); }
}
