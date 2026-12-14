// Editor de una fila IPERC como asistente de 4 pasos:
//   1 Tarea · 2 Peligro y riesgo · 3 Evaluación inicial · 4 Controles y riesgo residual.
// Según el formato de la matriz, el paso 1 pide: por área, «Actividad» (agrupa tareas), «Tarea», «Puesto de trabajo» y «Máquinas / equipos»; por índices, «Tarea», «Proceso» y «Puesto».
import { state, post, put, html, pintar, raw, evaluar, catalogo, usuariosOpc, opciones, modal, mostrarErrores, limpiarErrores, enviando, toast, aviso, estadoEval, evaluador, clickEvaluador, resumenEval, chipNivel, detalleEval, formatoDe, etiquetasDe, ico } from '../core.js';

const norm = (s) => String(s || '').trim().toLowerCase();

const LEYES = ['Ley N.º 29783 – Ley de Seguridad y Salud en el Trabajo', 'D.S. N.º 005-2012-TR – Reglamento de la Ley 29783'];
const PREGUNTA_CTRL = {
  eliminacion: ['¿Se puede eliminar el peligro?', 'Ej.: inspeccionar desde fuera en lugar de entrar; dejar de hacer la tarea.'],
  sustitucion: ['¿Se puede cambiar por algo menos peligroso?', 'Ej.: otro producto, otra herramienta o un proceso automático.'],
  ingenieria: ['¿Se puede aislar a las personas del peligro?', 'Ej.: guardas, barandas, ventilación, protecciones eléctricas.'],
  administrativo: ['¿Qué procedimientos, señales o capacitación hacen falta?', 'Ej.: procedimiento de trabajo seguro, permisos, pausas, inspecciones.'],
  epp: ['Último recurso: ¿qué equipo de protección personal se usará?', 'Ej.: guantes, lentes, casco, respirador. Protege a la persona, pero no quita el peligro.'],
};
// Textos de la leyenda de jerarquía del formato por área
const ETIQUETA_UNAJ = { ingenieria: 'Controles de ingeniería', administrativo: 'Señalización, alertas y/o control administrativo', epp: 'EPP adecuado' };
const PASOS_BASE = [['Tarea', '¿Qué se hace?'], ['Peligro', '¿Qué puede pasar?'], ['Evaluación', '¿Qué tan grave es?'], ['Controles', '¿Qué haremos?']];

export async function editarLinea({ matriz, config, jerarquia, linea, procesos, alGuardar }) {
  const l = linea ? { ...linea } : { rutinaria: true, tipos_dano: [], controles: [] };
  const cfg = config;
  const suma = cfg.tipo === 'suma';
  const formato = formatoDe(cfg);
  const nombreS = etiquetasDe(cfg).severidad.toLowerCase();
  const PASOS = PASOS_BASE;
  const nombreTarea = suma ? 'tarea o actividad' : 'tarea';
  const est = { ini: estadoEval(cfg, l.prob_codigo, l.sev_codigo, l.indices), res: estadoEval(cfg, l.prob_res_codigo, l.sev_res_codigo, l.indices_res) };
  let controles = (l.controles || []).map((c) => ({ ...c }));
  let paso = 0;
  let maxPaso = linea ? PASOS.length - 1 : 0; // al editar una fila existente se puede saltar entre pasos
  const categorias = catalogo('categoria_peligro');
  const peligros = catalogo('peligro');
  const consecuencias = catalogo('consecuencia');
  const danos = catalogo('tipo_dano');
  const formas = catalogo('forma_accidente');
  const actividades = procesos.flatMap((p) => p.actividades.map((a) => ({ ...a, proceso: p.nombre })));
  const usuarios = usuariosOpc();
  const catDe = (pid) => peligros.find((p) => String(p.id) === String(pid))?.parent_id ?? '';
  const catSel = l.categoria_id ?? catDe(l.peligro_id) ?? '';

  const cuerpo = html`<ol class="pasos" id="l-pasos">${PASOS.map(([corto, largo], i) => html`<li><button type="button" data-paso="${i}"><span class="num">${i + 1}</span><span class="txt">${corto}</span></button></li>`)}</ol>
  <form id="f-linea" novalidate autocomplete="off">
    ${l.copiada ? html`<div class="alerta-caja">Esta fila fue copiada o importada. Revísala y, al guardar, quedará marcada como revisada.</div>` : ''}

    <section data-paso-panel="0">
      <h3 class="paso-titulo">${PASOS[0][1]}</h3><p class="paso-sub">Describe la tarea tal como se hace en el trabajo diario.</p>
      <div class="campos">
        ${formato === 'area' ? html`<div class="campo"><label for="l-proc">Actividad</label><input id="l-proc" name="proceso_texto" list="dl-proc" maxlength="200" value="${l.proceso_texto ?? ''}" placeholder="Ej.: Gestión administrativa">
          <datalist id="dl-proc">${procesos.map((p) => html`<option value="${p.nombre}"></option>`)}</datalist><div class="ayuda">Agrupa varias tareas (columna «Actividad» de la matriz).</div></div>` : ''}
        <div class="campo"><label for="l-act">${suma ? 'Tarea o actividad *' : 'Tarea *'}</label><input id="l-act" name="actividad_texto" list="dl-act" maxlength="300" value="${l.actividad_texto ?? ''}" required placeholder="Ej.: Preparar solución de cloro">
          <datalist id="dl-act">${actividades.map((a) => html`<option value="${a.nombre}">${a.proceso}</option>`)}</datalist><div class="ayuda">Elige una de las registradas para el área o escribe una nueva.</div></div>
        ${formato === 'area' ? html`<div class="campo"><label for="l-maq">Máquinas / equipos</label><input id="l-maq" name="maquinas_equipos" maxlength="300" value="${l.maquinas_equipos ?? ''}" placeholder="Ej.: Bomba de alta presión" ><div class="ayuda">Si no aplica, déjalo vacío: saldrá «No aplica».</div></div>` : ''}
        ${suma ? html`<div class="campo"><label for="l-proc">Proceso</label><input id="l-proc" name="proceso_texto" list="dl-proc" maxlength="200" value="${l.proceso_texto ?? ''}" placeholder="Ej.: Tratamiento químico">
          <datalist id="dl-proc">${procesos.map((p) => html`<option value="${p.nombre}"></option>`)}</datalist></div>` : ''}
        ${html`<div class="campo"><label for="l-pue">Puesto de trabajo</label><input id="l-pue" name="puesto_texto" maxlength="200" value="${l.puesto_texto ?? matriz.puesto_trabajo ?? ''}" placeholder="Ej.: Operador de planta"><div class="ayuda">Quién realiza la tarea.</div></div>`}
      </div>
      <div class="campo"><label>¿Con qué frecuencia se hace?</label><div class="pildoras"><label><input type="radio" name="rutinaria" value="1" ${l.rutinaria !== false ? raw('checked') : raw('')}><span>Rutinaria (se repite)</span></label><label><input type="radio" name="rutinaria" value="0" ${l.rutinaria === false ? raw('checked') : raw('')}><span>No rutinaria (ocasional)</span></label></div></div>
    </section>

    <section data-paso-panel="1" hidden>
      <h3 class="paso-titulo">${PASOS[1][1]}</h3><p class="paso-sub">Identifica el peligro de la tarea, el riesgo que genera y su consecuencia.</p>
      <div class="campo"><label>Tipo de peligro</label><div class="pildoras" id="l-tipos">${categorias.map((c) => html`<label><input type="radio" name="categoria_id" value="${c.id}" ${String(c.id) === String(catSel) ? raw('checked') : raw('')}><span>${c.nombre}</span></label>`)}</div>
        <div class="ayuda">Elegir el tipo filtra la lista de peligros de abajo.</div></div>
      <div class="campo"><label for="l-pel">Peligro *</label><input id="l-pel" name="peligro_texto" list="dl-pel" maxlength="400" value="${l.peligro_texto ?? ''}" required placeholder="Ej.: Contacto con cloro y reactivos químicos"><datalist id="dl-pel"></datalist>
        <div class="ayuda">La fuente que puede causar daño. Elige de la lista o escribe uno nuevo.</div></div>
      <div class="campo" id="w-prop" hidden><label class="checks"><input type="checkbox" name="proponer_peligro"> Proponer este peligro nuevo para el catálogo</label></div>
      <div class="campos">
        <div class="campo"><label for="l-rie">Riesgo</label><input id="l-rie" name="riesgo" maxlength="400" value="${l.riesgo ?? ''}" placeholder="Ej.: Inhalación y contacto con la piel"><div class="ayuda">Lo que podría ocurrir.</div></div>
        <div class="campo"><label for="l-con">Efecto o consecuencia</label><input id="l-con" name="consecuencia" list="dl-con" maxlength="400" value="${l.consecuencia ?? ''}" placeholder="Ej.: Intoxicación"><datalist id="dl-con">${consecuencias.map((c) => html`<option value="${c.nombre}"></option>`)}</datalist><div class="ayuda">El daño a la persona si ocurre.</div></div>
      </div>
      <div class="campo"><label for="l-leg">Requisito legal</label><input id="l-leg" name="requisito_legal" list="dl-leg" maxlength="500" value="${l.requisito_legal ?? ''}" placeholder="Ej.: Ley N.º 29783"><datalist id="dl-leg">${LEYES.map((x) => html`<option value="${x}"></option>`)}</datalist><div class="ayuda">Norma que obliga a controlar este peligro (opcional).</div></div>
      <details class="mas"><summary>Más detalles (opcional)</summary>
        <div class="campos">
          <div class="campo"><label for="l-for">Forma de accidente</label><select id="l-for" name="forma_accidente_id">${opciones(formas.map((c) => [c.id, c.nombre]), l.forma_accidente_id, 'No aplica')}</select></div>
          <div class="campo"><label for="l-exp">Personas expuestas</label><input id="l-exp" name="expuestos" type="number" min="0" max="100000" value="${l.expuestos ?? ''}"><div class="ayuda">Número aproximado.</div></div>
        </div>
        ${danos.length ? html`<div class="campo"><label>Qué puede resultar dañado</label><div class="checks">${danos.map((d) => html`<label><input type="checkbox" name="tipos_dano" value="${d.nombre}" ${(l.tipos_dano || []).includes(d.nombre) ? raw('checked') : raw('')}> ${d.nombre}</label>`)}</div></div>` : ''}
      </details>
    </section>

    <section data-paso-panel="2" hidden>
      <h3 class="paso-titulo">${PASOS[2][1]}</h3><p class="paso-sub">${suma ? 'Responde las 5 preguntas pensando en cómo se trabaja hoy. El nivel se calcula solo.' : `Toca la celda que corresponda: la columna es la probabilidad y la fila es la ${nombreS}.`}</p>
      <div class="campo"><label for="l-ce">Medidas que ya existen hoy</label><textarea id="l-ce" name="controles_existentes" rows="2" maxlength="1500" placeholder="Ej.: Hojas de seguridad en el área; inspección semanal">${l.controles_existentes ?? ''}</textarea><div class="ayuda">Considera estas medidas al responder. Si no hay ninguna, déjalo vacío.</div></div>
      <div id="r-ini" class="res-fijo" aria-live="polite"></div><div id="ev-ini"></div>
    </section>

    <section data-paso-panel="3" hidden>
      <h3 class="paso-titulo">${PASOS[3][1]}</h3><p class="paso-sub">Propón medidas para bajar el riesgo. Empieza por las primeras: son las más efectivas.</p>
      <div class="resumen-fila" id="resumen"></div>
      <div id="lista-ctrl"></div>
      <div id="alertas" aria-live="polite" style="margin:10px 0"></div>
      <h3>Riesgo que queda después de los controles</h3>
      <p class="chico suave">Evalúa cómo quedaría el riesgo con las medidas propuestas. Es opcional, pero ayuda a comprobar que los controles sirven.</p>
      <div id="r-res" class="res-fijo" aria-live="polite"></div><div id="ev-res" class="compacto"></div>
      <div class="fila" style="margin-top:6px"><button type="button" class="btn chico fantasma" id="b-quitar-res" hidden>Quitar evaluación residual</button></div>
      ${formato !== 'area' ? '' : html`<div class="campo" style="margin-top:12px"><label for="l-mej">Acción de mejora</label><textarea id="l-mej" name="accion_mejora" rows="2" maxlength="1000" placeholder="Ej.: Capacitación anual en prevención de caídas (opcional)">${l.accion_mejora ?? ''}</textarea><div class="ayuda">Columna «Acción de mejora» de la matriz: algo adicional a los controles de arriba.</div></div>`}
      <div class="campos" style="margin-top:12px">
        <div class="campo"><label for="l-jus">Justificación</label><textarea id="l-jus" name="justificacion" rows="2" maxlength="1500" placeholder="Obligatoria si el riesgo alto solo se controla con medidas administrativas o EPP, o si el residual es mayor al inicial">${l.justificacion ?? ''}</textarea></div>
        <div class="campo"><label for="l-resp">Responsable de implementar</label><select id="l-resp" name="responsable_id">${opciones(usuarios, l.responsable_id, 'Jefe del área (por defecto)')}</select></div>
        <div class="campo"><label for="l-plz">Plazo</label><input id="l-plz" name="plazo" type="date" value="${l.plazo ?? ''}"></div>
      </div>
    </section>
  </form>`;

  const m = modal({
    titulo: linea ? 'Editar fila del IPERC' : 'Nueva fila del IPERC', ancho: true, cuerpo,
    pie: html`<span class="mini" style="margin-right:auto">* Obligatorio</span><button class="btn" data-cerrar>Cancelar</button><button class="btn" id="l-atras" type="button">Atrás</button><button class="btn primario" id="l-sig" type="button">Siguiente</button><button class="btn primario" id="l-ok" type="button">Guardar fila</button>`,
  });
  const f = m.el.querySelector('#f-linea');
  const v = (n) => f.elements[n].value.trim();

  // --- Navegación entre pasos ---
  function validarPaso(i) {
    if (i === 0 && !v('actividad_texto')) return `Indica la ${nombreTarea}.`;
    if (i === 1 && !v('peligro_texto')) return 'Indica el peligro.';
    if (i === 2 && !evaluar(cfg, est.ini.p, est.ini.s)) return suma ? 'Responde todas las preguntas de la evaluación (A, B, C, D y severidad).' : `Elige la probabilidad y la ${nombreS} del riesgo inicial en la cuadrícula.`;
    return null;
  }
  function irPaso(i) {
    limpiarErrores(m.cuerpo);
    paso = i;
    f.querySelectorAll('[data-paso-panel]').forEach((s) => { s.hidden = Number(s.dataset.pasoPanel) !== i; });
    m.el.querySelectorAll('#l-pasos button').forEach((b) => {
      const n = Number(b.dataset.paso);
      if (n === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('hecho', n < i || (n <= maxPaso && n !== i && !validarPaso(n)));
    });
    m.el.querySelector('#l-atras').hidden = i === 0;
    m.el.querySelector('#l-sig').hidden = i === PASOS.length - 1;
    m.el.querySelector('#l-ok').hidden = !(linea || i === PASOS.length - 1);
    if (i === 3) pintarResumen();
    m.cuerpo.scrollTop = 0;
  }
  m.el.querySelector('#l-sig').addEventListener('click', () => {
    const e = validarPaso(paso);
    if (e) return mostrarErrores(m.cuerpo, aviso(e));
    maxPaso = Math.max(maxPaso, paso + 1); irPaso(paso + 1);
  });
  m.el.querySelector('#l-atras').addEventListener('click', () => irPaso(paso - 1));
  m.el.querySelector('#l-pasos').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-paso]'); if (!b) return;
    const n = Number(b.dataset.paso);
    if (n > paso) { for (let k = paso; k < n; k++) { const e = validarPaso(k); if (e) return mostrarErrores(m.cuerpo, aviso(e)); } maxPaso = Math.max(maxPaso, n); }
    irPaso(n);
  });

  // --- Peligros según tipo ---
  const dl = f.querySelector('#dl-pel');
  const catActual = () => f.querySelector('[name=categoria_id]:checked')?.value || '';
  function listaPeligros() {
    const cat = catActual();
    pintar(dl, peligros.filter((p) => !cat || String(p.parent_id) === String(cat)).map((p) => html`<option value="${p.nombre}"></option>`));
  }
  function chequearPropuesta() {
    const t = norm(v('peligro_texto'));
    const existe = peligros.some((p) => norm(p.nombre) === t);
    f.querySelector('#w-prop').hidden = !t || existe || !catActual() || !(state.boot.user.roles.includes('responsable_sst') || state.boot.user.roles.includes('jefe_area'));
  }
  f.querySelector('#l-tipos').addEventListener('change', () => { listaPeligros(); chequearPropuesta(); });
  f.peligro_texto.addEventListener('input', () => {
    const p = peligros.find((x) => norm(x.nombre) === norm(f.peligro_texto.value));
    if (p?.parent_id && !catActual()) { const r = f.querySelector(`[name=categoria_id][value="${p.parent_id}"]`); if (r) { r.checked = true; listaPeligros(); } }
    chequearPropuesta();
  });
  listaPeligros(); chequearPropuesta();
  // Al elegir una actividad registrada se completa el proceso y la frecuencia
  f.actividad_texto.addEventListener('change', () => {
    const a = actividades.find((x) => norm(x.nombre) === norm(f.actividad_texto.value));
    if (a) { if (!f.proceso_texto.value) f.proceso_texto.value = a.proceso; f.querySelector(`[name=rutinaria][value="${a.rutinaria ? 1 : 0}"]`).checked = true; }
  });

  // --- Evaluaciones ---
  function pintarEval(tipo) {
    pintar(f.querySelector(`#ev-${tipo}`), evaluador(cfg, est[tipo], tipo));
    pintar(f.querySelector(`#r-${tipo}`), resumenEval(cfg, est[tipo], tipo === 'ini' ? 'Aún no completas la evaluación.' : ''));
    if (tipo === 'res') f.querySelector('#b-quitar-res').hidden = !(est.res.p || est.res.s || Object.keys(est.res.ind || {}).length);
    revisar();
  }
  f.addEventListener('click', (ev) => {
    for (const tipo of ['ini', 'res']) if (clickEvaluador(ev, cfg, est[tipo], tipo)) { pintarEval(tipo); if (tipo === 'ini') pintarResumen(); return; }
  });
  f.querySelector('#b-quitar-res').addEventListener('click', () => { est.res = estadoEval(cfg, null, null, null); pintarEval('res'); });

  function pintarResumen() {
    const r = evaluar(cfg, est.ini.p, est.ini.s);
    pintar(f.querySelector('#resumen'), html`<b>${v('actividad_texto') || 'Sin tarea'}</b> · ${v('peligro_texto') || 'Sin peligro'} ${r ? html` · Riesgo inicial: ${chipNivel(cfg, r.nivel_clave, r.numero)}` : ''}`);
  }

  // --- Controles guiados por la jerarquía ---
  function pintarControles() {
    pintar(f.querySelector('#lista-ctrl'), html`${jerarquia.map((j) => {
      const [preg, ej] = PREGUNTA_CTRL[j.clave] || [j.etiqueta, ''];
      const etiq = formato === 'area' ? (ETIQUETA_UNAJ[j.clave] || j.etiqueta) : j.etiqueta;
      const filas = controles.map((c, i) => ({ c, i })).filter((x) => x.c.jerarquia === j.clave);
      return html`<div class="nivel-ctrl"><div class="fila entre"><h4>${j.nivel}. ${etiq}: ${preg}</h4><button type="button" class="btn chico" data-add="${j.clave}">+ Agregar</button></div><p class="ayuda">${ej}</p>
        ${filas.map(({ c, i }) => html`<div class="fila" style="align-items:flex-start;margin-bottom:6px" data-i="${i}">
          <input aria-label="Descripción del control (${j.etiqueta})" data-k="descripcion" style="flex:1;min-width:200px" maxlength="600" value="${c.descripcion ?? ''}" placeholder="Describe el control">
          <label class="checks" style="white-space:nowrap"><input type="checkbox" data-k="existente" ${c.existente ? raw('checked') : raw('')}> Ya implementado</label>
          <button type="button" class="btn chico fantasma" data-del="${i}" aria-label="Quitar control">${ico('cerrar')}</button></div>`)}</div>`;
    })}`);
    revisar();
  }
  const lc = f.querySelector('#lista-ctrl');
  lc.addEventListener('click', (e) => {
    const a = e.target.closest('[data-add]');
    if (a) {
      controles.push({ jerarquia: a.dataset.add, descripcion: '', existente: false }); pintarControles();
      const bloque = [...lc.querySelectorAll('.nivel-ctrl')].find((n) => n.querySelector(`[data-add="${a.dataset.add}"]`));
      bloque?.querySelectorAll('input[data-k=descripcion]')[bloque.querySelectorAll('input[data-k=descripcion]').length - 1]?.focus();
      return;
    }
    const d = e.target.closest('[data-del]'); if (d) { controles.splice(Number(d.dataset.del), 1); pintarControles(); }
  });
  const actualizarControl = (e) => { const fila = e.target.closest('[data-i]'); if (!fila) return; const c = controles[fila.dataset.i]; const k = e.target.dataset.k; c[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; revisar(); };
  lc.addEventListener('input', actualizarControl); lc.addEventListener('change', actualizarControl);

  // --- Alertas en vivo (mismas reglas que el servidor) ---
  function revisar() {
    const ini = evaluar(cfg, est.ini.p, est.ini.s); const res = evaluar(cfg, est.res.p, est.res.s);
    const msgs = [];
    const just = (f.justificacion?.value || '').trim().length >= 5;
    const prop = controles.filter((c) => !c.existente && c.descripcion.trim());
    if (ini?.exige_control) {
      const nv = ini.nivel_etiqueta.toLowerCase();
      if (!prop.length) msgs.push(['aviso', `Riesgo ${nv}: propón al menos un control.`]);
      else if (!prop.some((c) => jerarquia.find((j) => j.clave === c.jerarquia)?.efectivo)) msgs.push([just ? 'info' : 'aviso', `Riesgo ${nv} controlado solo con medidas administrativas o EPP. Revisa si es posible eliminar, sustituir o aislar el peligro.${just ? '' : ' Escribe la justificación.'}`]);
    }
    if (ini && res && res.score > ini.score) msgs.push([just ? 'info' : 'peligro', 'El riesgo residual es mayor que el inicial: ' + (just ? 'justificado.' : 'escribe una justificación o corrige la evaluación.')]);
    if (res && controles.filter((c) => !c.existente).length === 0 && res.score < (ini?.score ?? 0)) msgs.push(['info', 'Bajaste el riesgo residual sin proponer controles: describe qué lo justifica.']);
    const a = f.querySelector('#alertas'); if (a) pintar(a, msgs.map(([t, x]) => html`<div class="alerta-caja ${t === 'aviso' ? '' : t}">${x}</div>`));
  }
  f.justificacion.addEventListener('input', revisar);

  pintarEval('ini'); pintarEval('res'); pintarControles();
  irPaso(0);

  // --- Guardar ---
  const resCompleta = () => !!evaluar(cfg, est.res.p, est.res.s);
  const resIniciada = () => !!(est.res.p || est.res.s || Object.keys(est.res.ind || {}).length);
  m.el.querySelector('#l-ok').addEventListener('click', async (ev) => {
    limpiarErrores(m.cuerpo);
    for (const k of [0, 1, 2]) { const e = validarPaso(k); if (e) { irPaso(k); return mostrarErrores(m.cuerpo, aviso(e)); } }
    if (resIniciada() && !resCompleta()) { irPaso(3); return mostrarErrores(m.cuerpo, aviso(suma ? 'Completa todas las respuestas del riesgo residual o quítalo.' : `Completa probabilidad y ${nombreS} del riesgo residual o quítalo.`)); }
    if (controles.some((c) => !c.descripcion.trim())) { irPaso(3); return mostrarErrores(m.cuerpo, aviso('Hay controles sin descripción. Complétalos o quítalos.')); }
    const peligroCat = peligros.find((p) => norm(p.nombre) === norm(v('peligro_texto')));
    const consec = consecuencias.find((c) => norm(c.nombre) === norm(v('consecuencia')));
    const body = {
      actividad_texto: v('actividad_texto'), proceso_texto: v('proceso_texto') || null, puesto_texto: v('puesto_texto') || null, ...(formato === 'area' ? { maquinas_equipos: v('maquinas_equipos') || null } : {}), rutinaria: f.querySelector('[name=rutinaria]:checked').value === '1',
      categoria_id: catActual() || null, peligro_id: peligroCat?.id ?? null, peligro_texto: v('peligro_texto'),
      riesgo: v('riesgo') || null, consecuencia_id: consec?.id ?? null, consecuencia: v('consecuencia') || null, requisito_legal: v('requisito_legal') || null,
      tipos_dano: [...f.querySelectorAll('[name=tipos_dano]:checked')].map((x) => x.value),
      forma_accidente_id: f.forma_accidente_id.value || null, expuestos: f.expuestos.value === '' ? null : Number(f.expuestos.value),
      controles_existentes: v('controles_existentes') || null, ...(formato === 'area' ? { accion_mejora: v('accion_mejora') || null } : {}),
      justificacion: v('justificacion') || null, responsable_id: f.responsable_id.value || null, plazo: f.plazo.value || null,
      controles: controles.map((c) => ({ id: c.id ?? null, jerarquia: c.jerarquia, descripcion: c.descripcion.trim(), existente: !!c.existente })),
    };
    if (suma) Object.assign(body, { indices: est.ini.ind, sev_codigo: est.ini.s, indices_res: resCompleta() ? est.res.ind : null, sev_res_codigo: resCompleta() ? est.res.s : null });
    else Object.assign(body, { prob_codigo: est.ini.p, sev_codigo: est.ini.s, prob_res_codigo: est.res.p, sev_res_codigo: est.res.s });
    await enviando(ev.target, async () => {
      try {
        if (linea) await put(`/matrices/${matriz.id}/lineas/${linea.id}`, body); else await post(`/matrices/${matriz.id}/lineas`, body);
        if (f.proponer_peligro?.checked && !f.querySelector('#w-prop').hidden) {
          try { await post('/catalogos', { tipo: 'peligro', nombre: body.peligro_texto, parent_id: body.categoria_id }); toast('Peligro propuesto para el catálogo'); } catch { /* la fila ya se guardó */ }
        }
        m.cerrar(); toast('Fila guardada', 'ok'); alGuardar();
      } catch (e) { mostrarErrores(m.cuerpo, e); }
    });
  });
}
