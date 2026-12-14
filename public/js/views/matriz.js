import { state, get, post, put, del, api, ROLES, html, pintar, raw, rol, fFecha, fFechaHora, hoyISO, titulo, bind, modal, confirmar, datosForm, mostrarErrores, limpiarErrores, enviando, toast, falla, chipNivel, detalleEval, chipEstadoMatriz, ESTADOS_MATRIZ, JERARQUIA_TXT, opciones, aviso, ApiError, errorMsg, catalogo, formatoDe, etiquetasDe, ico } from '../core.js';
import { editarLinea } from './matriz_linea.js';

const rsTexto = (cfg, clave) => {
  const n = cfg.niveles.find((x) => x.clave === clave);
  return n && n.significativo !== undefined && n.significativo !== null ? html`<div class="mini">Riesgo significativo: <b>${n.significativo ? 'SÍ' : 'NO'}</b></div>` : '';
};
const TIPOS_PART = { autoridad: 'Autoridad', responsable_sst: 'Responsable de SST', comite: 'Comité de SST', jefe: 'Jefe de oficina o laboratorio', trabajador: 'Empleado', otro: 'Otro' };
// Tipo de participante que corresponde al rol del integrante registrado (el primero que aplique)
const TIPO_POR_ROL = [['autoridad', 'autoridad'], ['responsable_sst', 'responsable_sst'], ['comite', 'comite'], ['jefe_area', 'jefe']];
let tab = 'matriz';
let vista = null; // 'tabla' o 'tarjetas'; por defecto, tabla en pantallas anchas

// Celdas fusionadas del formato por área (Área, Actividad y Tarea): filas consecutivas con el mismo valor comparten celda
const rachas = (lineas, clave) => {
  const out = new Array(lineas.length).fill(0); let ini = 0;
  for (let i = 1; i <= lineas.length; i++) if (i === lineas.length || clave(lineas[i]) !== clave(lineas[ini])) { out[ini] = i - ini; ini = i; }
  return out;
};
const LEYENDA_JER = [['1', 'Eliminación'], ['2', 'Sustitución'], ['3', 'Controles de Ingeniería'], ['4', 'Señalización, Alertas y/o Control Administrativo'], ['5', 'EPP adecuado']];
const COLOR_TXT = (hex) => { const h = (hex || '#888888').replace('#', ''); const r = parseInt(h.slice(0, 2), 16); const g = parseInt(h.slice(2, 4), 16); const b = parseInt(h.slice(4, 6), 16); return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#000' : '#fff'; };

export async function render({ el, params, recargar }) {
  const id = params.id;
  const d = await get(`/matrices/${id}`);
  const { matriz: m, config: cfg, participantes, lineas, permisos, jerarquia } = d;
  titulo(`${m.codigo} v${m.version}`);
  const procesos = permisos.editar ? await get(`/estructura/areas/${m.area_id}/procesos`) : [];
  const formato = formatoDe(cfg);
  const copiadas = lineas.filter((l) => l.copiada).length;
  const alertasTotal = lineas.reduce((n, l) => n + (l.alertas?.length || 0), 0);

  pintar(el, html`
    <p class="volver"><a href="#/matrices">${ico('volver')}Matrices</a></p>
    <div class="fila entre" style="align-items:flex-start">
      <div><h1 style="margin-bottom:4px">${m.titulo}</h1>
        <div class="fila" style="gap:8px"><b>${m.codigo}</b><span>versión ${m.version}</span>${chipEstadoMatriz(m.estado)}${m.requiere_revision ? html`<span class="chip peligro">Requiere revisión</span>` : ''}</div></div>
      <div class="fila" id="acciones-matriz">
        ${permisos.enviar ? html`<button class="btn primario" data-act="enviar">Enviar a revisión</button>` : ''}
        ${permisos.aprobar ? html`<button class="btn ok" data-act="aprobar">Aprobar</button>` : ''}
        ${permisos.rechazar ? html`<button class="btn" data-act="devolver">Devolver con observaciones</button>` : ''}
        ${permisos.nueva_version ? html`<button class="btn" data-act="version">Nueva versión</button>` : ''}
        ${permisos.archivar ? html`<button class="btn" data-act="archivar">Archivar</button>` : ''}
        <a class="btn" href="/api/matrices/${m.id}/export.pdf">PDF</a>
        <a class="btn" href="/api/matrices/${m.id}/export.xlsx">Excel</a>
        ${permisos.editar ? html`<button class="btn" data-act="editar-datos">Editar datos</button>` : ''}
        ${permisos.eliminar ? html`<button class="btn peligro" data-act="eliminar">Eliminar borrador</button>` : ''}
      </div></div>

    ${m.requiere_revision ? html`<div class="alerta-caja peligro"><b>Hay que revisar esta matriz:</b> ${m.motivo_revision || 'se registró un incidente grave en el área.'} Crea una nueva versión para actualizarla.</div>` : ''}
    ${m.estado === 'borrador' && m.motivo_version ? html`<div class="alerta-caja info"><b>Motivo de esta versión:</b> ${m.motivo_version}</div>` : ''}
    <div class="tarjeta ficha"><div class="campos">
      <div><div class="mini">Área</div>${m.area_nombre}<div class="mini">${m.sede_nombre}</div></div>
      <div><div class="mini">Proceso</div>${m.proceso_nombre || '—'}</div>
      <div><div class="mini">Puesto de trabajo</div>${m.puesto_trabajo || '—'}</div>
      <div><div class="mini">Centro de trabajo</div>${m.centro_trabajo || '—'}</div>
      <div><div class="mini">Identificación de peligros</div>${fFecha(m.fecha_identificacion)}</div>
      <div><div class="mini">Vigencia</div>${m.vigente_hasta ? html`${fFecha(m.vigente_desde)} – ${fFecha(m.vigente_hasta)}` : '—'}</div>
      <div><div class="mini">Elaboró</div>${m.elaborado_nombre || '—'}</div>
      <div><div class="mini">Aprobó</div>${m.aprobado_nombre ? html`${m.aprobado_nombre}<div class="mini">${fFecha(m.fecha_aprobacion)}</div>` : '—'}</div>
      <div><div class="mini">Metodología</div>${m.metodologia_nombre}${m.metodologia_snapshot ? html`<div class="mini">congelada al aprobar</div>` : ''}</div>
      ${formato === 'area' ? html`<div><div class="mini">Responsable de SST</div>${state.boot.config.responsable_sst_nombre || m.aprobado_nombre || '—'}</div>
      <div><div class="mini">Fecha de actualización</div>${fFecha(m.actualizado_en)}</div>` : ''}
      ${formato !== 'indices' ? html`<div style="grid-column:1/-1"><div class="mini">Equipo evaluador</div>${participantes.length ? participantes.map((p) => `${p.cargo || TIPOS_PART[p.tipo]}: ${p.nombre}`).join(' · ') : html`<span class="suave">Sin participantes registrados (pestaña Participantes)</span>`}</div>` : ''}
    </div></div>
    ${permisos.editar && copiadas ? html`<div class="alerta-caja"><b>${copiadas} fila(s) copiadas o importadas</b> aún sin revisar. Edítalas una a una o confirma todas si ya las verificaste. <button class="btn chico" data-act="revisadas">Marcar todas como revisadas</button></div>` : ''}

    <div class="tabs" role="tablist">
      ${[['matriz', `Matriz (${lineas.length})`], ['participantes', `Participantes (${participantes.length})`], ['historial', 'Versiones e historial'], ['comentarios', 'Comentarios']].map(([k, t]) => html`<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`)}
    </div>
    <div id="panel"></div>`);

  const panel = el.querySelector('#panel');
  const mostrar = async (k) => {
    tab = k;
    el.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === k)));
    try {
      if (k === 'matriz') pintarMatriz(); else if (k === 'participantes') pintarPartic(); else if (k === 'historial') await pintarHistorial(); else await pintarComentarios();
    } catch (e) { falla(e); }
  };
  el.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) mostrar(b.dataset.tab); });

  // ---------- Pestaña matriz ----------
  function pintarMatriz() {
    const conTabla = formato !== 'indices';
    if (vista === null) vista = window.innerWidth >= 900 ? 'tabla' : 'tarjetas';
    const usaPlantilla = conTabla && vista === 'tabla';
    const barra = html`<div class="fila entre" style="margin-bottom:10px"><div class="fila" style="gap:10px"><div class="chico suave">${alertasTotal ? html`<b style="color:var(--aviso)">${alertasTotal} alerta(s)</b> de controles en las filas.` : ''}</div>
      ${conTabla ? html`<div class="pildoras" role="group" aria-label="Vista de la matriz"><label><input type="radio" name="vista" value="tabla" ${usaPlantilla ? raw('checked') : raw('')}><span>Tabla</span></label><label><input type="radio" name="vista" value="tarjetas" ${usaPlantilla ? raw('') : raw('checked')}><span>Tarjetas</span></label></div>` : ''}</div>
      <div class="fila">${permisos.editar ? html`<button class="btn primario" data-act="nueva-linea">+ Agregar fila</button><button class="btn" data-act="importar">Importar desde Excel</button>` : ''}</div></div>`;
    if (!lineas.length) { pintar(panel, html`${barra}<div class="tarjeta vacio">${permisos.editar ? 'Todavía no hay filas. Agrega la primera fila de peligros o importa una plantilla de Excel.' : 'Esta matriz no tiene filas.'}</div>`); return; }
    if (usaPlantilla) { pintar(panel, html`${barra}${tablaUnaj()}`); alVista(); return; }
    pintar(panel, html`${barra}<div class="tabla-wrap"><table class="matriz-tabla apilar"><thead><tr>
      <th>N.º</th><th>Tarea / puesto</th><th>Peligro</th><th>Riesgo y efecto</th><th>Riesgo inicial</th><th>Controles</th><th>Riesgo residual</th><th>Responsable</th>${permisos.editar ? html`<th></th>` : ''}</tr></thead><tbody>
      ${lineas.map((l, i) => {
    const propuestos = l.controles.filter((c) => !c.existente); const exist = l.controles.filter((c) => c.existente);
    return html`<tr class="${l.copiada ? 'copiada' : ''}">
      <td data-l="N.º">${i + 1}${l.copiada ? html`<div class="chip aviso">Por revisar</div>` : ''}</td>
      <td data-l="Tarea"><b>${l.actividad_texto}</b>${l.proceso_texto ? html`<div class="mini">${l.proceso_texto}</div>` : ''}<div class="mini">${l.puesto_texto ? `${l.puesto_texto} · ` : ''}${l.rutinaria ? 'Rutinaria' : 'No rutinaria'}${l.expuestos ? ` · ${l.expuestos} expuestos` : ''}</div></td>
      <td data-l="Peligro">${l.peligro_texto}${l.categoria_nombre ? html`<div><span class="chip neutro">${l.categoria_nombre}</span></div>` : ''}${l.requisito_legal ? html`<div class="mini">${l.requisito_legal}</div>` : ''}</td>
      <td data-l="Riesgo / consecuencia">${l.riesgo || '—'}${l.consecuencia ? html`<div class="mini">${l.consecuencia}</div>` : ''}</td>
      <td data-l="Riesgo inicial">${chipNivel(cfg, l.nivel_clave, l.nivel_numero)}<div class="mini">${detalleEval(cfg, l.prob_codigo, l.sev_codigo, l.indices)}</div>${rsTexto(cfg, l.nivel_clave)}</td>
      <td data-l="Controles" class="controles">${exist.length || l.controles_existentes ? html`<div class="mini"><b>Existentes:</b> ${[l.controles_existentes, ...exist.map((c) => c.descripcion)].filter(Boolean).join('; ')}</div>` : ''}
        ${propuestos.map((c) => html`<div><span class="chip neutro">${JERARQUIA_TXT[c.jerarquia]}</span> ${c.descripcion}${c.accion_estado ? html` <span class="mini">· acción ${c.accion_estado === 'cerrada' ? 'cerrada' : c.accion_estado.replace('_', ' ')}</span>` : ''}</div>`)}
        ${(l.alertas || []).map((a) => html`<div class="alerta-caja" style="font-size:.78rem;padding:4px 8px;margin:4px 0 0">${ico('alerta')} ${a.texto}</div>`)}
        ${l.justificacion ? html`<div class="mini"><b>Justificación:</b> ${l.justificacion}</div>` : ''}</td>
      <td data-l="Riesgo residual">${l.nivel_res_clave ? html`${chipNivel(cfg, l.nivel_res_clave, l.nivel_res_numero)}<div class="mini">${detalleEval(cfg, l.prob_res_codigo, l.sev_res_codigo, l.indices_res)}</div>${rsTexto(cfg, l.nivel_res_clave)}` : html`<span class="mini">—</span>`}
        ${l.ultima_reeval ? html`<div class="mini">Reevaluado ${fFecha(l.ultima_reeval.fecha)}: ${chipNivel(cfg, l.ultima_reeval.nivel_clave, l.ultima_reeval.nivel_numero)}</div>` : ''}</td>
      <td data-l="Responsable">${l.responsable_nombre || '—'}${l.plazo ? html`<div class="mini">Plazo ${fFecha(l.plazo)}</div>` : ''}</td>
      ${permisos.editar ? html`<td><div class="fila" style="gap:4px;flex-wrap:nowrap"><button class="btn chico" data-act="editar-linea" data-id="${l.id}">Editar</button><button class="btn chico fantasma" data-act="borrar-linea" data-id="${l.id}" aria-label="Borrar fila ${i + 1}">${ico('papelera')}</button></div></td>` : ''}</tr>`;
  })}</tbody></table></div>`);
    alVista();
  }
  function alVista() {
    panel.querySelectorAll('[name=vista]').forEach((r) => r.addEventListener('change', () => { vista = r.value; pintarMatriz(); }));
  }

  // Tabla del formato por área: registro · ÁREA · Actividad · Tarea · Puesto · Máquinas · Peligros · Riesgos · Evaluación · Jerarquía · Reevaluación · Acción de mejora · Responsable
  function tablaUnaj() {
    const rAct = rachas(lineas, (l) => l.proceso_texto || '');
    const rTar = rachas(lineas, (l) => `${l.proceso_texto || ''}\u0001${l.actividad_texto || ''}`);
    const celdaNivel = (clave, numero) => {
      const n = cfg.niveles.find((x) => x.clave === clave);
      return numero != null && n ? html`<td class="num nivel" style="background:${n.color};color:${COLOR_TXT(n.color)}" title="${n.etiqueta}">${numero}</td>` : html`<td class="num">—</td>`;
    };
    const celdaTipo = (clave) => {
      const n = cfg.niveles.find((x) => x.clave === clave);
      return n ? html`<td class="tipo" style="background:${n.color};color:${COLOR_TXT(n.color)}">${n.etiqueta}</td>` : html`<td class="tipo">—</td>`;
    };
    const ctrls = (l, j) => {
      const lista = l.controles.filter((c) => c.jerarquia === j);
      const item = (c) => html`${c.descripcion}${c.existente ? html` <span class="mini">(existente)</span>` : c.accion_estado ? html` <span class="mini">· ${c.accion_estado === 'cerrada' ? 'cerrada' : c.accion_estado.replace('_', ' ')}</span>` : ''}`;
      if (!lista.length) return html`<span class="suave">No aplica</span>`;
      return lista.length === 1 ? html`<div>${item(lista[0])}</div>` : html`<ol class="lista-ctrl">${lista.map((c) => html`<li>${item(c)}</li>`)}</ol>`;
    };
    return html`<div class="registro-cab"><div class="tit"><div>${state.boot.config.institucion}</div><div>SISTEMA DE GESTIÓN DE SEGURIDAD Y SALUD EN EL TRABAJO</div><div>MATRIZ DE IDENTIFICACIÓN DE PELIGROS / EVALUACIÓN DE RIESGOS Y DETERMINACIÓN DE CONTROLES</div></div>
      <div class="cod"><div>Código: ${m.codigo}</div><div>Versión: ${String(m.version).padStart(2, '0')}</div><div>Fecha: ${fFecha(m.fecha_aprobacion || m.fecha_identificacion)}</div></div></div>
    <p><b>PROCESO :</b> ${m.proceso_nombre || m.area_nombre}</p>
    <div class="leyenda-jer" aria-label="Jerarquía de controles">${LEYENDA_JER.map(([n, t]) => html`<span><b>${n}</b> ${t}</span>`)}</div>
    <div class="tabla-wrap"><table class="matriz-unaj"><thead>
      <tr><th rowspan="2" class="vert-th">ÁREA</th><th rowspan="2">Actividad</th><th rowspan="2">Tarea</th><th rowspan="2">Puesto de trabajo</th><th rowspan="2">Máquinas / equipos</th><th rowspan="2" class="claro">Peligros</th><th rowspan="2" class="claro">Riesgos</th>
        <th colspan="4">Evaluación de riesgos</th><th colspan="5">Jerarquía de control</th><th colspan="4">Reevaluación</th><th rowspan="2">Acción de mejora</th><th rowspan="2">Responsable</th>${permisos.editar ? html`<th rowspan="2"></th>` : ''}</tr>
      <tr class="sub"><th title="Nivel de probabilidad">P</th><th title="Nivel de severidad">S</th><th title="Clasificación de riesgo">Clasif.</th><th>Tipo de riesgo</th>
        <th>1 Eliminación</th><th>2 Sustitución</th><th>3 Ingeniería</th><th>4 Administrativo</th><th>5 EPP</th><th>P</th><th>S</th><th>P × S</th><th>Tipo de riesgo</th></tr></thead><tbody>
      ${lineas.map((l, i) => html`<tr class="${l.copiada ? 'copiada' : ''}">
        ${i === 0 ? html`<td class="area-celda" rowspan="${lineas.length}"><div class="vert">${m.area_nombre}</div></td>` : ''}
        ${rAct[i] ? html`<td rowspan="${rAct[i]}"><b>${l.proceso_texto || '—'}</b></td>` : ''}
        ${rTar[i] ? html`<td rowspan="${rTar[i]}">${l.actividad_texto}<div class="mini">${l.rutinaria ? 'Rutinaria' : 'No rutinaria'}</div></td>` : ''}
        <td>${l.puesto_texto || m.puesto_trabajo || '—'}</td><td>${l.maquinas_equipos || html`<span class="suave">No aplica</span>`}</td>
        <td>${l.peligro_texto}${l.categoria_nombre ? html`<div><span class="chip neutro">${l.categoria_nombre}</span></div>` : ''}${l.copiada ? html`<div class="chip aviso">Por revisar</div>` : ''}${(l.alertas || []).map((a) => html`<div class="alerta-caja" style="font-size:.74rem;padding:3px 6px;margin:3px 0 0">${ico('alerta')} ${a.texto}</div>`)}</td>
        <td>${l.riesgo || '—'}${l.consecuencia ? html`<div class="mini">${l.consecuencia}</div>` : ''}${l.controles_existentes ? html`<div class="mini"><b>Existentes:</b> ${l.controles_existentes}</div>` : ''}</td>
        <td class="num">${l.prob_codigo ?? '—'}</td><td class="num">${l.sev_codigo ?? '—'}</td>${celdaNivel(l.nivel_clave, l.nivel_numero)}${celdaTipo(l.nivel_clave)}
        ${['eliminacion', 'sustitucion', 'ingenieria', 'administrativo', 'epp'].map((j) => html`<td>${ctrls(l, j)}</td>`)}
        <td class="num">${l.prob_res_codigo ?? '—'}</td><td class="num">${l.sev_res_codigo ?? '—'}</td>${celdaNivel(l.nivel_res_clave, l.nivel_res_numero)}${celdaTipo(l.nivel_res_clave)}
        <td>${l.accion_mejora || html`<span class="suave">No aplica</span>`}${l.justificacion ? html`<div class="mini"><b>Justificación:</b> ${l.justificacion}</div>` : ''}</td>
        <td>${l.responsable_nombre || '—'}${l.plazo ? html`<div class="mini">Plazo ${fFecha(l.plazo)}</div>` : ''}</td>
        ${permisos.editar ? html`<td><div class="fila" style="gap:4px;flex-wrap:nowrap"><button class="btn chico" data-act="editar-linea" data-id="${l.id}">Editar</button><button class="btn chico fantasma" data-act="borrar-linea" data-id="${l.id}" aria-label="Borrar fila ${i + 1}">${ico('papelera')}</button></div></td>` : ''}</tr>`)}
    </tbody></table></div>`;
  }

  // ---------- Participantes ----------
  function pintarPartic() {
    pintar(panel, html`<div class="tarjeta"><h2>Participantes en la identificación de peligros</h2>
      <p class="suave chico">Es el <b>equipo evaluador</b> que sale en el encabezado de la matriz (autoridad, Comité de SST, empleados…). Se exige al menos uno para enviar a revisión.</p>
      ${participantes.length ? html`<ul>${participantes.map((p) => html`<li><b>${p.nombre}</b>${p.cargo ? ` — ${p.cargo}` : ''} <span class="chip neutro">${TIPOS_PART[p.tipo] || p.tipo}</span> ${permisos.editar ? html`<button class="btn chico fantasma" data-act="quitar-part" data-id="${p.id}" aria-label="Quitar a ${p.nombre}">${ico('cerrar')}</button>` : ''}</li>`)}</ul>` : html`<p class="vacio">Sin participantes registrados.</p>`}
      ${permisos.editar ? html`<hr><form id="f-part" class="campos" novalidate>
        ${(state.boot.usuarios || []).length ? html`<div class="campo" style="grid-column:1/-1"><label for="pp-u">Elegir un integrante registrado</label><select id="pp-u"><option value="">— Escribir a mano —</option>${state.boot.usuarios.map((u) => html`<option value="${u.id}">${u.nombre}${u.cargo ? ` — ${u.cargo}` : ''}</option>`)}</select><div class="ayuda">Completa nombre, cargo y tipo con los datos de la cuenta.</div></div>` : ''}
        <div class="campo"><label for="pp-n">Nombre *</label><input id="pp-n" name="nombre" maxlength="150" required></div>
        <div class="campo"><label for="pp-c">Cargo</label><input id="pp-c" name="cargo" maxlength="150"></div>
        <div class="campo"><label for="pp-t">Tipo</label><select id="pp-t" name="tipo">${opciones(Object.entries(TIPOS_PART), 'trabajador')}</select></div>
        <div class="campo" style="align-self:end"><button class="btn primario" type="submit">Agregar</button></div></form>` : ''}</div>`);
    const f = panel.querySelector('#f-part');
    f?.querySelector('#pp-u')?.addEventListener('change', (ev) => {
      const u = state.boot.usuarios.find((x) => String(x.id) === ev.target.value);
      if (!u) return;
      f.nombre.value = u.nombre;
      f.cargo.value = u.cargo || ROLES[u.roles.find((r) => TIPO_POR_ROL.some(([k]) => k === r))] || '';
      f.tipo.value = (TIPO_POR_ROL.find(([k]) => u.roles.includes(k)) || [, 'trabajador'])[1];
    });
    f?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!f.nombre.value.trim()) { toast('Escribe el nombre del participante', 'error'); return; }
      await enviando(f.querySelector('button'), async () => { try { await post(`/matrices/${m.id}/participantes`, datosForm(f)); tab = 'participantes'; recargar(); } catch (e) { falla(e); } });
    });
  }

  // ---------- Historial ----------
  async function pintarHistorial() {
    const h = await get(`/matrices/${m.id}/historial`);
    pintar(panel, html`<div class="tarjeta"><h2>Versiones</h2><div class="tabla-wrap"><table class="apilar"><thead><tr><th>Versión</th><th>Estado</th><th>Vigencia</th><th>Elaboró</th><th>Aprobó</th><th>Motivo</th></tr></thead><tbody>
      ${h.versiones.map((v) => html`<tr><td data-l="Versión"><a href="#/matrices/${v.id}">v${v.version}</a>${v.id === m.id ? ' (esta)' : ''}</td><td data-l="Estado">${chipEstadoMatriz(v.estado)}</td>
        <td data-l="Vigencia">${v.vigente_desde ? `${fFecha(v.vigente_desde)} – ${fFecha(v.vigente_hasta)}` : '—'}</td><td data-l="Elaboró">${v.elaborado_nombre || '—'}</td><td data-l="Aprobó">${v.aprobado_nombre || '—'}</td><td data-l="Motivo">${v.motivo_version || (v.version === 1 ? 'Versión inicial' : '—')}</td></tr>`)}
    </tbody></table></div></div>
    <div class="tarjeta"><h2>Registro de cambios</h2>${h.eventos.length ? html`<div class="linea-tiempo">${h.eventos.map((e) => html`<div><b>${e.accion.replaceAll('_', ' ')}</b> · ${e.usuario_nombre || 'Sistema'} · <span class="mini">${fFechaHora(e.fecha)}${e.version ? ` · v${e.version}` : ''}</span>${resumenDetalle(e.detalle)}</div>`)}</div>` : html`<p class="vacio">Sin eventos.</p>`}</div>`);
  }
  const resumenDetalle = (d) => {
    if (!d || typeof d !== 'object') return '';
    const partes = Object.entries(d).filter(([, v]) => v !== null && v !== undefined && v !== '').slice(0, 4).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 120)}`);
    return partes.length ? html`<div class="mini">${partes.join(' · ')}</div>` : '';
  };

  // ---------- Comentarios ----------
  async function pintarComentarios() {
    const cs = await get(`/matrices/${m.id}/comentarios`);
    pintar(panel, html`<div class="tarjeta"><h2>Comentarios</h2>
      ${cs.length ? cs.map((c) => html`<div style="border-bottom:1px solid var(--borde);padding:8px 0"><b>${c.usuario_nombre}</b> <span class="mini">${fFechaHora(c.creado_en)}</span><div style="white-space:pre-wrap">${c.texto}</div></div>`) : html`<p class="vacio">Aún no hay comentarios.</p>`}
      ${permisos.comentar ? html`<form id="f-com" style="margin-top:10px"><div class="campo"><label for="cm">Nuevo comentario</label><textarea id="cm" name="texto" rows="2" maxlength="1500" required></textarea></div><button class="btn primario" type="submit">Publicar</button></form>` : ''}</div>`);
    const f = panel.querySelector('#f-com');
    f?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!f.texto.value.trim()) return;
      await enviando(f.querySelector('button'), async () => { try { await post(`/matrices/${m.id}/comentarios`, { texto: f.texto.value }); await pintarComentarios(); } catch (e) { falla(e); } });
    });
  }

  // ---------- Acciones ----------
  const mostrarProblemas = (e, titulo) => modal({
    titulo, cuerpo: html`<p>${e.message}. Corrige lo siguiente:</p><ul>${(e.data?.problemas || []).map((p) => html`<li>${p}</li>`)}</ul>`,
    pie: html`<button class="btn primario" data-cerrar>Entendido</button>`,
  });
  const lineaPorId = (id) => lineas.find((l) => String(l.id) === String(id));
  const accion = {
    'nueva-linea': () => editarLinea({ matriz: m, config: cfg, jerarquia, linea: null, procesos, alGuardar: recargar }),
    'editar-linea': (b) => editarLinea({ matriz: m, config: cfg, jerarquia, linea: lineaPorId(b.dataset.id), procesos, alGuardar: recargar }),
    'borrar-linea': async (b) => { if (await confirmar('¿Borrar esta fila de la matriz? Quedará registrado en el historial.', { si: 'Borrar fila', peligro: true })) { await del(`/matrices/${m.id}/lineas/${b.dataset.id}`); toast('Fila borrada'); recargar(); } },
    'quitar-part': async (b) => { await del(`/matrices/${m.id}/participantes/${b.dataset.id}`); tab = 'participantes'; recargar(); },
    revisadas: async () => { const r = await post(`/matrices/${m.id}/lineas-revisadas`); toast(`${r.revisadas} fila(s) marcadas como revisadas`, 'ok'); recargar(); },
    enviar: async () => {
      if (!(await confirmar('Al enviar a revisión ya no podrás editar la matriz hasta que el Responsable SST la apruebe o la devuelva.', { si: 'Enviar a revisión' }))) return;
      try { await post(`/matrices/${m.id}/enviar`); toast('Matriz enviada a revisión', 'ok'); recargar(); }
      catch (e) { if (e.status === 422) mostrarProblemas(e, 'La matriz aún no está lista'); else throw e; }
    },
    aprobar: () => {
      const vig = state.boot.config.vigencia_meses;
      const md = modal({
        titulo: 'Aprobar matriz',
        cuerpo: html`<p>Al aprobar, se congela la metodología, la matriz queda vigente y se crean automáticamente las acciones del plan para cada control propuesto.</p>
          <form id="f-apr"><div class="campos"><div class="campo"><label for="a-m">Vigencia (meses, máx. 12)</label><input id="a-m" name="vigencia_meses" type="number" min="1" max="12" value="${Math.min(vig, 12)}"></div>
          <div class="campo"><label for="a-d">Vigente desde</label><input id="a-d" name="vigente_desde" type="date" value="${hoyISO()}"></div></div></form>`,
        pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn ok" id="a-ok">Aprobar matriz</button>`,
      });
      md.el.querySelector('#a-ok').addEventListener('click', async (ev) => {
        limpiarErrores(md.cuerpo);
        await enviando(ev.target, async () => {
          try {
            const r = await post(`/matrices/${m.id}/aprobar`, datosForm(md.el.querySelector('#f-apr')));
            md.cerrar(); toast(`Matriz aprobada hasta el ${fFecha(r.vigente_hasta)}. ${r.acciones_creadas} acción(es) creadas.`, 'ok'); recargar();
          } catch (e) { if (e.status === 422) { md.cerrar(); mostrarProblemas(e, 'No se puede aprobar todavía'); } else mostrarErrores(md.cuerpo, e); }
        });
      });
    },
    devolver: () => pedirTexto('Devolver con observaciones', 'Observaciones para quien elaboró la matriz *', 'Devolver', async (t) => { await post(`/matrices/${m.id}/rechazar`, { observaciones: t }); toast('Matriz devuelta a borrador'); recargar(); }),
    version: () => pedirTexto('Nueva versión', 'Motivo de la nueva versión *', 'Crear versión', async (t) => { const r = await post(`/matrices/${m.id}/nueva-version`, { motivo: t }); toast('Nueva versión creada', 'ok'); location.hash = `#/matrices/${r.id}`; },
      'Se copiará la matriz actual como borrador. La versión vigente sigue en uso hasta que se apruebe la nueva.'),
    archivar: async () => { if (await confirmar('Archivar esta versión: dejará de aparecer como matriz vigente.', { si: 'Archivar' })) { await post(`/matrices/${m.id}/archivar`); toast('Matriz archivada'); recargar(); } },
    eliminar: async () => { if (await confirmar('¿Eliminar este borrador? Esta acción no se puede deshacer.', { si: 'Eliminar', peligro: true })) { await del(`/matrices/${m.id}`); toast('Borrador eliminado'); location.hash = '#/matrices'; } },
    'editar-datos': () => {
      const md = modal({
        titulo: 'Datos de la matriz',
        cuerpo: html`<form id="f-dat"><div class="campo"><label for="d-t">Título *</label><input id="d-t" name="titulo" maxlength="200" value="${m.titulo}" required></div>
          <div class="campo"><label for="d-p">Proceso</label><select id="d-p" name="proceso_id">${opciones(procesos.map((p) => [p.id, p.nombre]), m.proceso_id, 'Sin proceso específico')}</select></div>
          <div class="campo"><label for="d-pu">Puesto de trabajo</label><input id="d-pu" name="puesto_trabajo" maxlength="200" value="${m.puesto_trabajo ?? ''}" placeholder="Ej.: Operadores de planta"></div>
          <div class="campo"><label for="d-ce">Centro de trabajo</label><input id="d-ce" name="centro_trabajo" maxlength="200" value="${m.centro_trabajo ?? ''}" placeholder="Ej.: Planta de tratamiento – Ayabacas"></div>
          <div class="campo"><label for="d-f">Fecha de identificación</label><input id="d-f" name="fecha_identificacion" type="date" value="${m.fecha_identificacion ?? ''}"></div></form>`,
        pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="d-ok">Guardar</button>`,
      });
      md.el.querySelector('#d-ok').addEventListener('click', async (ev) => {
        const d = datosForm(md.el.querySelector('#f-dat'));
        await enviando(ev.target, async () => { try { await put(`/matrices/${m.id}`, { titulo: d.titulo, proceso_id: d.proceso_id || null, puesto_trabajo: d.puesto_trabajo || null, centro_trabajo: d.centro_trabajo || null, fecha_identificacion: d.fecha_identificacion || null }); md.cerrar(); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
      });
    },
    importar: () => dialogoImportar(m, formato, recargar),
  };
  bind(el, accion);
  await mostrar(tab);
}

function pedirTexto(tit, etiqueta, boton, fn, ayuda = '') {
  const md = modal({
    titulo: tit, cuerpo: html`${ayuda ? html`<p>${ayuda}</p>` : ''}<div class="campo"><label for="pt">${etiqueta}</label><textarea id="pt" rows="3" maxlength="1500"></textarea></div>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="pt-ok">${boton}</button>`,
  });
  md.el.querySelector('#pt-ok').addEventListener('click', async (ev) => {
    limpiarErrores(md.cuerpo);
    const t = md.el.querySelector('#pt').value.trim();
    if (!t) return mostrarErrores(md.cuerpo, aviso('Escribe el texto solicitado.'));
    await enviando(ev.target, async () => { try { await fn(t); md.cerrar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}

const COLUMNAS_IMPORTACION = {
  area: 'actividad, tarea y peligro (obligatorias), y opcionalmente puesto, maquinas, riesgo, consecuencia, expuestos, probabilidad, severidad, eliminacion, sustitucion, ingenieria, administrativo, epp, probabilidad residual, severidad residual, accion de mejora, justificacion',
  indices: 'actividad y peligro (obligatorias), y opcionalmente proceso, puesto, riesgo, consecuencia, expuestos, índices a, b, c, d, severidad, eliminacion, sustitucion, ingenieria, administrativo, epp, índices residuales, justificacion',
};
function dialogoImportar(m, formato, recargar) {
  const md = modal({
    titulo: 'Importar filas desde Excel o CSV',
    cuerpo: html`<p>Sube una hoja con las columnas: ${COLUMNAS_IMPORTACION[formato]}.</p>
      <p><a href="/api/matrices/plantilla-importacion.xlsx?metodologia_id=${m.metodologia_id}">Descargar la plantilla de este formato</a></p>
      <div class="campo"><label for="im-f">Archivo (.xlsx o .csv, máx. 5 MB)</label><input id="im-f" type="file" accept=".xlsx,.csv"></div>
      <div id="im-res"></div>`,
    pie: html`<button class="btn" data-cerrar>Cerrar</button><button class="btn primario" id="im-ok">Importar</button>`,
    alCerrar: () => recargar(),
  });
  md.el.querySelector('#im-ok').addEventListener('click', async (ev) => {
    const file = md.el.querySelector('#im-f').files[0];
    if (!file) return mostrarErrores(md.cuerpo, aviso('Elige un archivo.'));
    limpiarErrores(md.cuerpo);
    const fd = new FormData(); fd.append('archivo', file);
    await enviando(ev.target, async () => {
      try {
        const r = await api('POST', `/matrices/${m.id}/importar`, fd);
        pintar(md.el.querySelector('#im-res'), html`<div class="alerta-caja ok"><b>${r.importadas}</b> fila(s) importadas. Quedan marcadas «por revisar».</div>
          ${r.errores.length ? html`<div class="alerta-caja peligro"><b>${r.errores.length} fila(s) con errores (no se importaron):</b><ul>${r.errores.slice(0, 30).map((x) => html`<li>Fila ${x.fila}: ${x.error}</li>`)}</ul></div>` : ''}`);
      } catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
