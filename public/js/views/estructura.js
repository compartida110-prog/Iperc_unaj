import { state, get, post, put, del, api, html, pintar, raw, rol, titulo, bind, modal, confirmar, datosForm, mostrarErrores, limpiarErrores, enviando, toast, falla, opciones, aviso, descargar, ico } from '../core.js';
import { areasEditables } from './matrices.js';

const TIPOS = ['facultad', 'departamento', 'escuela', 'laboratorio', 'taller', 'oficina', 'aula', 'planta', 'servicio', 'otro'];

export async function render({ el, recargar }) {
  titulo('Áreas y procesos');
  const areas = await get('/estructura/areas');
  const gestor = rol('responsable_sst', 'admin');
  const editables = new Set(areasEditables().map((a) => a.id));

  const hijos = (sedeId, padre) => areas.filter((a) => a.sede_id === sedeId && (a.parent_id ?? null) === padre);
  const filas = (sedeId, padre = null, nivel = 0) => hijos(sedeId, padre).map((a) => html`
    <tr class="${a.activo ? '' : 'copiada'}"><td data-l="Área" style="padding-left:${10 + nivel * 22}px">${nivel ? '↳ ' : ''}<b>${a.nombre}</b>${a.activo ? '' : html` <span class="chip neutro">Inactiva</span>`}${a.codigo ? html`<div class="mini">${a.codigo}</div>` : ''}</td>
      <td data-l="Tipo">${a.tipo}</td><td data-l="Jefe">${a.jefe_nombre || html`<span class="mini">Sin jefe asignado</span>`}</td><td data-l="Procesos" class="num">${a.procesos}</td><td data-l="Vigentes" class="num">${a.matrices_vigentes}</td>
      <td><div class="fila" style="gap:4px;flex-wrap:nowrap"><button class="btn chico" data-act="procesos" data-id="${a.id}">Procesos</button>${gestor ? html`<button class="btn chico" data-act="editar" data-id="${a.id}">Editar</button>` : ''}</div></td></tr>${filas(sedeId, a.id, nivel + 1)}`);

  pintar(el, html`<div class="fila entre"><h1>Áreas, procesos y actividades</h1>${gestor ? html`<div class="fila"><button class="btn" data-act="importar">Importar desde Excel</button><button class="btn" data-act="sede">+ Sede</button><button class="btn primario" data-act="area">+ Área</button></div>` : ''}</div>
    <p class="suave">Aquí se registra la estructura de la universidad. Las matrices IPERC se elaboran por área y proceso.</p>
    ${state.boot.sedes.map((s) => html`<div class="tarjeta"><h2>${s.nombre}${s.ciudad ? html` <span class="mini">· ${s.ciudad}</span>` : ''}</h2>
      ${hijos(s.id, null).length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Área</th><th>Tipo</th><th>Jefe</th><th class="num">Procesos</th><th class="num">Matrices vigentes</th><th></th></tr></thead><tbody>${filas(s.id)}</tbody></table></div>` : html`<p class="vacio">Esta sede aún no tiene áreas.</p>`}</div>`)}`);

  bind(el, {
    sede: () => dialogoSede(recargar),
    area: () => dialogoArea(null, areas, recargar),
    editar: (b) => dialogoArea(areas.find((a) => String(a.id) === b.dataset.id), areas, recargar),
    procesos: (b) => dialogoProcesos(areas.find((a) => String(a.id) === b.dataset.id), editables.has(Number(b.dataset.id))),
    importar: () => dialogoImportar(recargar),
  });
}

function dialogoSede(recargar) {
  const md = modal({ titulo: 'Nueva sede', cuerpo: html`<form id="f"><div class="campo"><label for="s-n">Nombre *</label><input id="s-n" name="nombre" maxlength="120"></div><div class="campo"><label for="s-c">Ciudad</label><input id="s-c" name="ciudad" maxlength="120"></div></form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Crear sede</button>` });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const d = datosForm(md.el.querySelector('#f')); if (!d.nombre.trim()) return mostrarErrores(md.cuerpo, aviso('Escribe el nombre.'));
    await enviando(ev.target, async () => { try { await post('/estructura/sedes', d); toast('Sede creada. Actualizando…', 'ok'); setTimeout(() => location.reload(), 600); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}

function dialogoArea(a, todas, recargar) {
  const jefes = state.boot.usuarios.filter((u) => u.roles.includes('jefe_area')).map((u) => [u.id, u.nombre]);
  const md = modal({
    titulo: a ? 'Editar área' : 'Nueva área',
    cuerpo: html`<form id="f"><div class="campos">
      <div class="campo"><label for="a-n">Nombre *</label><input id="a-n" name="nombre" maxlength="160" value="${a?.nombre ?? ''}"></div>
      <div class="campo"><label for="a-s">Sede *</label><select id="a-s" name="sede_id">${opciones(state.boot.sedes.map((s) => [s.id, s.nombre]), a?.sede_id, 'Elige…')}</select></div>
      <div class="campo"><label for="a-t">Tipo</label><select id="a-t" name="tipo">${opciones(TIPOS.map((t) => [t, t]), a?.tipo ?? 'laboratorio')}</select></div>
      <div class="campo"><label for="a-p">Depende de</label><select id="a-p" name="parent_id">${opciones(todas.filter((x) => x.id !== a?.id).map((x) => [x.id, x.nombre]), a?.parent_id, 'Ninguna (nivel superior)')}</select></div>
      <div class="campo"><label for="a-j">Jefe / responsable del área</label><select id="a-j" name="jefe_id">${opciones(jefes, a?.jefe_id, 'Sin asignar')}</select>
        <div class="ayuda">Solo aparecen usuarios con rol «Jefe de laboratorio o área». Se asignan en Usuarios.</div></div>
      <div class="campo"><label for="a-c">Código</label><input id="a-c" name="codigo" maxlength="30" value="${a?.codigo ?? ''}"></div>
      ${a ? html`<div class="campo"><label class="checks" style="margin-top:26px"><input type="checkbox" name="activo" ${a.activo ? raw('checked') : raw('')}> Área activa</label></div>` : ''}</div></form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Guardar</button>`,
  });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const f = md.el.querySelector('#f'); const d = datosForm(f);
    if (!d.nombre.trim() || !d.sede_id) return mostrarErrores(md.cuerpo, aviso('Escribe el nombre y elige la sede.'));
    const body = { ...d, parent_id: d.parent_id || null, jefe_id: d.jefe_id || null, codigo: d.codigo || null };
    await enviando(ev.target, async () => { try { if (a) await put(`/estructura/areas/${a.id}`, body); else await post('/estructura/areas', body); toast('Área guardada. Actualizando…', 'ok'); setTimeout(() => location.reload(), 500); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}

async function dialogoProcesos(area, puedeEditar) {
  const md = modal({ titulo: `Procesos y actividades · ${area.nombre}`, ancho: true, cuerpo: html`<p class="cargando">Cargando…</p>`, pie: html`<button class="btn primario" data-cerrar>Listo</button>` });
  async function pintarLista() {
    const ps = await get(`/estructura/areas/${area.id}/procesos`);
    pintar(md.cuerpo, html`${ps.length ? ps.map((p) => html`<div class="tarjeta" style="padding:12px"><div class="fila entre"><b>${p.nombre}</b>${puedeEditar ? html`<button class="btn chico fantasma" data-p-del="${p.id}" aria-label="Quitar proceso ${p.nombre}">Quitar proceso</button>` : ''}</div>
        <ul style="margin:6px 0">${p.actividades.map((x) => html`<li>${x.nombre} <span class="mini">${x.rutinaria ? 'rutinaria' : 'no rutinaria'}</span> ${puedeEditar ? html`<button class="btn chico fantasma" data-a-del="${x.id}" aria-label="Quitar actividad ${x.nombre}">${ico('cerrar')}</button>` : ''}</li>`)}</ul>
        ${puedeEditar ? html`<form class="fila" data-nueva-act="${p.id}"><input name="nombre" aria-label="Nueva actividad en ${p.nombre}" placeholder="Nueva actividad" style="flex:1;min-width:180px" maxlength="200"><label class="checks"><input type="checkbox" name="rutinaria" checked> Rutinaria</label><button class="btn chico" type="submit">Agregar</button></form>` : ''}</div>`)
      : html`<p class="vacio">Esta área aún no tiene procesos.</p>`}
      ${puedeEditar ? html`<form class="fila" id="f-np"><input name="nombre" aria-label="Nuevo proceso" placeholder="Nuevo proceso (ej.: Hilado, Atención en ventanilla)" style="flex:1;min-width:200px" maxlength="160"><button class="btn primario" type="submit">Agregar proceso</button></form>` : html`<p class="suave chico">Solo el Responsable SST o el jefe del área pueden modificar los procesos.</p>`}`);
  }
  md.cuerpo.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    try {
      if (f.id === 'f-np') { if (!f.nombre.value.trim()) return; await post(`/estructura/areas/${area.id}/procesos`, { nombre: f.nombre.value }); }
      else if (f.dataset.nuevaAct) { if (!f.nombre.value.trim()) return; await post(`/estructura/procesos/${f.dataset.nuevaAct}/actividades`, { nombre: f.nombre.value, rutinaria: f.rutinaria.checked }); }
      await pintarLista();
    } catch (e) { falla(e); }
  });
  md.cuerpo.addEventListener('click', async (ev) => {
    const p = ev.target.closest('[data-p-del]'); const a = ev.target.closest('[data-a-del]');
    try {
      if (p && await confirmar('¿Quitar este proceso? Las matrices existentes conservan su texto.', { si: 'Quitar', peligro: true })) { await del(`/estructura/procesos/${p.dataset.pDel}`); await pintarLista(); }
      if (a) { await del(`/estructura/actividades/${a.dataset.aDel}`); await pintarLista(); }
    } catch (e) { falla(e); }
  });
  try { await pintarLista(); } catch (e) { falla(e); }
}

function dialogoImportar() {
  const md = modal({
    titulo: 'Importar estructura desde Excel o CSV',
    cuerpo: html`<p>Columnas: <code>sede</code>, <code>area</code> (obligatorias), <code>tipo</code>, <code>proceso</code>, <code>actividad</code>, <code>rutinaria</code>. Si algo ya existe, no se duplica.</p>
      <p><a href="/api/estructura/plantilla.xlsx">Descargar plantilla de ejemplo</a></p>
      <div class="campo"><label for="f">Archivo (.xlsx o .csv)</label><input id="f" type="file" accept=".xlsx,.csv"></div><div id="res"></div>`,
    pie: html`<button class="btn" data-cerrar>Cerrar</button><button class="btn primario" id="ok">Importar</button>`,
  });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const file = md.el.querySelector('#f').files[0]; if (!file) return mostrarErrores(md.cuerpo, aviso('Elige un archivo.'));
    const fd = new FormData(); fd.append('archivo', file);
    await enviando(ev.target, async () => {
      try {
        const r = await api('POST', '/estructura/importar', fd);
        pintar(md.el.querySelector('#res'), html`<div class="alerta-caja ok">Sedes nuevas: <b>${r.sedes}</b> · Áreas nuevas: <b>${r.areas}</b> · Procesos: <b>${r.procesos}</b> · Actividades: <b>${r.actividades}</b>. Recarga la página para verlas.</div>
          ${r.errores.length ? html`<div class="alerta-caja peligro"><b>${r.errores.length} fila(s) con error:</b><ul>${r.errores.slice(0, 20).map((x) => html`<li>Fila ${x.fila}: ${x.error}</li>`)}</ul></div>` : ''}<button class="btn" id="b-rec">Recargar</button>`);
        md.el.querySelector('#b-rec').addEventListener('click', () => location.reload());
      } catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
