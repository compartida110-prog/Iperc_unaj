import { get, post, put, html, pintar, rol, titulo, bind, modal, mostrarErrores, enviando, toast, aviso, raw, ico } from '../core.js';

export async function render({ el, recargar }) {
  titulo('Listas de verificación');
  const lista = await get('/inspecciones/plantillas');
  const puede = rol('responsable_sst');
  pintar(el, html`<p class="volver"><a href="#/inspecciones">${ico('volver')}Inspecciones</a></p>
    <div class="fila entre"><h1>Listas de verificación</h1>${puede ? html`<button class="btn primario" data-act="nueva">+ Nueva lista</button>` : ''}</div>
    <div class="tabla-wrap"><table class="apilar"><thead><tr><th>Nombre</th><th>Tipo de área</th><th class="num">Ítems</th><th>Estado</th><th></th></tr></thead><tbody>
    ${lista.map((p) => html`<tr><td data-l="Nombre"><b>${p.nombre}</b></td><td data-l="Tipo">${p.tipo_area}</td><td data-l="Ítems" class="num">${p.n_items}</td><td data-l="Estado">${p.activo ? html`<span class="chip ok">Activa</span>` : html`<span class="chip neutro">Inactiva</span>`}</td>
      <td><button class="btn chico" data-act="ver" data-id="${p.id}">${puede ? 'Editar' : 'Ver'}</button></td></tr>`)}</tbody></table></div>`);
  bind(el, { nueva: () => editor(null, recargar), ver: (b) => editor(b.dataset.id, recargar) });
}

async function editor(id, recargar) {
  const p = id ? await get(`/inspecciones/plantillas/${id}`) : { nombre: '', tipo_area: 'general', activo: true, items: [] };
  const puede = rol('responsable_sst');
  const md = modal({
    titulo: id ? 'Lista de verificación' : 'Nueva lista de verificación', ancho: true,
    cuerpo: html`<form id="f-p"><div class="campos"><div class="campo"><label for="p-n">Nombre *</label><input id="p-n" name="nombre" maxlength="150" value="${p.nombre}" ${puede ? raw('') : raw('disabled')}></div>
      <div class="campo"><label for="p-t">Tipo de área</label><input id="p-t" name="tipo_area" maxlength="40" value="${p.tipo_area}" ${puede ? raw('') : raw('disabled')}></div>
      ${id ? html`<div class="campo"><label class="checks" style="margin-top:26px"><input type="checkbox" name="activo" ${p.activo ? raw('checked') : raw('')} ${puede ? raw('') : raw('disabled')}> Activa</label></div>` : ''}</div>
      <div class="campo"><label for="p-i">Ítems (uno por línea) *</label><textarea id="p-i" name="items" rows="12" ${puede ? raw('') : raw('disabled')}>${p.items.map((x) => (x.critico ? '* ' : '') + x.texto).join('\n')}</textarea>
      <div class="ayuda">Inicia la línea con «*» para marcar un ítem como crítico (su hallazgo tendrá plazo más corto).</div></div></form>`,
    pie: html`<button class="btn" data-cerrar>Cerrar</button>${puede ? html`<button class="btn primario" id="p-ok">Guardar</button>` : ''}`,
  });
  md.el.querySelector('#p-ok')?.addEventListener('click', async (ev) => {
    const f = md.el.querySelector('#f-p');
    const items = f.items.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (l.startsWith('*') ? { texto: l.replace(/^\*\s*/, ''), critico: true } : { texto: l, critico: false }));
    if (!f.nombre.value.trim() || !items.length) return mostrarErrores(md.cuerpo, aviso('Escribe el nombre y al menos un ítem.'));
    const body = { nombre: f.nombre.value, tipo_area: f.tipo_area.value, items, ...(id ? { activo: f.activo.checked } : {}) };
    await enviando(ev.target, async () => { try { if (id) await put(`/inspecciones/plantillas/${id}`, body); else await post('/inspecciones/plantillas', body); md.cerrar(); toast('Lista guardada', 'ok'); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}
