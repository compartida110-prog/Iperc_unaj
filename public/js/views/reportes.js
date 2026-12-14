import { state, get, html, pintar, qs, rol, fFecha, titulo, opciones, datosForm, ico } from '../core.js';

export const TIPO_TXT = { peligro: 'Peligro', incidente: 'Incidente', casi_accidente: 'Casi accidente' };
export const GRAV_TXT = { leve: 'Leve', moderada: 'Moderada', grave: 'Grave', mortal: 'Mortal' };
export const EST_TXT = { nuevo: ['Nuevo', 'aviso'], aceptado: ['Aceptado', 'info'], vinculado: ['Vinculado a la matriz', 'ok'], descartado: ['Descartado', 'neutro'], cerrado: ['Cerrado', 'ok'] };
export const chipRepEstado = (e) => { const [t, c] = EST_TXT[e] || [e, 'neutro']; return html`<span class="chip ${c}">${t}</span>`; };
export const chipGrav = (g, tipo) => (tipo === 'peligro' ? '' : html`<span class="chip ${g === 'grave' || g === 'mortal' ? 'peligro' : g === 'moderada' ? 'aviso' : 'neutro'}">${GRAV_TXT[g]}</span>`);

export async function render({ el, query }) {
  titulo('Reportes de seguridad');
  const f = { estado: query.estado || '', tipo: query.tipo || '', gravedad: query.gravedad || '' };
  const lista = await get(`/reportes${qs(f)}`);
  pintar(el, html`
    <div class="fila entre"><h1>Reportes de seguridad</h1><div class="fila">
      ${rol('responsable_sst', 'comite', 'autoridad') ? html`<a class="btn" href="/api/exportar/reportes.xlsx${qs(f)}">Exportar (Excel)</a>` : ''}
      <a class="btn" href="#/seguimiento">Seguir un reporte</a>
      <a class="btn primario" href="#/reportes/nuevo">+ Reportar</a></div></div>
    <form class="tarjeta campos" id="f-filtros">
      <div class="campo"><label for="re">Estado</label><select id="re" name="estado">${opciones(Object.entries(EST_TXT).map(([k, v]) => [k, v[0]]), f.estado, 'Todos')}</select></div>
      <div class="campo"><label for="rt">Tipo</label><select id="rt" name="tipo">${opciones(Object.entries(TIPO_TXT), f.tipo, 'Todos')}</select></div>
      <div class="campo"><label for="rg">Gravedad</label><select id="rg" name="gravedad">${opciones(Object.entries(GRAV_TXT), f.gravedad, 'Todas')}</select></div>
    </form>
    ${lista.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Código</th><th>Tipo</th><th>Fecha</th><th>Lugar</th><th>Descripción</th><th>Estado</th></tr></thead><tbody>
      ${lista.map((r) => html`<tr><td data-l="Código"><a href="#/reportes/${r.id}"><b>${r.codigo}</b></a></td>
        <td data-l="Tipo">${TIPO_TXT[r.tipo]} ${chipGrav(r.gravedad, r.tipo)}</td><td data-l="Fecha">${fFecha(r.fecha_evento)}</td>
        <td data-l="Lugar">${r.area_nombre || r.sede_nombre}${r.lugar ? html`<div class="mini">${r.lugar}</div>` : ''}</td>
        <td data-l="Descripción">${r.descripcion.length > 130 ? `${r.descripcion.slice(0, 130)}…` : r.descripcion}${r.n_fotos ? html` <span class="mini">${ico('camara')} ${r.n_fotos}</span>` : ''}${r.anonimo ? html` <span class="chip neutro">Anónimo</span>` : ''}</td>
        <td data-l="Estado">${chipRepEstado(r.estado)}</td></tr>`)}</tbody></table></div>`
      : html`<div class="tarjeta vacio">No hay reportes con esos filtros.<br><a class="btn primario" style="margin-top:10px" href="#/reportes/nuevo">Reportar un peligro</a></div>`}`);
  const form = el.querySelector('#f-filtros');
  form.addEventListener('change', () => { location.hash = `#/reportes${qs(datosForm(form))}`; });
}
