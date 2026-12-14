import { state, get, put, post, api, html, pintar, raw, rol, fFecha, titulo, bind, modal, mostrarErrores, enviando, toast, falla, opciones, usuariosOpc, comprimirImagen, confirmar, ico } from '../core.js';

const RES = [['cumple', 'Cumple'], ['no_cumple', 'No cumple'], ['na', 'No aplica']];

export async function render({ el, params, recargar }) {
  const i = await get(`/inspecciones/${params.id}`);
  titulo(i.codigo);
  const edit = i.puede_editar;
  const usuarios = usuariosOpc();
  const pend = i.respuestas.filter((r) => r.resultado === 'pendiente').length;
  const hall = i.respuestas.filter((r) => r.resultado === 'no_cumple').length;

  pintar(el, html`
    <p class="volver"><a href="#/inspecciones">${ico('volver')}Inspecciones</a></p>
    <div class="fila entre"><h1>${i.codigo} · ${i.area_nombre}</h1><div>${i.estado === 'borrador' ? html`<span class="chip info">En curso</span>` : html`<span class="chip ok">Completada</span>`}</div></div>
    <div class="tarjeta ficha"><div class="campos"><div><div class="mini">Lista</div>${i.plantilla_nombre || '—'}</div><div><div class="mini">Sede</div>${i.sede_nombre}</div><div><div class="mini">Fecha</div>${fFecha(i.fecha)}</div><div><div class="mini">Inspector</div>${i.inspector_nombre}</div></div></div>
    ${edit ? html`<div class="barra" aria-hidden="true"><span style="width:${Math.round(((i.respuestas.length - pend) / i.respuestas.length) * 100)}%"></span></div><p class="chico suave">${i.respuestas.length - pend} de ${i.respuestas.length} ítems respondidos · ${hall} hallazgo(s). Cada ítem que «no cumple» crea una acción al completar.</p>` : ''}
    <form id="f-ins">
    ${i.respuestas.map((r, n) => html`<div class="tarjeta" data-r="${r.id}" style="${r.resultado === 'no_cumple' ? 'border-color:#f0b4ae' : ''}">
      <div><b>${n + 1}. ${r.texto}</b>${r.critico ? html` <span class="chip peligro">Crítico</span>` : ''}</div>
      ${edit ? html`<div class="checks" style="margin:8px 0">${RES.map(([v, t]) => html`<label class="btn chico ${r.resultado === v ? "primario" : ""}" style="cursor:pointer;position:relative"><input type="radio" name="res-${r.id}" value="${v}" ${r.resultado === v ? raw('checked') : raw('')} style="position:absolute;opacity:0"> ${t}</label>`)}</div>`
        : html`<div style="margin:6px 0">${r.resultado === 'cumple' ? html`<span class="chip ok">Cumple</span>` : r.resultado === 'no_cumple' ? html`<span class="chip peligro">No cumple</span>` : html`<span class="chip neutro">No aplica</span>`}</div>`}
      ${r.resultado === 'no_cumple' ? (edit ? html`<div class="campos">
        <div class="campo"><label for="ob-${r.id}">Describe el hallazgo *</label><textarea id="ob-${r.id}" data-k="observacion" rows="2" maxlength="1000">${r.observacion ?? ''}</textarea></div>
        <div class="campo"><label for="rs-${r.id}">Responsable de corregir</label><select id="rs-${r.id}" data-k="responsable_id">${opciones(usuarios, r.responsable_id, 'Jefe del área')}</select></div>
        <div class="campo"><label for="pl-${r.id}">Plazo</label><input id="pl-${r.id}" data-k="plazo" type="date" value="${r.plazo ?? ''}"></div></div>`
        : html`<p style="white-space:pre-wrap">${r.observacion}</p>${r.accion_codigo ? html`<div class="mini">Acción ${r.accion_codigo} · ${r.accion_estado}${r.responsable_nombre ? ` · ${r.responsable_nombre}` : ''}${r.plazo ? ` · plazo ${fFecha(r.plazo)}` : ''}</div>` : ''}`) : ''}
    </div>`)}
    ${edit ? html`<div class="tarjeta"><div class="campo"><label for="obs">Observaciones generales</label><textarea id="obs" name="observaciones" rows="2" maxlength="2000">${i.observaciones ?? ''}</textarea></div></div>` : (i.observaciones ? html`<div class="tarjeta"><b>Observaciones:</b><p style="white-space:pre-wrap">${i.observaciones}</p></div>` : '')}
    </form>
    <div class="tarjeta"><h2>Fotos</h2>${i.fotos.length ? html`<div class="fotos">${i.fotos.map((f) => html`<a href="/api/archivos/${f.id}" target="_blank" rel="noopener"><img src="/api/archivos/${f.id}" alt="${f.nombre_original}" loading="lazy"></a>`)}</div>` : html`<p class="suave chico">Sin fotos.</p>`}
      ${edit ? html`<div class="campo" style="margin-top:8px"><label for="if">Agregar fotos</label><input id="if" type="file" accept="image/*" capture="environment" multiple></div>` : ''}</div>
    ${edit ? html`<div class="fila"><button class="btn" data-act="guardar">Guardar avance</button><button class="btn primario" data-act="completar">Completar inspección</button></div>` : ''}`);

  const f = el.querySelector('#f-ins');
  function leer() {
    const respuestas = i.respuestas.map((r) => {
      const card = f.querySelector(`[data-r="${r.id}"]`);
      const resultado = card.querySelector('input[type=radio]:checked')?.value ?? r.resultado;
      const g = (k) => card.querySelector(`[data-k=${k}]`)?.value || null;
      return { id: r.id, resultado, observacion: resultado === 'no_cumple' ? g('observacion') : null, responsable_id: resultado === 'no_cumple' ? g('responsable_id') : null, plazo: resultado === 'no_cumple' ? g('plazo') : null };
    });
    return { respuestas, observaciones: f.observaciones?.value ?? null };
  }
  async function guardar() { await put(`/inspecciones/${i.id}`, leer()); }
  // Cambiar un resultado vuelve a pintar (para mostrar u ocultar los campos del hallazgo)
  f.addEventListener('change', async (ev) => {
    if (!edit || ev.target.type !== 'radio') return;
    try { const datos = leer(); await put(`/inspecciones/${i.id}`, datos); i.respuestas.forEach((r) => { const x = datos.respuestas.find((y) => y.id === r.id); Object.assign(r, x); }); recargar(); } catch (e) { falla(e); }
  });
  el.querySelector('#if')?.addEventListener('change', async (ev) => {
    const files = await Promise.all([...ev.target.files].map((x) => comprimirImagen(x)));
    const fd = new FormData(); fd.append('entidad', 'inspeccion'); fd.append('entidad_id', i.id); files.forEach((x) => fd.append('archivos', x, x.name));
    try { await api('POST', '/archivos', fd); toast('Fotos agregadas', 'ok'); await guardar(); recargar(); } catch (e) { falla(e); }
  });
  bind(el, {
    guardar: async () => { await guardar(); toast('Avance guardado', 'ok'); },
    completar: async (b) => {
      await guardar();
      if (!(await confirmar('Al completar, ya no podrás modificar la inspección y se crearán las acciones por cada hallazgo.', { si: 'Completar' }))) return;
      try { const r = await post(`/inspecciones/${i.id}/completar`); toast(`Inspección completada. ${r.acciones_creadas} acción(es) creadas.`, 'ok'); recargar(); }
      catch (e) { if (e.status === 422) modal({ titulo: 'Falta completar', cuerpo: html`<ul>${(e.data?.problemas || [e.message]).map((p) => html`<li>${p}</li>`)}</ul>`, pie: html`<button class="btn primario" data-cerrar>Entendido</button>` }); else throw e; }
    },
  });
}
