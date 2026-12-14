import { state, get, post, put, html, pintar, raw, rol, titulo, bind, modal, datosForm, mostrarErrores, enviando, toast, opciones, aviso } from '../core.js';

const TIPOS = [['categoria_peligro', 'Categorías de peligro'], ['peligro', 'Peligros'], ['consecuencia', 'Consecuencias'], ['tipo_dano', 'Tipos de daño'], ['forma_accidente', 'Formas de accidente']];
let tipoActual = 'peligro';

export async function render({ el, recargar }) {
  titulo('Catálogos');
  const todos = await get('/catalogos');
  const resp = rol('responsable_sst');
  const propuestas = todos.filter((c) => c.estado === 'propuesto');
  const lista = todos.filter((c) => c.tipo === tipoActual && c.estado !== 'propuesto');
  const cats = todos.filter((c) => c.tipo === 'categoria_peligro' && c.estado === 'aprobado');

  pintar(el, html`<div class="fila entre"><h1>Catálogos</h1><button class="btn primario" data-act="nuevo">${resp ? '+ Agregar' : '+ Proponer un elemento'}</button></div>
    <p class="suave">Listas que se usan al llenar la matriz. ${resp ? 'Puedes agregar, editar, desactivar y aprobar propuestas.' : 'Puedes proponer nuevos elementos; el Responsable SST los aprueba.'}</p>
    ${resp && propuestas.length ? html`<div class="tarjeta"><h2>Propuestas pendientes (${propuestas.length})</h2><ul>${propuestas.map((p) => html`<li><b>${p.nombre}</b> <span class="mini">(${TIPOS.find((t) => t[0] === p.tipo)?.[1]}${p.parent_nombre ? ` · ${p.parent_nombre}` : ''}) · propone ${p.propuesto_por_nombre || '—'}</span>
      <button class="btn chico ok" data-act="aprobar" data-id="${p.id}">Aprobar</button> <button class="btn chico" data-act="rechazar" data-id="${p.id}">Rechazar</button></li>`)}</ul></div>` : ''}
    <div class="tabs" role="tablist">${TIPOS.map(([k, t]) => html`<button role="tab" data-tipo="${k}" aria-selected="${k === tipoActual}">${t}</button>`)}</div>
    ${lista.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Nombre</th>${tipoActual === 'peligro' ? html`<th>Categoría</th>` : ''}<th>Estado</th>${resp ? html`<th></th>` : ''}</tr></thead><tbody>
      ${lista.map((c) => html`<tr class="${c.activo ? '' : 'copiada'}"><td data-l="Nombre">${c.nombre}${c.descripcion ? html`<div class="mini">${c.descripcion}</div>` : ''}</td>${tipoActual === 'peligro' ? html`<td data-l="Categoría">${c.parent_nombre || '—'}</td>` : ''}
        <td data-l="Estado">${c.estado === 'rechazado' ? html`<span class="chip peligro">Rechazado</span>` : c.activo ? html`<span class="chip ok">Activo</span>` : html`<span class="chip neutro">Inactivo</span>`}</td>
        ${resp ? html`<td><div class="fila" style="gap:4px"><button class="btn chico" data-act="editar" data-id="${c.id}">Editar</button><button class="btn chico fantasma" data-act="alternar" data-id="${c.id}">${c.activo ? 'Desactivar' : 'Activar'}</button></div></td>` : ''}</tr>`)}</tbody></table></div>` : html`<div class="tarjeta vacio">No hay elementos en esta lista.</div>`}`);

  el.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tipo]'); if (b) { tipoActual = b.dataset.tipo; recargar(); } });
  const por = (id) => todos.find((c) => String(c.id) === String(id));
  bind(el, {
    nuevo: () => dialogo(null, cats, resp, recargar),
    editar: (b) => dialogo(por(b.dataset.id), cats, resp, recargar),
    alternar: async (b) => { const c = por(b.dataset.id); await put(`/catalogos/${c.id}`, { activo: !c.activo }); recargar(); },
    aprobar: async (b) => { await post(`/catalogos/${b.dataset.id}/aprobar`); toast('Propuesta aprobada. Aparecerá en los formularios al recargar la página.', 'ok'); recargar(); },
    rechazar: async (b) => { await post(`/catalogos/${b.dataset.id}/rechazar`); toast('Propuesta rechazada'); recargar(); },
  });
}

function dialogo(c, cats, resp, recargar) {
  const md = modal({
    titulo: c ? 'Editar elemento' : (resp ? 'Agregar al catálogo' : 'Proponer un elemento'),
    cuerpo: html`<form id="f">
      ${c ? '' : html`<div class="campo"><label for="c-t">Lista *</label><select id="c-t" name="tipo">${opciones(TIPOS, tipoActual)}</select></div>`}
      <div class="campo"><label for="c-n">Nombre *</label><input id="c-n" name="nombre" maxlength="200" value="${c?.nombre ?? ''}"></div>
      <div class="campo" id="w-cat"><label for="c-c">Categoría (solo para peligros)</label><select id="c-c" name="parent_id">${opciones(cats.map((x) => [x.id, x.nombre]), c?.parent_id, 'Sin categoría')}</select></div>
      <div class="campo"><label for="c-d">Descripción</label><input id="c-d" name="descripcion" maxlength="400" value="${c?.descripcion ?? ''}"></div>
      ${resp ? '' : html`<div class="ayuda">Tu propuesta se enviará al Responsable SST para su aprobación.</div>`}</form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Guardar</button>`,
  });
  const f = md.el.querySelector('#f');
  const alt = () => { md.el.querySelector('#w-cat').hidden = (c?.tipo ?? f.tipo.value) !== 'peligro'; };
  f.tipo?.addEventListener('change', alt); alt();
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const d = datosForm(f); if (!d.nombre.trim()) return mostrarErrores(md.cuerpo, aviso('Escribe el nombre.'));
    await enviando(ev.target, async () => {
      try {
        if (c) await put(`/catalogos/${c.id}`, { nombre: d.nombre, descripcion: d.descripcion || null, parent_id: d.parent_id || null });
        else { const r = await post('/catalogos', { tipo: d.tipo, nombre: d.nombre, descripcion: d.descripcion || null, parent_id: d.tipo === 'peligro' ? (d.parent_id || null) : null }); toast(r.estado === 'propuesto' ? 'Propuesta enviada al Responsable SST' : 'Elemento agregado', 'ok'); }
        md.cerrar(); recargar();
      } catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
