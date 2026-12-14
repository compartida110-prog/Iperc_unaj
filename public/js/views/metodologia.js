import { state, get, post, put, html, pintar, raw, rol, titulo, bind, modal, datosForm, mostrarErrores, enviando, toast, falla, evaluar, gridRiesgo, chipNivel, confirmar, textoSobre, aviso } from '../core.js';

export async function render({ el, recargar }) {
  titulo('Metodología de riesgo');
  const lista = await get('/metodologias');
  const resp = rol('responsable_sst');
  pintar(el, html`<div class="fila entre"><h1>Metodología de evaluación de riesgos</h1>${resp ? html`<button class="btn primario" data-act="nueva">+ Nueva metodología</button>` : ''}</div>
    <p class="suave">Define cómo se evalúa el riesgo: escalas de probabilidad y severidad, niveles, colores y umbrales. Las matrices nuevas usan la metodología <b>activa</b>. Las matrices aprobadas conservan una copia congelada de la que usaron.</p>
    ${lista.map((m) => html`<div class="tarjeta"><div class="fila entre"><div><h2 style="margin:0">${m.nombre} ${m.activa ? html`<span class="chip ok">Activa</span>` : ''}</h2><div class="mini">${{ matriz: 'Matriz de celdas (probabilidad × severidad)', producto: 'Producto R = P × S con umbrales', suma: 'Suma de índices × severidad' }[m.tipo]} · usada en ${m.matrices} matriz(ces)</div></div>
      <div class="fila">${resp ? html`<button class="btn" data-act="editar" data-id="${m.id}">Editar</button>${m.activa ? '' : html`<button class="btn ok" data-act="activar" data-id="${m.id}">Activar</button>`}` : ''}</div></div>
      <div class="fila" style="align-items:flex-start;gap:24px;margin-top:10px"><div class="tabla-wrap" style="padding:6px">${gridRiesgo(m.config, { leer: true, prefijo: `m${m.id}` })}</div>
        <div class="chico"><b>Niveles</b><ul style="margin:4px 0">${m.config.niveles.slice().sort((a, b) => b.orden - a.orden).map((n) => html`<li>${chipNivel(m.config, n.clave)} ${n.exige_control ? '· exige control propuesto' : ''}${m.config.tipo !== 'matriz' ? ` · desde R ≥ ${n.min}` : ''}${n.significativo === true ? ' · riesgo significativo' : ''}</li>`)}</ul></div></div></div>`)}`);
  const por = (id) => lista.find((m) => String(m.id) === String(id));
  bind(el, {
    nueva: () => {
      const md = modal({ titulo: 'Nueva metodología', cuerpo: html`<form id="f"><div class="campo"><label for="n">Nombre *</label><input id="n" name="nombre" maxlength="120"></div>
        <div class="campo"><label for="b">Partir de</label><select id="b" name="base"><option value="matriz">Matriz 5×5 (celdas)</option><option value="producto">Producto P × S (umbrales)</option></select></div></form>`,
        pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Crear</button>` });
      md.el.querySelector('#ok').addEventListener('click', async (ev) => {
        const d = datosForm(md.el.querySelector('#f')); if (!d.nombre.trim()) return mostrarErrores(md.cuerpo, aviso('Escribe el nombre.'));
        await enviando(ev.target, async () => { try { await post('/metodologias', d); md.cerrar(); toast('Metodología creada', 'ok'); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
      });
    },
    activar: async (b) => { if (await confirmar('La metodología activa se usará en las matrices nuevas. Las ya aprobadas no cambian.', { si: 'Activar' })) { await post(`/metodologias/${b.dataset.id}/activar`); toast('Metodología activada. Actualizando…', 'ok'); setTimeout(() => location.reload(), 500); } },
    editar: (b) => editor(por(b.dataset.id), recargar),
  });
}

function editor(m, recargar) {
  const cfg = JSON.parse(JSON.stringify(m.config));
  const esMatriz = cfg.tipo === 'matriz';
  const esSuma = cfg.tipo === 'suma';
  const md = modal({ titulo: `Editar «${m.nombre}»`, ancho: true, cuerpo: html`<div id="ed"></div>`,
    pie: html`<span class="mini" style="margin-right:auto">Las matrices en borrador o en revisión se recalculan al guardar.</span><button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Guardar cambios</button>` });
  const ed = md.el.querySelector('#ed');
  const pintarEd = () => pintar(ed, html`
    <div class="campo"><label for="nm">Nombre</label><input id="nm" value="${m.nombre}" maxlength="120"></div>
    <h3>Niveles de riesgo</h3>
    <div class="tabla-wrap"><table><thead><tr><th>Clave</th><th>Etiqueta</th><th>Color</th>${esMatriz ? '' : html`<th>Desde (R ≥)</th>`}<th>Exige control</th>${esSuma ? html`<th>Riesgo significativo</th><th>Acción a tomar</th>` : ''}</tr></thead><tbody>
      ${cfg.niveles.map((n, i) => html`<tr><td>${n.clave}</td><td><input data-n="${i}" data-k="etiqueta" value="${n.etiqueta}" maxlength="30" aria-label="Etiqueta de ${n.clave}"></td><td><input type="color" data-n="${i}" data-k="color" value="${n.color}" aria-label="Color de ${n.clave}"></td>
        ${esMatriz ? '' : html`<td><input type="number" data-n="${i}" data-k="min" value="${n.min}" min="1" max="100" style="width:80px" aria-label="Umbral de ${n.clave}"></td>`}
        <td><input type="checkbox" data-n="${i}" data-k="exige_control" ${n.exige_control ? raw('checked') : raw('')} aria-label="Exige control ${n.clave}"></td>
        ${esSuma ? html`<td><input type="checkbox" data-n="${i}" data-k="significativo" ${n.significativo ? raw('checked') : raw('')} aria-label="Riesgo significativo ${n.clave}"></td><td><input data-n="${i}" data-k="accion" value="${n.accion ?? ''}" maxlength="300" style="min-width:260px" aria-label="Acción de ${n.clave}"></td>` : ''}</tr>`)}</tbody></table></div>
    ${esSuma ? html`<h3>Índices de probabilidad (se suman)</h3><p class="chico suave">La probabilidad es la suma de los índices. Aquí se edita el texto de cada pregunta y de cada opción; los valores 1–3 son fijos.</p>
      ${cfg.factores.map((f, fi) => html`<div class="tarjeta" style="margin-bottom:8px"><div class="fila" style="gap:8px"><b style="width:24px">${f.clave}</b><input data-f="${fi}" data-k="etiqueta" value="${f.etiqueta}" maxlength="60" style="max-width:240px" aria-label="Nombre del índice ${f.clave}"><input data-f="${fi}" data-k="pregunta" value="${f.pregunta}" maxlength="200" style="flex:1;min-width:220px" aria-label="Pregunta del índice ${f.clave}"></div>
        ${f.opciones.map((o, oi) => html`<div class="fila" style="margin:4px 0 0 32px"><b style="width:20px">${o.valor}</b><input data-f="${fi}" data-o="${oi}" data-k="etiqueta" value="${o.etiqueta}" maxlength="80" style="flex:1" aria-label="Opción ${o.valor} del índice ${f.clave}"></div>`)}</div>`)}
      <h3>Severidad</h3>${cfg.severidad.map((p, i) => html`<div class="fila" style="margin-bottom:4px"><b style="width:24px">${p.codigo}</b><input data-e="severidad" data-n="${i}" data-k="etiqueta" value="${p.etiqueta}" style="flex:1" maxlength="60" aria-label="Severidad ${p.codigo}"><input data-e="severidad" data-n="${i}" data-k="ejemplo" value="${p.ejemplo ?? ''}" style="flex:2" maxlength="120" placeholder="Ejemplo de daño" aria-label="Ejemplo severidad ${p.codigo}"></div>`)}` : ''}
    ${esSuma ? '' : html`<div class="rejilla dos" style="margin-top:12px"><div><h3>Probabilidad</h3>${cfg.probabilidad.map((p, i) => html`<div class="fila" style="margin-bottom:4px"><b style="width:24px">${p.codigo}</b><input data-e="probabilidad" data-n="${i}" data-k="etiqueta" value="${p.etiqueta}" style="flex:1" maxlength="60" aria-label="Probabilidad ${p.codigo}"></div>`)}</div>
      <div><h3>Severidad</h3>${cfg.severidad.map((p, i) => html`<div class="fila" style="margin-bottom:4px"><b style="width:24px">${p.codigo}</b><input data-e="severidad" data-n="${i}" data-k="etiqueta" value="${p.etiqueta}" style="flex:1" maxlength="60" aria-label="Severidad ${p.codigo}"></div>`)}</div></div>`}
    ${esMatriz ? html`<h3>Nivel de cada celda</h3><p class="chico suave">Toca una celda para cambiar su nivel (cicla entre ${cfg.niveles.map((n) => n.etiqueta).join(' → ')}). El número es el orden de prioridad (1 = más urgente).</p>
      <div class="tabla-wrap" style="padding:6px;display:inline-block">${gridRiesgo(cfg, { prefijo: 'ed' })}</div>` : html`<p class="chico suave">${esSuma ? 'En esta metodología el riesgo es (A+B+C+D) × IS y el nivel se determina por los umbrales de arriba.' : 'En esta metodología el riesgo es R = valor de probabilidad × valor de severidad y el nivel se determina por los umbrales de arriba.'}</p>`}`);
  pintarEd();
  ed.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.dataset.f !== undefined) { const f = cfg.factores[t.dataset.f]; const o = t.dataset.o !== undefined ? f.opciones[t.dataset.o] : f; o[t.dataset.k] = t.value; return; }
    if (t.dataset.n === undefined) return;
    const lista = t.dataset.e ? cfg[t.dataset.e] : cfg.niveles; const o = lista[t.dataset.n];
    o[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
  });
  ed.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-grid]'); if (!b) return;
    const clave = `${b.dataset.p}${b.dataset.s}`; const celda = cfg.celdas[clave];
    const orden = cfg.niveles.slice().sort((a, c) => c.orden - a.orden).map((n) => n.clave);
    celda.nivel = orden[(orden.indexOf(celda.nivel) + 1) % orden.length];
    pintarEd();
  });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    await enviando(ev.target, async () => {
      try { const r = await put(`/metodologias/${m.id}`, { nombre: md.el.querySelector('#nm').value, config: cfg }); md.cerrar(); toast(`Metodología guardada. ${r.lineas_recalculadas} fila(s) recalculadas. Actualizando…`, 'ok'); setTimeout(() => location.reload(), 700); }
      catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
