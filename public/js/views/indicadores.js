import { state, get, put, html, pintar, raw, rol, qs, titulo, bind, modal, datosForm, mostrarErrores, enviando, toast, opciones, aviso } from '../core.js';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
let graficos = [];

export async function render({ el, query, recargar }) {
  titulo('Indicadores');
  graficos.forEach((g) => g.destroy()); graficos = [];
  const anio = Number(query.anio) || new Date().getFullYear();
  const sede = query.sede_id || '';
  const d = await get(`/indicadores${qs({ anio, sede_id: sede })}`);
  const resp = rol('responsable_sst');
  const anios = [anio - 2, anio - 1, anio, anio + 1].filter((a) => a >= 2020);
  const trimNombre = ['I trimestre (ene–mar)', 'II trimestre (abr–jun)', 'III trimestre (jul–sep)', 'IV trimestre (oct–dic)'];

  const hay = (...campos) => d.meses.some((m) => campos.some((c) => m[c] > 0));

  pintar(el, html`<div class="fila entre"><h1>Indicadores y objetivos</h1>
    <form class="fila" id="f"><select name="anio" aria-label="Año">${opciones(anios.map((a) => [a, a]), anio)}</select><select name="sede_id" aria-label="Sede">${opciones(state.boot.sedes.map((s) => [s.id, s.nombre]), sede, 'Todas las sedes')}</select></form></div>
    <div class="rejilla dos">
      <div class="tarjeta"><h2>Incidentes y casi accidentes por mes</h2>${hay('incidentes', 'casi_accidentes') ? html`<div class="alto-grafico"><canvas id="g1" role="img" aria-label="Incidentes y casi accidentes por mes"></canvas></div>` : html`<p class="vacio">Sin incidentes ni casi accidentes en ${anio}.</p>`}</div>
      <div class="tarjeta"><h2>Acciones cerradas y cerradas a tiempo</h2>${hay('acciones_cerradas') ? html`<div class="alto-grafico"><canvas id="g2" role="img" aria-label="Acciones cerradas por mes"></canvas></div>` : html`<p class="vacio">Todavía no se cerró ninguna acción en ${anio}.</p>`}</div>
    </div>
    <div class="rejilla dos">
      <div class="tarjeta"><h2>Inspecciones completadas por mes</h2>${hay('inspecciones') ? html`<div class="alto-grafico"><canvas id="g3" role="img" aria-label="Inspecciones por mes"></canvas></div>` : html`<p class="vacio">Sin inspecciones completadas en ${anio}.</p>`}</div>
      <div class="tarjeta"><h2>Incidentes por forma de accidente</h2>${d.por_forma_accidente.length ? html`<div class="alto-grafico"><canvas id="g4" role="img" aria-label="Incidentes por forma de accidente"></canvas></div>` : html`<p class="vacio">Aún no hay incidentes registrados este año.</p>`}</div>
    </div>
    <div class="tarjeta"><div class="fila entre"><h2>Objetivos trimestrales ${anio}</h2>${resp ? html`<button class="btn" data-act="metas">Definir metas</button>` : ''}</div>
      ${d.avance.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Trimestre</th><th>Indicador</th><th class="num">Meta</th><th class="num">Valor</th><th>Cumplimiento</th></tr></thead><tbody>
      ${d.avance.map((a) => html`<tr><td data-l="Trimestre">${trimNombre[a.trimestre - 1]}</td><td data-l="Indicador">${a.etiqueta}</td><td data-l="Meta" class="num">${a.meta}</td><td data-l="Valor" class="num">${a.valor ?? '—'}</td>
        <td data-l="Cumplimiento">${a.cumplimiento === null ? html`<span class="mini">Sin datos</span>` : html`<div class="barra" role="img" aria-label="${a.cumplimiento}% de cumplimiento"><span style="width:${a.cumplimiento}%;background:${a.cumplimiento >= 100 ? 'var(--ok)' : a.cumplimiento >= 70 ? 'var(--aviso)' : 'var(--peligro)'}"></span></div><span class="mini">${a.cumplimiento}%</span>`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="vacio">Aún no se definieron objetivos para este año.${resp ? ' Usa «Definir metas».' : ''}</p>`}</div>`);

  const f = el.querySelector('#f');
  f.addEventListener('change', () => { location.hash = `#/indicadores${qs(datosForm(f))}`; });
  const etiquetas = MESES;
  const base = { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } };
  if (el.querySelector('#g1')) graficos.push(new Chart(el.querySelector('#g1'), { type: 'bar', data: { labels: etiquetas, datasets: [{ label: 'Incidentes', backgroundColor: '#b3261e', data: d.meses.map((m) => m.incidentes) }, { label: 'Casi accidentes', backgroundColor: '#e0a800', data: d.meses.map((m) => m.casi_accidentes) }] }, options: { ...base, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } } }));
  if (el.querySelector('#g2')) graficos.push(new Chart(el.querySelector('#g2'), { type: 'bar', data: { labels: etiquetas, datasets: [{ label: 'Cerradas', backgroundColor: '#00508f', data: d.meses.map((m) => m.acciones_cerradas) }, { label: 'A tiempo', backgroundColor: '#1e6b3a', data: d.meses.map((m) => m.acciones_a_tiempo) }] }, options: base }));
  if (el.querySelector('#g3')) graficos.push(new Chart(el.querySelector('#g3'), { type: 'bar', data: { labels: etiquetas, datasets: [{ label: 'Inspecciones', backgroundColor: '#4a5864', data: d.meses.map((m) => m.inspecciones) }] }, options: base }));
  const g4 = el.querySelector('#g4');
  if (g4) graficos.push(new Chart(g4, { type: 'bar', data: { labels: d.por_forma_accidente.map((x) => x.forma), datasets: [{ label: 'Incidentes', backgroundColor: '#00508f', data: d.por_forma_accidente.map((x) => x.n) }] }, options: { ...base, indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } }));

  bind(el, { metas: () => dialogoMetas(anio, d, recargar) });
}

function dialogoMetas(anio, d, recargar) {
  const inds = Object.entries(d.indicadores);
  const valor = (t, i) => d.avance.find((a) => a.trimestre === t && a.indicador === i)?.meta ?? '';
  const md = modal({
    titulo: `Metas ${anio}`, ancho: true,
    cuerpo: html`<p class="chico suave">Deja una celda vacía si no quieres meta para ese trimestre. «Incidentes» es un máximo; los demás son mínimos.</p><form id="f"><div class="tabla-wrap"><table><thead><tr><th>Indicador</th>${[1, 2, 3, 4].map((t) => html`<th class="num">T${t}</th>`)}</tr></thead><tbody>
      ${inds.map(([k, v]) => html`<tr><td>${v.etiqueta}</td>${[1, 2, 3, 4].map((t) => html`<td class="num"><input type="number" min="0" step="1" style="width:84px" name="${k}|${t}" value="${valor(t, k)}" aria-label="${v.etiqueta} trimestre ${t}"></td>`)}</tr>`)}</tbody></table></div></form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Guardar metas</button>`,
  });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const f = md.el.querySelector('#f');
    const objetivos = [...f.elements].filter((x) => x.name).map((x) => { const [indicador, t] = x.name.split('|'); return { indicador, trimestre: Number(t), meta: x.value }; });
    await enviando(ev.target, async () => { try { await put('/indicadores/objetivos', { anio, objetivos }); md.cerrar(); toast('Metas guardadas', 'ok'); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}
