import { state, get, post, put, del, api, html, pintar, raw, rol, qs, fFecha, hoyISO, titulo, bind, modal, confirmar, datosForm, mostrarErrores, limpiarErrores, enviando, toast, falla, opciones, aviso, chipAccion, chipNivel, evaluar, estadoEval, evaluador, clickEvaluador, resumenEval, JERARQUIA_TXT, comprimirImagen, usuariosOpc, ico } from '../core.js';

const ORIGEN = { control: 'Control de matriz', reporte: 'Reporte', inspeccion: 'Inspección', manual: 'Manual' };

export async function render({ el, query, recargar }) {
  titulo('Plan de acción');
  const f = { estado: query.estado || 'abiertas', vencidas: query.vencidas || '', mias: query.mias || '', area_id: query.area_id || '', origen: query.origen || '', q: query.q || '' };
  const lista = await get(`/acciones${qs({ ...f, estado: f.estado === 'todas' ? '' : f.estado })}`);
  const puedeCrear = rol('responsable_sst', 'jefe_area');
  pintar(el, html`
    <div class="fila entre"><h1>Plan de acción</h1><div class="fila">
      ${rol('responsable_sst', 'comite', 'autoridad', 'admin') ? html`<a class="btn" href="/api/exportar/acciones.xlsx${qs({ ...f, estado: f.estado === 'todas' ? '' : f.estado })}">Exportar (Excel)</a>` : ''}
      ${puedeCrear ? html`<button class="btn primario" data-act="nueva">+ Nueva acción</button>` : ''}</div></div>
    <form class="tarjeta campos" id="f-filtros">
      <div class="campo"><label for="ae">Estado</label><select id="ae" name="estado">${opciones([['abiertas', 'Abiertas (pendientes y en proceso)'], ['pendiente', 'Pendientes'], ['en_proceso', 'En proceso'], ['cerrada', 'Cerradas'], ['cancelada', 'Canceladas'], ['todas', 'Todas']], f.estado)}</select></div>
      <div class="campo"><label for="ao">Origen</label><select id="ao" name="origen">${opciones(Object.entries(ORIGEN), f.origen, 'Todos')}</select></div>
      <div class="campo"><label for="aa">Área</label><select id="aa" name="area_id">${opciones(state.boot.areas.map((a) => [a.id, a.nombre]), f.area_id, 'Todas')}</select></div>
      <div class="campo"><label for="aq">Buscar</label><input id="aq" name="q" value="${f.q}" placeholder="Código o título"></div>
      <div class="campo campo-checks"><label class="checks"><input type="checkbox" name="vencidas" value="1" ${f.vencidas ? raw('checked') : raw('')}> Solo vencidas</label>
        <label class="checks"><input type="checkbox" name="mias" value="1" ${f.mias ? raw('checked') : raw('')}> Solo las mías</label></div>
    </form>
    ${lista.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Código</th><th>Acción</th><th>Área</th><th>Responsable</th><th>Plazo</th><th>Estado</th></tr></thead><tbody>
      ${lista.map((a) => html`<tr><td data-l="Código"><a href="#" data-act="abrir" data-id="${a.id}"><b>${a.codigo}</b></a><div class="mini">${ORIGEN[a.origen]}</div></td>
        <td data-l="Acción">${a.titulo}${a.matriz_codigo ? html`<div class="mini">Matriz ${a.matriz_codigo} v${a.matriz_version}</div>` : ''}${a.n_evidencias ? html`<div class="mini">${ico('clip')} ${a.n_evidencias} evidencia(s)</div>` : ''}</td>
        <td data-l="Área">${a.area_nombre || '—'}</td><td data-l="Responsable">${a.responsable_nombre || '—'}</td>
        <td data-l="Plazo">${a.plazo ? fFecha(a.plazo) : '—'}</td><td data-l="Estado">${chipAccion(a)}</td></tr>`)}</tbody></table></div>`
      : html`<div class="tarjeta vacio">No hay acciones con esos filtros.</div>`}`);
  const form = el.querySelector('#f-filtros');
  let t;
  const aplicar = () => { const d = datosForm(form); location.hash = `#/acciones${qs({ ...d, estado: d.estado })}`; };
  form.addEventListener('change', aplicar);
  form.addEventListener('input', (e) => { if (e.target.name === 'q') { clearTimeout(t); t = setTimeout(aplicar, 400); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); aplicar(); });
  bind(el, { abrir: (b, ev) => { ev.preventDefault(); return detalle(b.dataset.id, recargar); }, nueva: () => nuevaAccion(recargar) });
  if (query.abrir) detalle(query.abrir, recargar);
}

function nuevaAccion(recargar) {
  const md = modal({
    titulo: 'Nueva acción',
    cuerpo: html`<form id="f-n"><div class="campo"><label for="n-t">Título *</label><input id="n-t" name="titulo" maxlength="200" required></div>
      <div class="campo"><label for="n-d">Descripción</label><textarea id="n-d" name="descripcion" rows="3" maxlength="2000"></textarea></div>
      <div class="campos"><div class="campo"><label for="n-a">Área *</label><select id="n-a" name="area_id">${opciones(state.boot.areas.map((a) => [a.id, a.nombre]), '', 'Elige…')}</select></div>
      <div class="campo"><label for="n-r">Responsable</label><select id="n-r" name="responsable_id">${opciones(usuariosOpc(), '', 'Jefe del área')}</select></div>
      <div class="campo"><label for="n-p">Plazo</label><input id="n-p" name="plazo" type="date" min="${hoyISO()}"></div></div></form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="n-ok">Crear acción</button>`,
  });
  md.el.querySelector('#n-ok').addEventListener('click', async (ev) => {
    const d = datosForm(md.el.querySelector('#f-n'));
    if (!d.titulo.trim() || !d.area_id) return mostrarErrores(md.cuerpo, aviso('Escribe el título y elige el área.'));
    await enviando(ev.target, async () => { try { await post('/acciones', { ...d, responsable_id: d.responsable_id || null, plazo: d.plazo || null }); md.cerrar(); toast('Acción creada', 'ok'); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}

async function detalle(id, recargar) {
  const a = await get(`/acciones/${id}`);
  const cerrada = ['cerrada', 'cancelada'].includes(a.estado);
  const cfg = a.metodologia;
  const md = modal({
    titulo: `${a.codigo} · ${a.titulo}`, ancho: true,
    cuerpo: html`<div class="fila" style="gap:8px">${chipAccion(a)}<span class="chip neutro">${ORIGEN[a.origen]}</span></div>
      <div class="campos" style="margin-top:10px">
        <div><div class="mini">Área</div>${a.area_nombre || '—'}</div><div><div class="mini">Responsable</div>${a.responsable_nombre || '—'}</div>
        <div><div class="mini">Plazo</div>${a.plazo ? fFecha(a.plazo) : '—'}</div>${a.fecha_cierre ? html`<div><div class="mini">Cierre</div>${fFecha(a.fecha_cierre)}</div>` : ''}</div>
      ${a.descripcion ? html`<p style="white-space:pre-wrap">${a.descripcion}</p>` : ''}
      ${a.linea ? html`<div class="alerta-caja info"><b>Riesgo asociado:</b> ${a.linea.peligro_texto} (${a.linea.actividad_texto}) · inicial ${chipNivel(cfg, a.linea.nivel_clave, a.linea.nivel_numero)}${a.matriz_codigo ? html` · <a href="#/matrices/${a.matriz_id}" data-cerrar>${a.matriz_codigo} v${a.matriz_version}</a>` : ''}</div>` : ''}
      ${a.comentario_cierre ? html`<div class="alerta-caja ${a.estado === 'cerrada' ? 'ok' : ''}"><b>${a.estado === 'cerrada' ? 'Cierre' : 'Cancelación'}:</b> ${a.comentario_cierre}</div>` : ''}
      ${a.reevaluaciones.length ? html`<h3>Reevaluación del riesgo</h3><ul>${a.reevaluaciones.map((r) => html`<li>${fFecha(r.fecha)} · P ${r.prob_codigo} S ${r.sev_codigo} → ${chipNivel(cfg, r.nivel_clave, r.nivel_numero)}</li>`)}</ul>` : ''}
      <h3>Evidencias</h3><div id="evid"></div>
      ${a.puede_actualizar && !cerrada ? html`<div class="campo" style="margin-top:8px"><label for="ev-f">Adjuntar evidencia (fotos o documentos)</label><input id="ev-f" type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"></div>` : ''}`,
    pie: !cerrada && a.puede_actualizar ? html`<button class="btn" data-cerrar>Cerrar ventana</button>
      ${a.puede_gestionar ? html`<button class="btn peligro" id="x-can">Cancelar acción</button>` : ''}
      ${a.estado === 'pendiente' ? html`<button class="btn" id="x-proc">Marcar «en proceso»</button>` : ''}
      <button class="btn ok" id="x-cer">Cerrar acción…</button>` : html`<button class="btn" data-cerrar>Cerrar ventana</button>`,
    alCerrar: () => recargar(),
  });
  const pintarEvid = (lista) => pintar(md.el.querySelector('#evid'), lista.length ? html`<div class="fotos">${lista.map((e) => (e.mime?.startsWith('image/') ? html`<a href="/api/archivos/${e.id}" target="_blank" rel="noopener"><img src="/api/archivos/${e.id}" alt="${e.nombre_original}"></a>` : html`<a class="btn chico" href="/api/archivos/${e.id}" target="_blank" rel="noopener">${ico('archivo')} ${e.nombre_original}</a>`))}</div>` : html`<p class="suave chico">Sin evidencias todavía.</p>`);
  pintarEvid(a.evidencias);
  md.el.querySelector('#ev-f')?.addEventListener('change', async (ev) => {
    const files = await Promise.all([...ev.target.files].map((x) => comprimirImagen(x)));
    if (!files.length) return;
    const fd = new FormData(); fd.append('entidad', 'accion'); fd.append('entidad_id', a.id); files.forEach((x) => fd.append('archivos', x, x.name));
    try { await api('POST', '/archivos', fd); const n = await get(`/acciones/${a.id}`); a.evidencias = n.evidencias; pintarEvid(n.evidencias); toast('Evidencia adjuntada', 'ok'); } catch (e) { falla(e); }
    ev.target.value = '';
  });
  md.el.querySelector('#x-proc')?.addEventListener('click', async () => { try { await put(`/acciones/${a.id}`, { estado: 'en_proceso' }); toast('Acción en proceso'); md.cerrar(); } catch (e) { falla(e); } });
  md.el.querySelector('#x-can')?.addEventListener('click', () => {
    const m2 = modal({ titulo: 'Cancelar acción', cuerpo: html`<div class="campo"><label for="cm">Motivo *</label><textarea id="cm" rows="3" maxlength="500"></textarea></div>`, pie: html`<button class="btn" data-cerrar>Volver</button><button class="btn peligro" id="cm-ok">Cancelar acción</button>` });
    m2.el.querySelector('#cm-ok').addEventListener('click', async (ev) => {
      const t = m2.el.querySelector('#cm').value.trim(); if (!t) return mostrarErrores(m2.cuerpo, aviso('Escribe el motivo.'));
      await enviando(ev.target, async () => { try { await post(`/acciones/${a.id}/cancelar`, { motivo: t }); m2.cerrar(); md.cerrar(); } catch (e) { mostrarErrores(m2.cuerpo, e); } });
    });
  });
  md.el.querySelector('#x-cer')?.addEventListener('click', () => cerrarAccion(a, md, () => get(`/acciones/${a.id}`).then((n) => { a.evidencias = n.evidencias; pintarEvid(n.evidencias); })));
}

function cerrarAccion(a, padre, refrescarEvid) {
  const cfg = a.metodologia;
  let nuevo = estadoEval(cfg, a.linea?.prob_res_codigo, a.linea?.sev_res_codigo, a.linea?.indices_res);
  const md = modal({
    titulo: 'Cerrar acción', ancho: !!a.linea,
    cuerpo: html`<div class="campo"><label for="c-c">¿Qué se hizo? *</label><textarea id="c-c" rows="3" maxlength="1500" placeholder="Describe brevemente lo realizado"></textarea></div>
      ${a.evidencias.length ? html`<div class="alerta-caja ok">Tiene ${a.evidencias.length} evidencia(s) adjunta(s).</div>` : html`<div class="alerta-caja">Falta adjuntar evidencia (foto o documento). Hazlo en la ventana anterior o confirma que no hay:<label class="checks" style="margin-top:6px"><input type="checkbox" id="c-se"> No hay evidencia disponible</label></div>`}
      ${a.linea ? html`<h3>Reevaluar el riesgo después de la acción</h3><p class="chico suave">Riesgo inicial: ${chipNivel(cfg, a.linea.nivel_clave, a.linea.nivel_numero)}. Elige cómo queda ahora, o indica que no cambia.</p>
        <label class="checks"><input type="checkbox" id="c-sc"> El riesgo no cambia con esta acción</label>
        <div style="margin-top:8px"><div id="c-g"></div><div id="c-r"></div></div>` : ''}`,
    pie: html`<button class="btn" data-cerrar>Volver</button><button class="btn ok" id="c-ok">Cerrar acción</button>`,
  });
  const pintarG = () => {
    if (!a.linea) return;
    pintar(md.el.querySelector('#c-g'), evaluador(cfg, nuevo, 'c'));
    pintar(md.el.querySelector('#c-r'), resumenEval(cfg, nuevo, cfg.tipo === 'suma' ? 'Responde las preguntas para ver cómo queda el riesgo.' : 'Elige una celda'));
  };
  pintarG();
  md.el.addEventListener('click', (ev) => { if (clickEvaluador(ev, cfg, nuevo, 'c')) { md.el.querySelector('#c-sc').checked = false; pintarG(); } });
  md.el.querySelector('#c-sc')?.addEventListener('change', (e) => { if (e.target.checked) { nuevo = estadoEval(cfg, null, null, null); pintarG(); } });
  md.el.querySelector('#c-ok').addEventListener('click', async (ev) => {
    limpiarErrores(md.cuerpo);
    const body = { comentario: md.el.querySelector('#c-c').value.trim(), sin_evidencia: !!md.el.querySelector('#c-se')?.checked };
    if (body.comentario.length < 5) return mostrarErrores(md.cuerpo, aviso('Describe brevemente qué se hizo.'));
    if (a.linea) { if (evaluar(cfg, nuevo.p, nuevo.s)) body.reevaluacion = { prob_codigo: nuevo.p, sev_codigo: nuevo.s }; else if (md.el.querySelector('#c-sc').checked) body.sin_cambio = true; else return mostrarErrores(md.cuerpo, aviso('Reevalúa el riesgo o marca que no cambia.')); }
    await enviando(ev.target, async () => {
      try { await post(`/acciones/${a.id}/cerrar`, body); md.cerrar(); padre.cerrar(); toast('Acción cerrada', 'ok'); }
      catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
