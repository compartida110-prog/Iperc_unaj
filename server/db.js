// Capa de base de datos.
// - Por defecto usa PGlite (PostgreSQL real compilado a WASM): no requiere instalar nada y guarda en ./data/pgdata.
// - Si defines DATABASE_URL (postgres://...), usa un servidor PostgreSQL normal con el mismo SQL.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');

let backend = null; // { query(sql, params), tx(fn), close() }
export let motor = 'pglite';

export async function initDb() {
  if (backend) return backend;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (process.env.DATABASE_URL) {
    const pg = (await import('pg')).default;
    // DATE como texto 'YYYY-MM-DD', números como Number
    pg.types.setTypeParser(1082, (v) => v);
    pg.types.setTypeParser(20, (v) => Number(v));
    pg.types.setTypeParser(1700, (v) => Number(v));
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    motor = 'postgres';
    backend = {
      query: async (sql, params = []) => (await pool.query(sql, params)).rows,
      exec: async (sql) => { await pool.query(sql); },
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await fn({ query: async (s, p = []) => (await c.query(s, p)).rows });
          await c.query('COMMIT');
          return r;
        } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite, types } = await import('@electric-sql/pglite');
    const dir = process.env.PGLITE_MEMORY ? undefined : path.join(DATA_DIR, 'pgdata');
    const db = new PGlite(dir, {
      parsers: { [types.DATE]: (v) => v, [types.INT8]: (v) => Number(v), [types.NUMERIC]: (v) => Number(v) },
    });
    await db.waitReady;
    motor = 'pglite';
    backend = {
      query: async (sql, params = []) => (await db.query(sql, params)).rows,
      exec: async (sql) => { await db.exec(sql); },
      tx: async (fn) => db.transaction(async (t) => fn({ query: async (s, p = []) => (await t.query(s, p)).rows })),
      close: () => db.close(),
    };
  }
  await aplicarSchema();
  return backend;
}

export async function aplicarSchema() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await backend.exec(schema);
}

export const query = (sql, params) => backend.query(sql, params);
export const one = async (sql, params) => (await backend.query(sql, params))[0] ?? null;
export const tx = (fn) => backend.tx(fn);
export const closeDb = () => backend?.close();
