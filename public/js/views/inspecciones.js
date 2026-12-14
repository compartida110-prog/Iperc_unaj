import { state, get, post, html, pintar, qs, rol, fFecha, hoyISO, titulo, bind, modal, datosForm, mostrarErrores, limpiarErrores, enviando, toast, opciones, aviso } from '../core.js';
import { areasEditables } from './matrices.js';

export async function render({ el, query }) {
  titulo('Inspecciones');
  const f = { estado: query.estado || '', area_id: query.area_id || '' };
  const lista = await get(`/inspecciones${qs(f)}`);
  const puedeCrear = rol('responsable_sst', 'jefe_area');
  pintar(el, html`
    <div class="fila entre"><h1>Inspecciones de seguridad</h1><div class="fila">
      ${rol('responsable_sst', 'comite') ? html`<a class="btn" href="#/inspecciones/plantillas">Listas de verificación</a>` : ''}
      ${puedeCrear ? html`<button class="btn primario" data-act="nueva">+ Nueva inspección</button>` : ''}</div></div>
    <form class="tarjeta campos" id="f-filtros">
      <div class="campo"><label for="ie">Estado</label><select id="ie" name="estado">${opciones([['borrador', 'En curso'], ['completada', 'Completadas']], f.estado, 'Todas')}</select></div>
      <div class="campo"><label for="ia">Área</label><select id="ia" name="area_id">${opciones(state.boot.areas.map((a) => [a.id, a.nombre]), f.area_id, 'Todas')}</select></div>
    </form>
    ${lista.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Código</th><th>Área</th><th>Lista</th><th>Fecha</th><th>Inspector</th><th>Resultado</th></tr></thead><tbody>
      ${lista.map((i) => html`<tr><td data-l="Código"><a href="#/inspecciones/${i.id}"><b>${i.codigo}</b></a></td><td data-l="Área">${i.area_nombre}<div class="mini">${i.sede_nombre}</div></td><td data-l="Lista">${i.plantilla_nombre || '—'}</td>
        <td data-l="Fecha">${fFecha(i.fecha)}</td><td data-l="Inspector">${i.inspector_nombre}</td>
        <td data-l="Resultado">${i.estado === 'borrador' ? html`<span class="chip info">En curso</span>` : html`<span class="chip ok">Completada</span> ${i.hallazgos ? html`<span class="chip peligro">${i.hallazgos} hallazgo(s)</span>` : html`<span class="mini">sin hallazgos</span>`}`}</td></tr>`)}</tbody></table></div>`
      : html`<div class="tarjeta vacio">Aún no hay inspecciones.${puedeCrear ? html`<br><button class="btn primario" style="margin-top:10px" data-act="nueva">Iniciar una inspección</button>` : ''}</div>`}`);
  const form = el.querySelector('#f-filtros');
  form.addEventListener('change', () => { location.hash = `#/inspecciones${qs(datosForm(form))}`; });
  bind(el, { nueva: nuevaInspeccion });
}

async function nuevaInspeccion() {
  const plantillas = (await get('/inspecciones/plantillas')).filter((p) => p.activo);
  const areas = areasEditables();
  const md = modal({
    titulo: 'Nueva inspección',
    cuerpo: html`<form id="f-n"><div class="campo"><label for="n-a">Área inspeccionada *</label><select id="n-a" name="area_id">${opciones(areas.map((a) => [a.id, `${state.boot.sedes.find((s) => s.id === a.sede_id)?.nombre} · ${a.nombre}`]), '', 'Elige…')}</select></div>
      <div class="campo"><label for="n-p">Lista de verificación *</label><select id="n-p" name="plantilla_id">${opciones(plantillas.map((p) => [p.id, `${p.nombre} (${p.n_items} ítems)`]), '', 'Elige…')}</select></div>
      <div class="campo"><label for="n-f">Fecha</label><input id="n-f" name="fecha" type="date" value="${hoyISO()}" max="${hoyISO()}"></div></form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="n-ok">Comenzar</button>`,
  });
  md.el.querySelector('#n-ok').addEventListener('click', async (ev) => {
    const d = datosForm(md.el.querySelector('#f-n'));
    if (!d.area_id || !d.plantilla_id) return mostrarErrores(md.cuerpo, aviso('Elige el área y la lista de verificación.'));
    await enviando(ev.target, async () => { try { const r = await post('/inspecciones', d); md.cerrar(); location.hash = `#/inspecciones/${r.id}`; } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}
