import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { initDb, closeDb, ROOT, motor } from './db.js';
import { cargarUsuario, requerirSesion } from './auth.js';
import { HttpError } from './util.js';
import { sembrarSiVacia, asegurarMetodologias, renovarMuestraAntigua } from './seed.js';
import { iniciarTareas, detenerTareas } from './jobs.js';
import { iniciarRespaldoDiario, detenerRespaldoDiario } from './backup.js';
import { authRouter } from './routes/auth.js';
import { adminRouter } from './routes/admin.js';
import { estructuraRouter } from './routes/estructura.js';
import { catalogosRouter } from './routes/catalogos.js';
import { metodologiaRouter } from './routes/metodologia.js';
import { matricesRouter } from './routes/matrices.js';
import { reportesRouter } from './routes/reportes.js';
import { accionesRouter } from './routes/acciones.js';
import { inspeccionesRouter } from './routes/inspecciones.js';
import { dashboardRouter } from './routes/dashboard.js';
import { notificacionesRouter } from './routes/notificaciones.js';
import { archivosRouter } from './files.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function crearApp() {
  await initDb();
  const sembrada = await sembrarSiVacia();
  if (!sembrada && await renovarMuestraAntigua()) console.log('  Se reemplazaron los datos de muestra antiguos por el flujo de ejemplo nuevo (copia de la base anterior en data/).');
  else if (!sembrada) {
    const nuevas = await asegurarMetodologias();
    if (nuevas.length) console.log(`  Se agregaron metodologías: ${nuevas.join(', ')}. Ya se pueden elegir al crear una matriz.`);
  }

  const app = express();
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1); // detrás de Render/Fly: IP real del cliente
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"], 'script-src': ["'self'"], 'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:'], 'connect-src': ["'self'"], 'object-src': ["'none'"], 'frame-ancestors': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false, strictTransportSecurity: false,
  }));
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(cargarUsuario);

  // Estáticos: la interfaz, Chart.js local y el motor de riesgo compartido con el navegador.
  app.use('/vendor/chart.js', (_req, res) => res.sendFile(path.join(ROOT, 'node_modules/chart.js/dist/chart.umd.js')));
  app.use('/shared/risk.js', (_req, res) => res.type('js').sendFile(path.join(__dirname, 'risk.js')));
  app.use(express.static(path.join(ROOT, 'public'), { maxAge: '5m', index: 'index.html' }));

  const api = express.Router();
  api.use('/auth/login', rateLimit({ windowMs: 60_000, limit: Number(process.env.LOGIN_LIMIT) || 15, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos. Espera un minuto.' } }));
  api.use('/auth', authRouter);
  api.use(requerirSesion);
  api.use('/estructura', estructuraRouter);
  api.use('/catalogos', catalogosRouter);
  api.use('/metodologias', metodologiaRouter);
  api.use('/matrices', matricesRouter);
  api.use('/reportes', reportesRouter);
  api.use('/acciones', accionesRouter);
  api.use('/inspecciones', inspeccionesRouter);
  api.use('/notificaciones', notificacionesRouter);
  api.use('/archivos', archivosRouter);
  api.use('/', adminRouter);
  api.use('/', dashboardRouter);
  api.use((_req, _res, next) => next(new HttpError(404, 'Recurso no encontrado')));
  app.use('/api', api);

  // eslint-disable-next-line no-unused-vars
  app.use((e, req, res, _next) => {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
    if (e?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'El archivo supera los 8 MB' });
    if (e?.code === 'LIMIT_UNEXPECTED_FILE' || e?.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Demasiados archivos' });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    if (e?.code === '23505') return res.status(409).json({ error: 'Ya existe un registro con esos datos' });
    if (e?.code === '23503') return res.status(409).json({ error: 'Operación bloqueada: hay datos que dependen de este registro' });
    console.error(`[error] ${req.method} ${req.originalUrl}:`, e);
    res.status(500).json({ error: 'Ocurrió un error inesperado. Revisa la consola del servidor.' });
  });
  return { app, sembrada };
}

// Arranque normal (no cuando lo importan las pruebas)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { app, sembrada } = await crearApp();
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () => {
    console.log(`\n  Sistema IPERC UNAJ listo en http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`  Base de datos: ${motor === 'pglite' ? 'PostgreSQL embebido (PGlite)' + (process.env.PGLITE_MEMORY ? ' en memoria (modo prueba)' : ' en ./data/pgdata') : 'PostgreSQL (DATABASE_URL)'}`);
    if (sembrada && (process.env.SEED_DATOS ?? process.env.SEED_DEMO) !== '0') {
      console.log('  Se cargaron datos iniciales de muestra. Usuarios: admin@, presidente@, responsable@, jefe.planta@, jefe.textil@, jefe.alimentarias@, comite@, estudiante@ (…@unaj.local)');
      console.log('  Contraseña inicial: Unaj2026!  — cámbiala antes de usar datos reales.\n');
    }
  });
  iniciarTareas();
  iniciarRespaldoDiario();
  const cerrar = async () => { detenerTareas(); detenerRespaldoDiario(); server.close(); await closeDb(); process.exit(0); };
  process.on('SIGINT', cerrar);
  process.on('SIGTERM', cerrar);
  if (!fs.existsSync(path.join(ROOT, 'public', 'index.html'))) console.warn('  Aviso: falta public/index.html (la interfaz).');
}
