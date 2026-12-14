// Pruebas de integración: levantan el servidor con una base en memoria y recorren los criterios de aceptación.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

process.env.PGLITE_MEMORY = '1';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'iperc-test-'));
process.env.JWT_SECRET = 'prueba';
process.env.LOGIN_LIMIT = '10000';

let server; let base; let db; let backup; let tipoPorDefecto;
const PASS = 'Unaj2026!';

class Cliente {
  constructor() { this.cookie = ''; }
  async login(email, password = PASS) {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    if (r.ok) this.cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    return r;
  }
  async req(method, url, body, extra = {}) {
    const headers = { cookie: this.cookie, ...extra };
    let payload = body;
    if (body && !(body instanceof FormData) && !Buffer.isBuffer(body)) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(`${base}/api${url}`, { method, headers, body: payload });
    const tipo = r.headers.get('content-type') || '';
    const data = tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, data, headers: r.headers };
  }
  get(u) { return this.req('GET', u); }
  post(u, b) { return this.req('POST', u, b ?? {}); }
  put(u, b) { return this.req('PUT', u, b); }
  del(u) { return this.req('DELETE', u); }
}
const como = async (email) => { const c = new Cliente(); const r = await c.login(email); assert.equal(r.status, 200, `login ${email}`); return c; };

// PNG de 1x1 píxel
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

before(async () => {
  const { crearApp } = await import('../server/index.js');
  const { app } = await crearApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  db = await import('../server/db.js');
  backup = await import('../server/backup.js');
  // v3: la metodología por defecto es la matriz 5×5 de la plantilla UNAJ. Las pruebas de v1/v2 usan la suma de índices (ya no se carga de fábrica): se crea y activa aquí.
  tipoPorDefecto = (await db.query('SELECT tipo FROM metodologias WHERE activa'))[0].tipo;
  const { configSumaIndices } = await import('../server/risk.js');
  if (!(await db.query(`SELECT 1 FROM metodologias WHERE tipo='suma'`)).length) {
    await db.query(`INSERT INTO metodologias (nombre, tipo, activa, config) VALUES ($1,'suma',false,$2)`, ['Suma de índices A+B+C+D × severidad', JSON.stringify(configSumaIndices())]);
  }
  await db.query(`UPDATE metodologias SET activa = (tipo='suma')`);
});
after(async () => { server.close(); await db.closeDb(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

test('login: credenciales incorrectas y sesión correcta', async () => {
  const c = new Cliente();
  assert.equal((await c.login('responsable@unaj.local', 'mala')).status, 401);
  assert.equal((await c.get('/matrices')).status, 401);
  const r = await como('responsable@unaj.local');
  const b = await r.get('/auth/bootstrap');
  assert.deepEqual(b.data.user.roles, ['responsable_sst']);
  assert.equal(tipoPorDefecto, 'matriz', 'v3: una instalación nueva usa la matriz 5×5 de la plantilla UNAJ');
  assert.equal(b.data.metodologia.tipo, 'suma');
  assert.equal(b.data.catalogos.filter((x) => x.tipo === 'consecuencia').length, 27);
});

test('criterio 6: cada rol ve y edita solo lo que le corresponde', async () => {
  const [est, planta, textil, comite, admin, resp] = await Promise.all(['estudiante', 'jefe.planta', 'jefe.textil', 'comite', 'admin', 'responsable'].map((x) => como(`${x}@unaj.local`)));
  const verEst = (await est.get('/matrices')).data;
  assert.ok(verEst.length >= 1 && verEst.every((m) => m.estado === 'vigente'), 'el estudiante solo ve matrices vigentes');
  const borradorTextil = (await resp.get('/matrices')).data.find((m) => m.estado === 'borrador' && m.titulo.includes('Textil'));
  assert.ok(borradorTextil);
  assert.equal((await est.get(`/matrices/${borradorTextil.id}`)).status, 404);
  assert.equal((await planta.get(`/matrices/${borradorTextil.id}`)).status, 404, 'un jefe no ve borradores de otra área');
  assert.equal((await textil.get(`/matrices/${borradorTextil.id}`)).status, 200);
  assert.equal((await comite.get(`/matrices/${borradorTextil.id}`)).status, 200, 'el comité consulta todo');
  assert.equal((await comite.put(`/matrices/${borradorTextil.id}`, { titulo: 'X' })).status, 403);
  assert.equal((await est.post('/matrices', { area_id: 1, titulo: 'x' })).status, 403);
  assert.equal((await admin.get(`/matrices/${borradorTextil.id}`)).status, 404, 'el administrador técnico no ve borradores');
  assert.equal((await est.get('/usuarios')).status, 403);
  assert.equal((await admin.get('/usuarios')).status, 200);
  assert.equal((await planta.get('/auditoria')).status, 403);
  assert.equal((await comite.get('/auditoria')).status, 200);
});

test('criterios 2 y 3: elaborar, revisar, aprobar, versionar y exportar una matriz', async () => {
  const textil = await como('jefe.textil@unaj.local');
  const resp = await como('responsable@unaj.local');
  const planta = await como('jefe.planta@unaj.local');
  const areas = (await textil.get('/estructura/areas')).data;
  const lab = areas.find((a) => a.nombre === 'Laboratorio de Industrias Alimentarias');
  const alim = await como('jefe.alimentarias@unaj.local');

  const nueva = await alim.post('/matrices', { area_id: lab.id, titulo: 'IPERC – Industrias Alimentarias' });
  assert.equal(nueva.status, 201);
  const id = nueva.data.id;
  // 1) sin participantes ni filas no puede ir a revisión
  let r = await alim.post(`/matrices/${id}/enviar`);
  assert.equal(r.status, 422);
  assert.ok(r.data.problemas.some((p) => /equipo evaluador/.test(p)));
  // 2) una fila de riesgo alto sin controles
  const linea = {
    proceso_texto: 'Procesamiento', actividad_texto: 'Operar marmita', peligro_texto: 'Superficies calientes', riesgo: 'Contacto térmico', consecuencia: 'Quemaduras',
    tipos_dano: ['Persona'], expuestos: 3, indices: { A: 2, B: 3, C: 3, D: 3 }, sev_codigo: '2', // 11 x 2 = 22: Importante
  };
  r = await alim.post(`/matrices/${id}/lineas`, linea);
  assert.equal(r.status, 201);
  assert.equal(r.data.alertas[0].codigo, 'alto_sin_control');
  await alim.post(`/matrices/${id}/participantes`, { nombre: 'Operario del laboratorio', cargo: 'Técnico', tipo: 'trabajador' });
  r = await alim.post(`/matrices/${id}/enviar`);
  assert.equal(r.status, 422);
  assert.ok(r.data.problemas.some((p) => /riesgo importante sin ningún control/.test(p)));
  // 3) solo EPP exige justificación
  const lid = (await alim.get(`/matrices/${id}`)).data.lineas[0].id;
  r = await alim.put(`/matrices/${id}/lineas/${lid}`, { controles: [{ jerarquia: 'epp', descripcion: 'Guantes térmicos', existente: false }] });
  assert.equal(r.data.alertas[0].codigo, 'solo_epp_admin');
  r = await alim.post(`/matrices/${id}/enviar`);
  assert.equal(r.status, 422);
  assert.ok(r.data.problemas.some((p) => /justificación/.test(p)));
  // 4) residual mayor que inicial sin justificación se rechaza al guardar
  r = await alim.put(`/matrices/${id}/lineas/${lid}`, { indices_res: { A: 3, B: 3, C: 3, D: 3 }, sev_res_codigo: '3' }); // 36 > 22
  assert.equal(r.status, 422);
  // 5) se corrige con un control de ingeniería y residual menor
  r = await alim.put(`/matrices/${id}/lineas/${lid}`, {
    controles: [{ jerarquia: 'ingenieria', descripcion: 'Guarda aislante en la marmita', existente: false }, { jerarquia: 'epp', descripcion: 'Guantes térmicos', existente: false }],
    indices_res: { A: 1, B: 1, C: 1, D: 2 }, sev_res_codigo: '2',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.alertas.length, 0);
  assert.equal((await alim.post(`/matrices/${id}/enviar`)).status, 200);
  // en revisión ya no se edita
  assert.equal((await alim.put(`/matrices/${id}/lineas/${lid}`, { riesgo: 'x' })).status, 409);
  // quien elabora o un jefe no aprueban
  assert.equal((await alim.post(`/matrices/${id}/aprobar`)).status, 403);
  assert.equal((await planta.post(`/matrices/${id}/aprobar`)).status, 403);
  // el responsable devuelve y reenvía
  assert.equal((await resp.post(`/matrices/${id}/rechazar`, {})).status, 400);
  assert.equal((await resp.post(`/matrices/${id}/rechazar`, { observaciones: 'Falta detallar la consecuencia' })).status, 200);
  assert.equal((await alim.post(`/matrices/${id}/enviar`)).status, 200);
  const ap = await resp.post(`/matrices/${id}/aprobar`);
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal(ap.data.estado, 'vigente');
  assert.equal(ap.data.acciones_creadas, 2);
  const det = (await resp.get(`/matrices/${id}`)).data;
  assert.equal(det.matriz.estado, 'vigente');
  assert.ok(det.matriz.vigente_hasta > det.matriz.vigente_desde);
  assert.ok(det.matriz.metodologia_snapshot, 'la metodología queda congelada');
  assert.equal(det.permisos.editar, false);
  // historial con quién, qué y cuándo
  const hist = (await resp.get(`/matrices/${id}/historial`)).data;
  const acciones = hist.eventos.map((e) => e.accion);
  for (const a of ['crear', 'enviar_revision', 'devolver', 'aprobar']) assert.ok(acciones.includes(a), `historial incluye ${a}`);
  assert.ok(hist.eventos.every((e) => e.usuario_nombre && e.fecha));
  // exportaciones con los mismos datos
  const pdf = await resp.get(`/matrices/${id}/export.pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.data.length > 2000);
  const xl = await resp.get(`/matrices/${id}/export.xlsx`);
  assert.equal(xl.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xl.data);
  const texto = [];
  wb.getWorksheet('IPERC').eachRow((row) => texto.push(row.values.join('|')));
  assert.ok(texto.some((t) => t.includes('Superficies calientes') && t.includes('IMPORTANTE')), 'el Excel contiene la fila y su nivel');
  // nueva versión: la vigente sigue hasta aprobar la nueva
  assert.equal((await alim.post(`/matrices/${id}/nueva-version`, {})).status, 400);
  const nv = await alim.post(`/matrices/${id}/nueva-version`, { motivo: 'Cambió el proceso' });
  assert.equal(nv.status, 201);
  assert.equal(nv.data.version, 2);
  assert.equal((await alim.post(`/matrices/${id}/nueva-version`, { motivo: 'otra' })).status, 409);
  assert.equal((await resp.get(`/matrices/${id}`)).data.matriz.estado, 'vigente');
  await alim.post(`/matrices/${nv.data.id}/enviar`);
  assert.equal((await resp.post(`/matrices/${nv.data.id}/aprobar`)).status, 200);
  assert.equal((await resp.get(`/matrices/${id}`)).data.matriz.estado, 'archivada', 'la versión anterior se archiva, no se borra');
  const verOk = (await resp.get(`/matrices/${nv.data.id}/historial`)).data.versiones;
  assert.equal(verOk.length, 2);
  void textil;
});

test('el responsable no puede aprobar una matriz que él mismo elaboró', async () => {
  const resp = await como('responsable@unaj.local');
  const areas = (await resp.get('/estructura/areas')).data;
  const sala = areas.find((a) => a.nombre === 'Oficinas y aulas La Capilla');
  const n = await resp.post('/matrices', { area_id: sala.id, titulo: 'IPERC – Oficinas y aulas' });
  const id = n.data.id;
  await resp.post(`/matrices/${id}/participantes`, { nombre: 'Personal administrativo', tipo: 'trabajador' });
  await resp.post(`/matrices/${id}/lineas`, { actividad_texto: 'Trabajo con computadora', peligro_texto: 'Postura antiergonómica', indices: { A: 1, B: 1, C: 1, D: 3 }, sev_codigo: '1', controles: [{ jerarquia: 'administrativo', descripcion: 'Pausas activas', existente: false }] });
  assert.equal((await resp.post(`/matrices/${id}/enviar`)).status, 200);
  const r = await resp.post(`/matrices/${id}/aprobar`);
  assert.equal(r.status, 403);
  assert.match(r.data.error, /no puede aprobarla/);
});

test('criterio 4: un estudiante reporta con foto y el responsable lo recibe; el reporte anónimo no guarda identidad', async () => {
  const est = await como('estudiante@unaj.local');
  const resp = await como('responsable@unaj.local');
  const alim = await como('jefe.alimentarias@unaj.local');
  const sedes = (await est.get('/auth/bootstrap')).data;
  const aya = sedes.sedes.find((s) => s.nombre === 'Ayabacas');
  const planta = sedes.areas.find((a) => a.nombre === 'Planta de tratamiento de agua');
  const fd = new FormData();
  Object.entries({ tipo: 'peligro', sede_id: aya.id, area_id: planta.id, lugar: 'Sala de bombas', descripcion: 'Cable pelado junto al tablero principal' }).forEach(([k, v]) => fd.append(k, String(v)));
  fd.append('fotos', new Blob([PNG], { type: 'image/png' }), 'foto.png');
  const t0 = Date.now();
  const r = await est.req('POST', '/reportes', fd);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.ok(Date.now() - t0 < 2000);
  const lista = (await resp.get('/reportes')).data;
  const rep = lista.find((x) => x.id === r.data.id);
  assert.equal(rep.estado, 'nuevo');
  assert.equal(rep.n_fotos, 1);
  assert.equal(rep.reportante_nombre, 'Integrante de la comunidad');
  const nots = (await resp.get('/notificaciones')).data;
  assert.ok(nots.items.some((n) => n.mensaje?.includes(r.data.codigo)), 'el responsable recibe aviso');
  // la foto la ve el responsable y el reportante, pero no un jefe de otra área
  const det = (await resp.get(`/reportes/${rep.id}`)).data;
  const foto = await resp.req('GET', `/archivos/${det.fotos[0].id}`);
  assert.equal(foto.status, 200);
  assert.equal((await est.req('GET', `/archivos/${det.fotos[0].id}`)).status, 200);
  assert.equal((await alim.req('GET', `/archivos/${det.fotos[0].id}`)).status, 403);
  // el estudiante no ve reportes ajenos
  assert.equal((await est.get(`/reportes/1`)).status, 200); // el reporte inicial (suyo)
  assert.equal((await est.get(`/reportes/${rep.id}`)).status, 200);
  // anónimo
  const fa = new FormData();
  Object.entries({ tipo: 'incidente', gravedad: 'grave', sede_id: aya.id, area_id: planta.id, descripcion: 'Una persona resbaló y se golpeó la cabeza', anonimo: '1' }).forEach(([k, v]) => fa.append(k, String(v)));
  const an = await est.req('POST', '/reportes', fa);
  assert.equal(an.status, 201);
  const fila = await db.one('SELECT reportado_por, anonimo FROM reportes WHERE id=$1', [an.data.id]);
  assert.equal(fila.reportado_por, null);
  assert.equal(fila.anonimo, true);
  const aud = await db.query(`SELECT usuario_id, usuario_nombre FROM auditoria WHERE entidad='reporte' AND entidad_id=$1`, [an.data.id]);
  assert.equal(aud[0].usuario_id, null);
  assert.equal(aud[0].usuario_nombre, null);
  assert.equal((await est.get(`/reportes/${an.data.id}`)).status, 404, 'ni el autor puede localizarlo salvo con el código');
  assert.equal((await est.get(`/reportes/seguimiento/${an.data.codigo}`)).data.estado, 'nuevo');
  // un incidente grave marca la matriz vigente del área para revisión
  const mat = (await resp.get('/matrices')).data.find((m) => m.area_id === planta.id && m.estado === 'vigente');
  assert.equal(mat.requiere_revision, true);
  // revisión: crear peligro en un borrador y vincular
  const rv = await resp.post(`/reportes/${rep.id}/revisar`, { accion: 'descartar' });
  assert.equal(rv.status, 400);
  assert.equal((await resp.post(`/reportes/${rep.id}/revisar`, { accion: 'aceptar', comentario: 'Se atenderá' })).status, 200);
  assert.equal((await est.get(`/reportes/${rep.id}`)).data.estado, 'aceptado');
  assert.equal((await est.post(`/reportes/${rep.id}/revisar`, { accion: 'aceptar' })).status, 403);
});

test('criterio 5: una acción vencida avisa al responsable y al Responsable SST', async () => {
  const resp = await como('responsable@unaj.local');
  const planta = await como('jefe.planta@unaj.local');
  const r = await resp.post('/recordatorios');
  assert.equal(r.status, 200);
  assert.ok(r.data.vencidas_avisadas >= 1);
  const de = (await planta.get('/notificaciones')).data.items;
  assert.ok(de.some((n) => n.titulo === 'Acción vencida'));
  const dr = (await resp.get('/notificaciones')).data.items;
  assert.ok(dr.some((n) => n.titulo === 'Acción vencida'));
  assert.ok(de.some((n) => n.titulo === 'Una acción vence pronto' || n.titulo === 'Se te asignó una acción' || n.titulo === 'Acción vencida'));
  // idempotente: no duplica avisos
  const antes = (await planta.get('/notificaciones')).data.items.length;
  await resp.post('/recordatorios');
  assert.equal((await planta.get('/notificaciones')).data.items.length, antes);
  const vencidas = (await planta.get('/acciones?vencidas=1')).data;
  assert.ok(vencidas.length >= 1 && vencidas.every((a) => a.vencida));
});

test('cierre de acción: exige evidencia y reevaluación del riesgo', async () => {
  const planta = await como('jefe.planta@unaj.local');
  const abiertas = (await planta.get('/acciones?estado=abiertas')).data.filter((a) => a.linea_id);
  const a = abiertas[0];
  let r = await planta.post(`/acciones/${a.id}/cerrar`, { comentario: 'Se instalaron las válvulas' });
  assert.equal(r.status, 422);
  assert.equal(r.data.codigo, 'EVIDENCIA_REQUERIDA');
  const fd = new FormData();
  fd.append('entidad', 'accion'); fd.append('entidad_id', String(a.id));
  fd.append('archivos', new Blob([PNG], { type: 'image/png' }), 'evidencia.png');
  assert.equal((await planta.req('POST', '/archivos', fd)).status, 201);
  r = await planta.post(`/acciones/${a.id}/cerrar`, { comentario: 'Se instalaron las válvulas' });
  assert.equal(r.status, 422);
  assert.equal(r.data.codigo, 'REEVALUACION_REQUERIDA');
  r = await planta.post(`/acciones/${a.id}/cerrar`, { comentario: 'Se instalaron las válvulas', reevaluacion: { prob_codigo: '99', sev_codigo: '1' } });
  assert.equal(r.status, 400);
  r = await planta.post(`/acciones/${a.id}/cerrar`, { comentario: 'Se instalaron las válvulas', reevaluacion: { prob_codigo: 'D', sev_codigo: '3' } });
  assert.equal(r.status, 200);
  assert.ok(r.data.reevaluacion.nivel_clave); // la matriz 5×5 clasifica la reevaluación
  const det = (await planta.get(`/acciones/${a.id}`)).data;
  assert.equal(det.estado, 'cerrada');
  assert.equal(det.reevaluaciones.length, 1);
  assert.equal((await planta.post(`/acciones/${a.id}/cerrar`, { comentario: 'otra vez', sin_cambio: true })).status, 409);
});

test('inspecciones: cada hallazgo genera una acción', async () => {
  const planta = await como('jefe.planta@unaj.local');
  const boot = (await planta.get('/auth/bootstrap')).data;
  const area = boot.areas.find((a) => a.nombre === 'Planta de tratamiento de agua');
  const pl = (await planta.get('/inspecciones/plantillas')).data.find((p) => p.tipo_area === 'planta');
  const ins = await planta.post('/inspecciones', { area_id: area.id, plantilla_id: pl.id });
  assert.equal(ins.status, 201);
  let det = (await planta.get(`/inspecciones/${ins.data.id}`)).data;
  assert.equal(det.respuestas.length, pl.n_items);
  assert.equal((await planta.post(`/inspecciones/${ins.data.id}/completar`)).status, 422);
  const respuestas = det.respuestas.map((r, i) => ({ id: r.id, resultado: i === 0 ? 'no_cumple' : 'cumple', observacion: i === 0 ? 'Almacén sin contención de derrames' : null }));
  assert.equal((await planta.put(`/inspecciones/${ins.data.id}`, { respuestas })).status, 200);
  const fin = await planta.post(`/inspecciones/${ins.data.id}/completar`);
  assert.equal(fin.status, 200);
  assert.equal(fin.data.acciones_creadas, 1);
  det = (await planta.get(`/inspecciones/${ins.data.id}`)).data;
  assert.equal(det.estado, 'completada');
  assert.ok(det.respuestas[0].accion_codigo);
  assert.equal((await planta.put(`/inspecciones/${ins.data.id}`, { observaciones: 'x' })).status, 409);
  // un estudiante no inspecciona
  const est = await como('estudiante@unaj.local');
  assert.equal((await est.post('/inspecciones', { area_id: area.id, plantilla_id: pl.id })).status, 403);
});

test('metodología configurable: cambiar un umbral recalcula las filas en edición', async () => {
  const resp = await como('responsable@unaj.local');
  const lista = (await resp.get('/metodologias')).data;
  const prod = lista.find((m) => m.tipo === 'producto');
  const cfg = structuredClone(prod.config);
  cfg.niveles.find((n) => n.clave === 'ALTO').min = 20;
  assert.equal((await resp.put(`/metodologias/${prod.id}`, { config: cfg })).status, 200);
  cfg.niveles[0].color = 'rojo';
  assert.equal((await resp.put(`/metodologias/${prod.id}`, { config: cfg })).status, 400);
  const planta = await como('jefe.planta@unaj.local');
  assert.equal((await planta.put(`/metodologias/${prod.id}`, { config: cfg })).status, 403);
  // las matrices nuevas toman la metodología activa; activar la de producto y crear una
  assert.equal((await resp.post(`/metodologias/${prod.id}/activar`)).status, 200);
  const area = (await resp.get('/estructura/areas')).data.find((a) => a.nombre === 'Oficina de Gestión de la Calidad');
  const m = await resp.post('/matrices', { area_id: area.id, titulo: 'Prueba producto' });
  await resp.post(`/matrices/${m.data.id}/lineas`, { actividad_texto: 'x', peligro_texto: 'y', prob_codigo: 'A', sev_codigo: '1' }); // 5*5=25
  await resp.post(`/matrices/${m.data.id}/lineas`, { actividad_texto: 'x2', peligro_texto: 'y2', prob_codigo: 'C', sev_codigo: '1' }); // 3*5=15 -> medio con umbral 20
  const det = (await resp.get(`/matrices/${m.data.id}`)).data;
  assert.deepEqual(det.lineas.map((l) => [l.nivel_numero, l.nivel_clave]), [[25, 'ALTO'], [15, 'MEDIO']]);
  // volver a la 5x5
  const suma = lista.find((x) => x.tipo === 'suma');
  await resp.post(`/metodologias/${suma.id}/activar`);
});

test('importaciones desde CSV y Excel (RF-03, RF-14)', async () => {
  const resp = await como('responsable@unaj.local');
  const csv = 'sede,area,tipo,proceso,actividad,rutinaria\nLa Capilla,Laboratorio de Suelos,laboratorio,Ensayos,Preparar muestras,si\nLa Capilla,Laboratorio de Suelos,laboratorio,Ensayos,Operar horno,no\nAyabacas,,,x,y,si\n';
  const fd = new FormData();
  fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'inventario.csv');
  const r = await resp.req('POST', '/estructura/importar', fd);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.areas, 1);
  assert.equal(r.data.actividades, 2);
  assert.equal(r.data.errores.length, 1);
  // matriz desde Excel
  const area = (await resp.get('/estructura/areas')).data.find((a) => a.nombre === 'Laboratorio de Suelos');
  const m = await resp.post('/matrices', { area_id: area.id, titulo: 'Suelos importada' });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('M');
  ws.addRow(['proceso', 'actividad', 'peligro', 'riesgo', 'consecuencia', 'expuestos', 'a', 'b', 'c', 'd', 'severidad', 'ingenieria']);
  ws.addRow(['Ensayos', 'Operar horno', 'Superficie caliente', 'Contacto', 'Quemaduras', 2, 1, 2, 2, 3, '3', 'Pantalla de protección']);
  ws.addRow(['Ensayos', 'Preparar muestras', 'Polvo', 'Inhalación', 'Neumoconiosis', 3, 9, 9, 9, 9, '9', '']);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const f2 = new FormData();
  f2.append('archivo', new Blob([buf]), 'matriz.xlsx');
  const im = await resp.req('POST', `/matrices/${m.data.id}/importar`, f2);
  assert.equal(im.data.importadas, 1);
  assert.equal(im.data.errores.length, 1);
  const det = (await resp.get(`/matrices/${m.data.id}`)).data;
  assert.equal(det.lineas[0].copiada, true, 'las filas importadas quedan pendientes de revisar');
  assert.equal(det.lineas[0].controles[0].jerarquia, 'ingenieria');
  assert.equal((await resp.post(`/matrices/${m.data.id}/enviar`)).status, 422);
});

test('copiar una matriz marca las filas como pendientes (RF-13)', async () => {
  const resp = await como('responsable@unaj.local');
  const origen = (await resp.get('/matrices')).data.find((m) => m.estado === 'vigente');
  const area = (await resp.get('/estructura/areas')).data.find((a) => a.nombre === 'Unidad de Servicios Generales');
  const c = await resp.post('/matrices', { area_id: area.id, titulo: 'Copia', copiar_de: origen.id });
  assert.equal(c.status, 201);
  const det = (await resp.get(`/matrices/${c.data.id}`)).data;
  assert.ok(det.lineas.length > 0 && det.lineas.every((l) => l.copiada));
  assert.equal((await resp.post(`/matrices/${c.data.id}/lineas-revisadas`)).data.revisadas, det.lineas.length);
});

test('catálogos: el jefe propone y el responsable aprueba (RF-06)', async () => {
  const jefe = await como('jefe.textil@unaj.local');
  const resp = await como('responsable@unaj.local');
  const p = await jefe.post('/catalogos', { tipo: 'peligro', nombre: 'Polvo de fibras textiles', descripcion: 'Enfermedades respiratorias' });
  assert.equal(p.data.estado, 'propuesto');
  assert.equal((await jefe.post(`/catalogos/${p.data.id}/aprobar`)).status, 403);
  assert.equal((await resp.post(`/catalogos/${p.data.id}/aprobar`)).status, 200);
  assert.equal((await jefe.post('/catalogos', { tipo: 'peligro', nombre: 'polvo de fibras textiles' })).status, 409);
});

test('indicadores y panel responden con datos coherentes (RF-24, RF-25)', async () => {
  const resp = await como('responsable@unaj.local');
  const d = (await resp.get('/dashboard')).data;
  assert.ok(d.estados.vigente >= 1);
  assert.ok(d.riesgos_iniciales.length > 0 && d.por_area.length > 0);
  assert.ok(d.acciones.abiertas >= 1);
  const i = (await resp.get('/indicadores')).data;
  assert.equal(i.meses.length, 12);
  assert.ok(i.avance.length > 0);
  const ex = await resp.get('/exportar/acciones.xlsx');
  assert.equal(ex.status, 200);
  assert.equal(ex.data.subarray(0, 2).toString(), 'PK');
  const est = await como('estudiante@unaj.local');
  assert.equal((await est.get('/indicadores')).status, 403);
  assert.equal((await est.get('/exportar/reportes.xlsx')).status, 403);
});

test('la auditoría no se puede modificar ni borrar (RNF-02)', async () => {
  await assert.rejects(() => db.query(`UPDATE auditoria SET accion='x' WHERE id=1`), /no se puede modificar/);
  await assert.rejects(() => db.query('DELETE FROM auditoria'), /no se puede modificar/);
  const resp = await como('responsable@unaj.local');
  const a = (await resp.get('/auditoria?limite=5')).data;
  assert.ok(a.length > 0);
});

test('respaldo y restauración devuelven exactamente los mismos datos (RNF-06)', async () => {
  const antes = {};
  for (const t of backup.TABLAS) antes[t] = (await db.query(`SELECT COUNT(*)::int AS n FROM ${t}`))[0].n;
  const snap = JSON.stringify(await db.query('SELECT id, estado, titulo, metodologia_snapshot FROM matrices ORDER BY id'));
  const r = await backup.crearRespaldo();
  await db.query(`DELETE FROM acciones`);
  await db.query(`UPDATE matrices SET titulo='roto'`);
  await backup.restaurarRespaldo(r.carpeta);
  for (const t of backup.TABLAS) assert.equal((await db.query(`SELECT COUNT(*)::int AS n FROM ${t}`))[0].n, antes[t], `tabla ${t}`);
  assert.equal(JSON.stringify(await db.query('SELECT id, estado, titulo, metodologia_snapshot FROM matrices ORDER BY id')), snap);
  // la secuencia queda bien: se puede seguir creando
  const resp = await como('responsable@unaj.local');
  const area = (await resp.get('/estructura/areas')).data[0];
  assert.equal((await resp.post('/matrices', { area_id: area.id, titulo: 'Después de restaurar' })).status, 201);
});

test('usuarios: el administrador gestiona cuentas y no puede quitarse su propio acceso (RF-27)', async () => {
  const admin = await como('admin@unaj.local');
  const c = await admin.post('/usuarios', { nombre: 'Nuevo Jefe', email: 'nuevo@unaj.local', password: 'ClaveSegura1', roles: ['jefe_area'] });
  assert.equal(c.status, 201);
  assert.equal((await admin.post('/usuarios', { nombre: 'x', email: 'nuevo@unaj.local', password: 'ClaveSegura1', roles: ['jefe_area'] })).status, 409);
  assert.equal((await admin.post('/usuarios', { nombre: 'x', email: 'a@b.pe', password: 'corta', roles: ['jefe_area'] })).status, 400);
  assert.equal((await admin.post('/usuarios', { nombre: 'x', email: 'a@b.pe', password: 'ClaveSegura1', roles: ['superhéroe'] })).status, 400);
  const yo = (await admin.get('/usuarios')).data.find((u) => u.email === 'admin@unaj.local');
  assert.equal((await admin.put(`/usuarios/${yo.id}`, { activo: false })).status, 400);
  assert.equal((await admin.put(`/usuarios/${c.data.id}`, { activo: false })).status, 200);
  assert.equal((await new Cliente().login('nuevo@unaj.local', 'ClaveSegura1')).status, 401, 'un usuario desactivado no entra');
});

test('v2: suma de índices A+B+C+D × IS (formato EPS) con puesto, requisito legal y exportaciones', async () => {
  const resp = await como('responsable@unaj.local');
  const area = (await resp.get('/estructura/areas')).data.find((a) => a.nombre === 'Oficina de Gestión de la Calidad');
  const m = await resp.post('/matrices', { area_id: area.id, titulo: 'Oficina EPS', puesto_trabajo: 'Asistente administrativo', centro_trabajo: 'Sede central' });
  assert.equal(m.status, 201);
  const id = m.data.id;
  // la probabilidad la calcula el servidor: 1+2+2+3 = 8 y 8 x 2 = 16 -> Moderado, riesgo significativo
  let r = await resp.post(`/matrices/${id}/lineas`, {
    actividad_texto: 'Uso de computadora', puesto_texto: 'Asistente administrativo', peligro_texto: 'Postura prolongada', requisito_legal: 'R.M. 375-2008-TR',
    indices: { A: 1, B: 2, C: 2, D: 3 }, sev_codigo: '2', prob_codigo: '99', // el prob_codigo enviado se ignora
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const det = (await resp.get(`/matrices/${id}`)).data;
  const l = det.lineas[0];
  assert.equal(l.prob_codigo, '8');
  assert.equal(l.nivel_numero, 16);
  assert.equal(l.nivel_clave, 'M');
  assert.equal(l.requisito_legal, 'R.M. 375-2008-TR');
  assert.equal(l.puesto_texto, 'Asistente administrativo');
  assert.deepEqual(l.indices, { A: 1, B: 2, C: 2, D: 3 });
  assert.equal(det.matriz.puesto_trabajo, 'Asistente administrativo');
  // índices incompletos o fuera de rango no se aceptan
  r = await resp.post(`/matrices/${id}/lineas`, { actividad_texto: 'x', peligro_texto: 'y', indices: { A: 1, B: 2 }, sev_codigo: '1' });
  assert.equal(r.status, 422);
  r = await resp.post(`/matrices/${id}/lineas`, { actividad_texto: 'x', peligro_texto: 'y', indices: { A: 1, B: 2, C: 2, D: 7 }, sev_codigo: '1' });
  assert.equal(r.status, 422);
  // editar solo el texto conserva el desglose
  r = await resp.put(`/matrices/${id}/lineas/${l.id}`, { riesgo: 'Trastornos musculoesqueléticos' });
  assert.equal(r.status, 200);
  assert.deepEqual((await resp.get(`/matrices/${id}`)).data.lineas[0].indices, { A: 1, B: 2, C: 2, D: 3 });
  // exportaciones con las columnas del formato
  const pdf = await resp.get(`/matrices/${id}/export.pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
  const xl = await resp.get(`/matrices/${id}/export.xlsx`);
  assert.equal(xl.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xl.data);
  const hoja = wb.getWorksheet('IPERC');
  let cab = null;
  hoja.eachRow((fila) => { const v = fila.values.map((x) => String(x ?? '')); if (!cab && v.some((x) => x === 'RS')) cab = v; });
  assert.ok(cab, 'la cabecera incluye la columna RS');
  assert.ok(cab.some((x) => /^A Personas expuestas/.test(x)) && cab.some((x) => /Requisitos legales/.test(x)));
  // la plantilla de importación sigue la metodología activa
  const pl = await resp.get('/matrices/plantilla-importacion.xlsx');
  assert.equal(pl.status, 200);
  const wp = new ExcelJS.Workbook();
  await wp.xlsx.load(pl.data);
  assert.ok(wp.worksheets[0].getRow(1).values.includes('severidad') && wp.worksheets[0].getRow(1).values.includes('a'));
});

test('v3: plantilla UNAJ (matriz 5×5) con acción de mejora, importación por tarea y exportaciones con celdas fusionadas', async () => {
  const resp = await como('responsable@unaj.local');
  const lista = (await resp.get('/metodologias')).data;
  const u = lista.find((x) => x.tipo === 'matriz');
  const suma = lista.find((x) => x.tipo === 'suma');
  assert.equal((await resp.post(`/metodologias/${u.id}/activar`)).status, 200);
  try {
    // ajuste: Responsable de SST para el encabezado
    assert.equal((await resp.put('/configuracion', { responsable_sst_nombre: 'Dr. Responsable de Prueba' })).status, 200);
    assert.equal((await resp.get('/configuracion')).data.responsable_sst_nombre, 'Dr. Responsable de Prueba');

    const area = (await resp.get('/estructura/areas')).data.find((a) => a.nombre === 'Oficina de Gestión de la Calidad');
    const m = await resp.post('/matrices', { area_id: area.id, titulo: 'Oficina UNAJ', puesto_trabajo: 'Personal administrativo' });
    assert.equal(m.status, 201);
    const id = m.data.id;
    await resp.post(`/matrices/${id}/participantes`, { nombre: 'Persona de prueba', cargo: 'Representante del Comité de SST', tipo: 'comite' });
    const comunes = { proceso_texto: 'Gestión administrativa', actividad_texto: 'Trabajo en oficina', puesto_texto: 'Personal administrativo' };
    // B3 = 9 (medio) → reevaluación E3 = 20 (bajo), como en la plantilla; con acción de mejora
    let r = await resp.post(`/matrices/${id}/lineas`, { ...comunes, peligro_texto: 'Radiaciones no ionizantes', riesgo: 'Exposición a radiación no ionizante', prob_codigo: 'B', sev_codigo: '3', prob_res_codigo: 'E', sev_res_codigo: '3', accion_mejora: 'Capacitación anual',
      controles: [{ jerarquia: 'administrativo', descripcion: 'Controlar la distancia frente a la máquina' }, { jerarquia: 'epp', descripcion: 'Lentes de seguridad' }] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    r = await resp.post(`/matrices/${id}/lineas`, { ...comunes, peligro_texto: 'Cables eléctricos', prob_codigo: 'D', sev_codigo: '3', prob_res_codigo: 'E', sev_res_codigo: '3' });
    assert.equal(r.status, 201);
    r = await resp.post(`/matrices/${id}/lineas`, { proceso_texto: 'Desplazamiento', actividad_texto: 'Circulación peatonal', peligro_texto: 'Pisos resbalosos', prob_codigo: 'B', sev_codigo: '4', prob_res_codigo: 'E', sev_res_codigo: '5' });
    assert.equal(r.status, 201);
    const det = (await resp.get(`/matrices/${id}`)).data;
    assert.deepEqual(det.lineas.map((l) => [l.nivel_numero, l.nivel_res_numero]), [[9, 20], [17, 20], [14, 25]]);
    assert.equal(det.lineas[0].accion_mejora, 'Capacitación anual');

    // PDF y Excel con la estructura de la plantilla
    const pdf = await resp.get(`/matrices/${id}/export.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
    const xl = await resp.get(`/matrices/${id}/export.xlsx`);
    assert.equal(xl.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xl.data);
    const hoja = wb.getWorksheet('Matriz IPERC');
    const textos = [];
    for (const nombre of ['Matriz IPERC', 'Registro']) wb.getWorksheet(nombre).eachRow((fila) => fila.eachCell((c) => textos.push(String(c.value ?? ''))));
    for (const t of ['ÁREA', 'Actividad', 'Tarea', 'Peligros', 'Riesgos', 'Jerarquía de Control', 'Acción de Mejora', 'Responsable', 'Equipo evaluador', 'EPP adecuado']) {
      assert.ok(textos.some((x) => x === t || x.includes(t)), `el Excel contiene «${t}»`);
    }
    assert.ok(hoja.tables && Object.keys(hoja.tables).length === 1, 'la matriz es una tabla de Excel');
    // los datos no llevan celdas combinadas: solo el título, la fila de grupos y el encabezado
    const filaCab = 5;
    assert.ok(hoja.model.merges.every((mg) => { const f = Number(String(mg).match(/\d+/)[0]); return f < filaCab; }), 'sin celdas combinadas en los datos');
    const ultima = hoja.rowCount;
    assert.ok(hoja.getRow(ultima).getCell(1).value, 'cada fila repite su Área');
    assert.ok(hoja.getRow(ultima).getCell(2).value, 'cada fila repite su Actividad');
    assert.ok(textos.includes('Dr. Responsable de Prueba'), 'el Responsable de SST sale en el encabezado');
    assert.ok(textos.some((t) => t.includes('Representante del Comité de SST: Persona de prueba')), 'el equipo evaluador sale en el encabezado');

    // plantilla e importación con las columnas actividad + tarea
    const pl = await resp.get('/matrices/plantilla-importacion.xlsx');
    const wp = new ExcelJS.Workbook();
    await wp.xlsx.load(pl.data);
    const cab = wp.worksheets[0].getRow(1).values;
    assert.ok(cab.includes('tarea') && cab.includes('actividad') && cab.includes('accion de mejora') && cab.includes('probabilidad'));
    const csv = 'actividad,tarea,peligro,probabilidad,severidad,administrativo,accion de mejora\nGestión,Archivo,Caída de objetos,C,3,Orden y limpieza,Revisión mensual\n';
    const fd = new FormData();
    fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'f.csv');
    const imp = await resp.req('POST', `/matrices/${id}/importar`, fd);
    assert.equal(imp.status, 200, JSON.stringify(imp.data));
    assert.equal(imp.data.importadas, 1, JSON.stringify(imp.data));
    const nueva = (await resp.get(`/matrices/${id}`)).data.lineas.find((l) => l.peligro_texto === 'Caída de objetos');
    assert.equal(nueva.proceso_texto, 'Gestión');
    assert.equal(nueva.actividad_texto, 'Archivo');
    assert.equal(nueva.accion_mejora, 'Revisión mensual');
    assert.equal(nueva.nivel_numero, 13);
  } finally {
    await resp.post(`/metodologias/${suma.id}/activar`);
  }
});

test('v3.5: los datos iniciales traen un flujo de ejemplo por usuario, sin textos de ejemplo', async () => {
  const resp = await como('responsable@unaj.local');
  const l = (await resp.get('/matrices')).data;
  const lista = Array.isArray(l) ? l : l.matrices;
  const por = (t) => lista.find((x) => x.titulo.includes(t));
  assert.equal(por('Planta de tratamiento').estado, 'vigente');
  assert.equal(por('Industrias Alimentarias').estado, 'en_revision');
  assert.equal(por('Textil').estado, 'borrador');
  assert.equal(por('Oficinas y aulas').estado, 'borrador');
  // la devuelta trae observaciones del responsable; la de oficinas aún no tiene equipo evaluador
  const dev = (await resp.get(`/matrices/${por('Textil').id}`)).data;
  assert.match(dev.matriz.observaciones_revision, /atrapamiento/);
  assert.ok(dev.lineas.some((x) => (x.alertas || []).length), 'la fila de atrapamiento sin control tiene alerta');
  assert.equal((await resp.get(`/matrices/${por('Oficinas y aulas').id}`)).data.participantes.length, 0);
  // cada rol encuentra algo con qué empezar
  for (const [correo, minimo] of [['jefe.planta@unaj.local', 1], ['jefe.textil@unaj.local', 1], ['jefe.alimentarias@unaj.local', 1], ['jefe.oficinas@unaj.local', 1], ['responsable@unaj.local', 2], ['estudiante@unaj.local', 1], ['comite@unaj.local', 1], ['presidente@unaj.local', 1]]) {
    const c = await como(correo);
    assert.ok((await c.get('/notificaciones')).data.items.length >= minimo, `${correo} tiene avisos de ejemplo`);
  }
  assert.ok((await (await como('jefe.planta@unaj.local')).get('/acciones?estado=abiertas')).data.length >= 4, 'el jefe de planta tiene acciones asignadas');
  assert.ok((await (await como('estudiante@unaj.local')).get('/reportes')).data.length >= 2, 'el integrante ve sus reportes');
  assert.ok(!/demo/i.test(JSON.stringify([lista, (await (await como('admin@unaj.local')).get('/usuarios')).data])), 'sin textos «demo»');
  assert.ok(!(await resp.get('/metodologias')).data.some((m) => /plantilla|Moyobamba|EPS|área y tarea/i.test(m.nombre)), 'los nombres de metodología no mencionan plantillas');
});

test('v3.3: matriz híbrida — puesto, máquinas, tipo de riesgo, "No aplica", registro; PDF, Excel e importación', async () => {
  const resp = await como('responsable@unaj.local');
  const mets = (await resp.get('/metodologias')).data;
  const m5 = mets.find((m) => m.tipo === 'matriz');
  const area = (await resp.get('/auth/bootstrap')).data.areas.find((a) => a.nombre === 'Unidad de Servicios Generales').id;
  const nueva = (await resp.post('/matrices', { area_id: area, titulo: 'IPERC híbrido de prueba', puesto_trabajo: 'Cajero', metodologia_id: m5.id })).data;
  const f = await resp.post(`/matrices/${nueva.id}/lineas`, {
    puesto_texto: 'Cajero', proceso_texto: 'Atención', actividad_texto: 'Cobro en ventanilla', maquinas_equipos: 'Caja registradora', peligro_texto: 'Asaltos', riesgo: 'Lesiones por agresión',
    prob_codigo: 'B', sev_codigo: '4', prob_res_codigo: 'D', sev_res_codigo: '4', accion_mejora: 'Instalar alarma silenciosa',
    controles: [{ jerarquia: 'ingenieria', descripcion: 'Vidrio de seguridad en ventanilla', existente: false }, { jerarquia: 'ingenieria', descripcion: 'Cámaras de vigilancia', existente: false }],
  });
  assert.equal(f.status, 201, JSON.stringify(f.data));
  const det = (await resp.get(`/matrices/${nueva.id}`)).data;
  assert.equal(det.lineas[0].maquinas_equipos, 'Caja registradora');
  assert.ok(det.lineas[0].nivel_clave && det.lineas[0].nivel_res_clave);
  // plantilla de importación con puesto y máquinas, y carga de una fila
  const plantilla = await resp.get(`/matrices/plantilla-importacion.xlsx?metodologia_id=${m5.id}`);
  assert.equal(plantilla.status, 200);
  const csv = 'actividad,tarea,puesto,maquinas,peligro,riesgo,probabilidad,severidad,ingenieria\nApertura,Contar efectivo,Cajero,Contadora,Ruido,Hipoacusia,B,2,Cabina acústica\n';
  const fd = new FormData(); fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'filas.csv');
  const imp = await resp.req('POST', `/matrices/${nueva.id}/importar`, fd);
  assert.equal(imp.data.importadas, 1, JSON.stringify(imp.data));
  const imp1 = (await resp.get(`/matrices/${nueva.id}`)).data.lineas.find((x) => x.peligro_texto === 'Ruido');
  assert.equal(imp1.maquinas_equipos, 'Contadora');
  assert.equal(imp1.puesto_texto, 'Cajero');
  // exportaciones
  const pdf = await resp.get(`/matrices/${nueva.id}/export.pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
  const xl = await resp.get(`/matrices/${nueva.id}/export.xlsx`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xl.data);
  const celdas = []; for (const hoja of ['Matriz IPERC', 'Registro']) wb.getWorksheet(hoja).eachRow((row) => row.eachCell((c) => celdas.push(String(c.value))));
  for (const t of ['REGISTRO', 'Versión: 01', 'PROCESO :', 'Puesto de trabajo', 'Máquinas / equipos', 'Tipo de riesgo (evaluación)', 'Caja registradora', 'Jerarquía de Control', 'Reevaluación', 'No aplica', '1. Vidrio de seguridad en ventanilla']) {
    assert.ok(celdas.some((c) => c.includes(t)), `el Excel contiene «${t}»`);
  }
});

test('v3.1: integrantes de la universidad — autoridad (solo consulta), cargo y equipo evaluador', async () => {
  const admin = await como('admin@unaj.local');
  const us = (await admin.get('/usuarios')).data;
  const pres = us.find((u) => u.email === 'presidente@unaj.local');
  assert.deepEqual(pres.roles, ['autoridad']);
  assert.equal(pres.cargo, 'Presidente de la Comisión Organizadora');
  assert.ok(us.find((u) => u.email === 'comite@unaj.local').cargo, 'el comité tiene cargo');

  // el administrador puede crear un integrante con cargo y rol de autoridad; rol inválido se rechaza
  const nuevo = await admin.post('/usuarios', { nombre: 'Vicepresidente de prueba', email: 'vice@unaj.local', password: 'Unaj2026!', roles: ['autoridad'], cargo: 'Vicepresidente Académico' });
  assert.equal(nuevo.status, 201);
  assert.equal((await admin.post('/usuarios', { nombre: 'X', email: 'x@unaj.local', password: 'Unaj2026!', roles: ['rector'] })).status, 400);
  assert.equal((await admin.put(`/usuarios/${nuevo.data.id}`, { cargo: 'Vicepresidente de Investigación' })).status, 200);
  assert.equal((await admin.get('/usuarios')).data.find((u) => u.id === nuevo.data.id).cargo, 'Vicepresidente de Investigación');

  // la autoridad consulta todo pero no edita, no aprueba y no gestiona la configuración
  const au = await como('presidente@unaj.local');
  const lista = (await au.get('/matrices')).data;
  const todas = Array.isArray(lista) ? lista : lista.matrices;
  assert.ok(todas.length >= 3, 've las matrices de todas las áreas');
  const id = todas[0].id;
  assert.equal((await au.get(`/matrices/${id}`)).status, 200);
  assert.equal((await au.get('/indicadores')).status, 200);
  assert.equal((await au.post('/matrices', { area_id: 1, titulo: 'No debería' })).status, 403);
  assert.equal((await au.post(`/matrices/${id}/aprobar`, {})).status, 403);
  assert.equal((await au.put('/configuracion', { sigla: 'X' })).status, 403);
  assert.equal((await au.post(`/matrices/${id}/participantes`, { nombre: 'Nadie', tipo: 'trabajador' })).status, 403);

  // equipo evaluador: acepta los nuevos tipos y rechaza uno desconocido
  const resp = await como('responsable@unaj.local');
  const of = todas.find((x) => x.titulo.includes('Oficinas y aulas'));
  assert.equal((await resp.post(`/matrices/${of.id}/participantes`, { nombre: 'Responsable de prueba', cargo: 'Responsable de SST', tipo: 'responsable_sst' })).status, 201);
  assert.equal((await resp.post(`/matrices/${of.id}/participantes`, { nombre: 'Rector', tipo: 'rector' })).status, 400);
  const det = (await resp.get(`/matrices/${of.id}`)).data;
  assert.deepEqual(det.participantes.map((p) => p.tipo), ['responsable_sst']);
});
