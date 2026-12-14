import { state, get, put, post, html, pintar, raw, rol, fFechaHora, titulo, bind, datosForm, enviando, toast, falla } from '../core.js';

export async function render({ el, recargar }) {
  titulo('Ajustes del sistema');
  const c = await get('/configuracion');
  const admin = rol('admin');
  const respaldos = admin ? await get('/respaldos') : [];
  pintar(el, html`<h1>Ajustes del sistema</h1>
    <form class="tarjeta" id="f" style="max-width:760px"><h2>Institución y reglas</h2>
      <div class="campos"><div class="campo"><label for="i">Institución</label><input id="i" name="institucion" value="${c.institucion}" maxlength="200"></div>
      <div class="campo"><label for="s">Sigla</label><input id="s" name="sigla" value="${c.sigla}" maxlength="40"></div>
      <div class="campo"><label for="rs">Responsable de SST (sale en el encabezado de la matriz)</label><input id="rs" name="responsable_sst_nombre" value="${c.responsable_sst_nombre ?? ''}" maxlength="200" placeholder="Ej.: Dr. José Luis Pineda Tapia"></div>
      <div class="campo"><label for="v">Vigencia de una matriz (meses, máx. 12)</label><input id="v" name="vigencia_meses" type="number" min="1" max="12" value="${c.vigencia_meses}"></div>
      <div class="campo"><label for="am">Avisar vencimiento de matriz (días antes)</label><input id="am" name="aviso_matriz_dias" type="number" min="1" max="120" value="${c.aviso_matriz_dias}"></div>
      <div class="campo"><label for="rd">Avisar acciones por vencer (días antes)</label><input id="rd" name="recordatorio_dias" type="number" min="1" max="120" value="${c.recordatorio_dias}"></div>
      <div class="campo"><label for="pa">Plazo por defecto de una acción (días)</label><input id="pa" name="plazo_accion_dias" type="number" min="1" max="120" value="${c.plazo_accion_dias}"></div></div>
      <div class="campo"><label class="checks"><input type="checkbox" name="ver_matrices_usuarios" ${c.ver_matrices_usuarios ? raw('checked') : raw('')}> Los docentes y estudiantes pueden ver las matrices vigentes</label></div>
      <button class="btn primario" type="submit">Guardar ajustes</button></form>
    <div class="tarjeta" style="max-width:760px"><h2>Recordatorios</h2><p class="chico suave">El sistema revisa cada hora las matrices por vencer y las acciones vencidas y avisa a los responsables. También puedes ejecutarlo ahora.</p>
      <button class="btn" data-act="recordar">Ejecutar revisión ahora</button><div id="rec" class="chico" style="margin-top:8px"></div></div>
    ${admin ? html`<div class="tarjeta" style="max-width:760px"><h2>Copias de seguridad</h2><p class="chico suave">Se crea una copia automática cada día. Las copias quedan en la carpeta <code>data/respaldos</code>. Para restaurar, detén el servidor y usa <code>npm run restaurar</code> (ver README).</p>
      <button class="btn primario" data-act="respaldo">Crear copia ahora</button>
      ${respaldos.length ? html`<ul class="chico" style="margin-top:10px">${respaldos.slice(0, 10).map((r) => html`<li>${r.nombre ?? r.carpeta ?? r}${r.fecha ? ` · ${fFechaHora(r.fecha)}` : ''}</li>`)}</ul>` : html`<p class="chico suave" style="margin-top:8px">Aún no hay copias.</p>`}</div>` : ''}`);
  const f = el.querySelector('#f');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = datosForm(f);
    await enviando(f.querySelector('[type=submit]'), async () => {
      try { await put('/configuracion', { ...d, vigencia_meses: Number(d.vigencia_meses), aviso_matriz_dias: Number(d.aviso_matriz_dias), recordatorio_dias: Number(d.recordatorio_dias), plazo_accion_dias: Number(d.plazo_accion_dias) }); toast('Ajustes guardados. Actualizando…', 'ok'); setTimeout(() => location.reload(), 600); }
      catch (e) { falla(e); }
    });
  });
  bind(el, {
    recordar: async (b) => enviando(b, async () => { const r = await post('/recordatorios'); el.querySelector('#rec').textContent = `Revisión terminada: ${JSON.stringify(r)}`; }),
    respaldo: async (b) => enviando(b, async () => { const r = await post('/respaldos'); toast(`Copia creada (${r.filas} registros)`, 'ok'); recargar(); }),
  });
}
