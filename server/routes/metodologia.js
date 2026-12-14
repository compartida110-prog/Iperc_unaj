import express from 'express';
import { one, query, tx } from '../db.js';
import { ah, err, id as pid, texto } from '../util.js';
import { requerirRol } from '../auth.js';
import { auditar } from '../audit.js';
import { configMatriz5x5, configProducto, configSumaIndices, validarConfig } from '../risk.js';
import { camposCalculados } from '../lineas.js';

export const metodologiaRouter = express.Router();

metodologiaRouter.get('/', requerirRol('responsable_sst', 'admin', 'comite'), ah(async (_req, res) => {
  res.json(await query(`SELECT m.id, m.nombre, m.tipo, m.activa, m.config,
      (SELECT COUNT(*)::int FROM matrices x WHERE x.metodologia_id=m.id) AS matrices
    FROM metodologias m ORDER BY m.id`));
}));

metodologiaRouter.post('/', requerirRol('responsable_sst'), ah(async (req, res) => {
  const nombre = texto(req.body.nombre, { req: true, nombre: 'nombre', max: 120 });
  const base = req.body.base === 'producto' ? configProducto() : req.body.base === 'suma' ? configSumaIndices() : configMatriz5x5();
  const config = req.body.config ?? base;
  const errs = validarConfig(config);
  if (errs.length) throw err(400, errs.join('. '));
  if (await one('SELECT 1 FROM metodologias WHERE nombre=$1', [nombre])) throw err(409, 'Ya existe una metodología con ese nombre');
  const r = await one('INSERT INTO metodologias (nombre, tipo, config) VALUES ($1,$2,$3::jsonb) RETURNING id', [nombre, config.tipo, JSON.stringify(config)]);
  await auditar(null, req.user, 'crear', 'metodologia', r.id, { nombre, tipo: config.tipo });
  res.status(201).json({ id: r.id });
}));

// Editar escalas, umbrales, colores y etiquetas sin cambiar código (RF-28).
metodologiaRouter.put('/:id', requerirRol('responsable_sst'), ah(async (req, res) => {
  const mid = pid(req.params.id);
  const m = await one('SELECT * FROM metodologias WHERE id=$1', [mid]);
  if (!m) throw err(404, 'Metodología no encontrada');
  const config = req.body.config ?? m.config;
  if (config.tipo !== m.tipo) throw err(400, 'No se puede cambiar el tipo de una metodología; crea una nueva');
  const errs = validarConfig(config);
  if (errs.length) throw err(400, errs.join('. '));
  const nombre = texto(req.body.nombre ?? m.nombre, { req: true, nombre: 'nombre', max: 120 });
  let recalculadas = 0;
  await tx(async (t) => {
    await t.query('UPDATE metodologias SET nombre=$1, config=$2::jsonb WHERE id=$3', [nombre, JSON.stringify(config), mid]);
    // Las matrices en edición se recalculan; las aprobadas conservan su copia congelada.
    const lineas = await t.query(
      `SELECT l.* FROM iperc_lineas l JOIN matrices x ON x.id=l.matriz_id
       WHERE x.metodologia_id=$1 AND x.estado IN ('borrador','en_revision')`, [mid]);
    for (const l of lineas) {
      const c = camposCalculados(config, l);
      await t.query(
        `UPDATE iperc_lineas SET nivel_clave=$1, nivel_numero=$2, nivel_score=$3, nivel_res_clave=$4, nivel_res_numero=$5, nivel_res_score=$6 WHERE id=$7`,
        [c.nivel_clave, c.nivel_numero, c.nivel_score, c.nivel_res_clave, c.nivel_res_numero, c.nivel_res_score, l.id]);
      recalculadas++;
    }
    await auditar(t, req.user, 'editar', 'metodologia', mid, { nombre, lineas_recalculadas: recalculadas });
  });
  res.json({ ok: true, lineas_recalculadas: recalculadas });
}));

metodologiaRouter.post('/:id/activar', requerirRol('responsable_sst'), ah(async (req, res) => {
  const mid = pid(req.params.id);
  if (!(await one('SELECT 1 FROM metodologias WHERE id=$1', [mid]))) throw err(404, 'Metodología no encontrada');
  await tx(async (t) => {
    await t.query('UPDATE metodologias SET activa = (id = $1)', [mid]);
    await auditar(t, req.user, 'activar', 'metodologia', mid);
  });
  res.json({ ok: true });
}));
