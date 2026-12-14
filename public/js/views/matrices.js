import { state, get, post, html, pintar, qs, rol, cfgActiva, fFecha, titulo, opciones, bind, modal, datosForm, mostrarErrores, limpiarErrores, enviando, chipEstadoMatriz, chipNivel, falla, toast, ESTADOS_MATRIZ, descargar, raw, aviso } from '../core.js';

/** Áreas donde el usuario puede crear matrices (todas para el Responsable SST; las suyas y dependientes para el jefe). */
export function areasEditables() {
  const todas = state.boot.areas;
  if (rol('responsable_sst')) return todas;
  const mias = new Set(todas.filter((a) => a.jefe_id === state.boot.user.id).map((a) => a.id));
  let crecio = true;
  while (crecio) { crecio = false; for (const a of todas) if (a.parent_id && mias.has(a.parent_id) && !mias.has(a.id)) { mias.add(a.id); crecio = true; } }
  return todas.filter((a) => mias.has(a.id));
}
const nombreAreaCompleto = (a) => `${state.boot.sedes.find((s) => s.id === a.sede_id)?.nombre ?? ''} · ${a.nombre}`;

export async function render({ el, query }) {
  titulo('Matrices IPERC');
  const f = { q: query.q || '', estado: query.estado || '', sede_id: query.sede_id || '', area_id: query.area_id || '' };
  const lista = await get(`/matrices${qs(f)}`);
  const cfg = cfgActiva();
  const puedeCrear = rol('responsable_sst', 'jefe_area') && areasEditables().length > 0;
  const areas = state.boot.areas.filter((a) => !f.sede_id || String(a.sede_id) === String(f.sede_id));

  pintar(el, html`
    <div class="fila entre"><h1>Matrices IPERC</h1>
      <div class="fila">
        ${rol('responsable_sst', 'comite', 'autoridad', 'admin') ? html`<a class="btn" href="/api/exportar/matrices.xlsx${qs(f)}">Exportar lista (Excel)</a>` : ''}
        ${puedeCrear ? html`<button class="btn primario" data-act="nueva">+ Nueva matriz</button>` : ''}</div></div>
    <form class="tarjeta campos" id="f-filtros" role="search">
      <div class="campo"><label for="fq">Buscar</label><input id="fq" name="q" value="${f.q}" placeholder="Código o título"></div>
      <div class="campo"><label for="fe">Estado</label><select id="fe" name="estado">${opciones(Object.entries(ESTADOS_MATRIZ).map(([k, v]) => [k, v[0]]), f.estado, 'Todos')}</select></div>
      <div class="campo"><label for="fsd">Sede</label><select id="fsd" name="sede_id">${opciones(state.boot.sedes.map((s) => [s.id, s.nombre]), f.sede_id, 'Todas')}</select></div>
      <div class="campo"><label for="far">Área</label><select id="far" name="area_id">${opciones(areas.map((a) => [a.id, a.nombre]), f.area_id, 'Todas')}</select></div>
    </form>
    ${lista.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Código</th><th>Título</th><th>Área</th><th>Estado</th><th>Riesgos</th><th>Vigencia</th></tr></thead><tbody>
      ${lista.map((m) => html`<tr>
        <td data-l="Código"><a href="#/matrices/${m.id}"><b>${m.codigo}</b> v${m.version}</a></td>
        <td data-l="Título">${m.titulo}${m.requiere_revision ? html` <span class="chip peligro">Revisar</span>` : ''}<div class="mini">Elaboró: ${m.elaborado_nombre}</div></td>
        <td data-l="Área">${m.area_nombre}<div class="mini">${m.sede_nombre}</div></td>
        <td data-l="Estado">${chipEstadoMatriz(m.estado)}</td>
        <td data-l="Riesgos">${m.n_lineas ? html`<div class="fila" style="gap:4px">${cfg.niveles.slice().sort((a, b) => b.orden - a.orden).filter((n) => m.niveles[n.clave]).map((n) => html`<span class="chip" style="background:${n.color};color:${n.orden === 2 ? '#000' : '#fff'}" title="${n.etiqueta}">${m.niveles[n.clave]} ${n.etiqueta}</span>`)}</div><div class="mini">${m.n_lineas} filas</div>` : html`<span class="mini">Sin filas</span>`}</td>
        <td data-l="Vigencia">${m.vigente_hasta ? html`${fFecha(m.vigente_desde)} – ${fFecha(m.vigente_hasta)}` : html`<span class="mini">—</span>`}</td></tr>`)}
    </tbody></table></div>` : html`<div class="tarjeta vacio">${f.q || f.estado || f.area_id || f.sede_id ? 'No hay matrices con esos filtros.' : 'Aún no hay matrices para mostrar.'}${puedeCrear ? html`<br><button class="btn primario" style="margin-top:10px" data-act="nueva">Crear la primera matriz</button>` : ''}</div>`}`);

  const form = el.querySelector('#f-filtros');
  let t;
  form.addEventListener('input', (ev) => { if (ev.target.name === 'q') { clearTimeout(t); t = setTimeout(aplicar, 350); } });
  form.addEventListener('change', (ev) => { if (ev.target.name === 'sede_id') form.area_id.value = ''; if (ev.target.name !== 'q') aplicar(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); aplicar(); });
  function aplicar() { location.hash = `#/matrices${qs(datosForm(form))}`; }

  bind(el, { nueva: () => dialogoNueva(lista) });
}

function dialogoNueva(existentes) {
  const areas = areasEditables();
  const m = modal({
    titulo: 'Nueva matriz IPERC',
    cuerpo: html`<form id="f-nueva" novalidate>
      <div class="ayuda" style="margin-bottom:10px">La matriz usa la estructura por área, actividad y tarea, con puesto de trabajo y máquinas o equipos en cada fila. Metodología de riesgo: <b>${state.boot.metodologia?.nombre || 'la activa'}</b> (se cambia en «Metodología de riesgo»).</div>
      <div class="campo"><label for="n-area">Área o laboratorio *</label><select id="n-area" name="area_id" required>${opciones(areas.map((a) => [a.id, nombreAreaCompleto(a)]), '', 'Elige el área…')}</select></div>
      <div class="campo"><label for="n-proc">Proceso (opcional)</label><select id="n-proc" name="proceso_id" disabled><option value="">Primero elige un área</option></select></div>
      <div class="campo"><label for="n-pue">Puesto de trabajo</label><input id="n-pue" name="puesto_trabajo" maxlength="200" placeholder="Ej.: Operadores de planta"></div>
      <div class="campo"><label for="n-cen">Centro de trabajo</label><input id="n-cen" name="centro_trabajo" maxlength="200" placeholder="Ej.: Planta de tratamiento – Ayabacas"></div>
      <div class="campo"><label for="n-tit">Título *</label><input id="n-tit" name="titulo" maxlength="200" required placeholder="Ej.: IPERC del Laboratorio de Textil – 2026"></div>
      <div class="campo"><label for="n-fec">Fecha de identificación de peligros</label><input id="n-fec" name="fecha_identificacion" type="date"></div>
      <div class="campo"><label for="n-cop">Partir de una matriz existente (opcional)</label>
        <select id="n-cop" name="copiar_de">${opciones(existentes.map((x) => [x.id, `${x.codigo} v${x.version} · ${x.area_nombre}`]), '', 'No, empezar en blanco')}</select>
        <div class="ayuda">Las filas copiadas quedan marcadas «por revisar»: hay que confirmar cada una antes de enviar a revisión. La matriz nueva usa la metodología de la matriz de origen.</div></div>
      <div class="ayuda">Los pasos siguientes: registrar participantes, agregar filas de peligros, evaluar riesgos, proponer controles y enviar a revisión.</div>
    </form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="n-ok">Crear matriz</button>`,
  });
  const form = m.el.querySelector('#f-nueva');
  form.area_id.addEventListener('change', async () => {
    const sel = form.proceso_id;
    if (!form.area_id.value) { sel.disabled = true; pintar(sel, html`<option value="">Primero elige un área</option>`); return; }
    try {
      const ps = await get(`/estructura/areas/${form.area_id.value}/procesos`);
      pintar(sel, opciones(ps.map((p) => [p.id, p.nombre]), '', ps.length ? 'Sin proceso específico' : 'El área aún no tiene procesos registrados'));
      sel.disabled = false;
    } catch (e) { falla(e); }
  });
  m.el.querySelector('#n-ok').addEventListener('click', async (ev) => {
    limpiarErrores(m.cuerpo);
    const d = datosForm(form);
    if (!d.area_id || !d.titulo.trim()) { mostrarErrores(m.cuerpo, aviso('Elige el área y escribe un título.')); return; }
    await enviando(ev.target, async () => {
      try {
        const cuerpo = { area_id: d.area_id, titulo: d.titulo, proceso_id: d.proceso_id || null, puesto_trabajo: d.puesto_trabajo || null, centro_trabajo: d.centro_trabajo || null, fecha_identificacion: d.fecha_identificacion || null, copiar_de: d.copiar_de || null };
        const r = await post('/matrices', cuerpo);
        m.cerrar(); toast(`Matriz ${r.codigo} creada`, 'ok'); location.hash = `#/matrices/${r.id}`;
      } catch (e) { mostrarErrores(m.cuerpo, e); }
    });
  });
}
