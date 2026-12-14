import { state, get, html, pintar, qs, rol, cfgActiva, chipNivel, fFecha, titulo, raw, opciones, textoSobre } from '../core.js';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
let graficos = [];

// Guía de inicio por rol: pasos concretos que se pueden hacer con los documentos y solicitudes de ejemplo.
const GUIAS = [
  ['responsable_sst', 'Tu flujo como Responsable de SST', [
    ['#/matrices?estado=en_revision', 'Revisa la matriz que espera tu aprobación', 'Apruébala para que quede vigente o devuélvela con observaciones.'],
    ['#/reportes?estado=nuevo', 'Atiende los reportes nuevos', 'Acepta, descarta o vincula cada reporte a una fila de la matriz.'],
    ['#/acciones?vencidas=1', 'Da seguimiento a la acción vencida', 'Pide el avance al responsable o reprograma el plazo con justificación.'],
  ]],
  ['jefe_area', 'Tu flujo como jefe de área', [
    ['#/matrices', 'Abre el documento de tu área', 'Si está en borrador o devuelto, completa las filas, registra el equipo evaluador y envíalo a revisión.'],
    ['#/acciones', 'Cumple tus acciones asignadas', 'Cada control propuesto genera una acción con responsable y plazo.'],
    ['#/reportes', 'Mira los reportes de tu área', 'Los reportes aceptados pueden convertirse en filas nuevas de la matriz.'],
  ]],
  ['comite', 'Tu flujo en el Comité de SST', [
    ['#/matrices?estado=vigente', 'Consulta la matriz vigente', 'Lee las filas y deja comentarios para el Responsable de SST.'],
    ['#/indicadores', 'Revisa los indicadores', 'Riesgos por nivel, acciones cerradas a tiempo y reportes.'],
  ]],
  ['autoridad', 'Tu vista como autoridad', [
    ['#/', 'Consulta el panel', 'Resumen de matrices, riesgos críticos y acciones vencidas.'],
    ['#/indicadores', 'Revisa los indicadores', 'Solo consulta: no modificas documentos.'],
  ]],
  ['admin', 'Tu flujo como administrador', [
    ['#/admin/usuarios', 'Revisa los usuarios y sus roles', 'Cada rol ve y hace cosas distintas en el sistema.'],
    ['#/metodologia', 'Revisa la metodología activa', 'Las matrices nuevas usan la que esté activa.'],
    ['#/admin/auditoria', 'Consulta la auditoría', 'Cada cambio queda registrado con fecha y persona.'],
  ]],
];
const GUIA_USUARIO = ['Tu flujo como integrante', [
  ['#/reportes/nuevo', 'Reporta un peligro', 'Puedes adjuntar fotos y, si prefieres, enviarlo sin nombre.'],
  ['#/reportes', 'Sigue tus reportes', 'Verás cuándo el Responsable de SST los acepta o los cierra.'],
]];
function guiaDe() {
  const g = GUIAS.find(([r]) => rol(r));
  return g ? [g[1], g[2]] : GUIA_USUARIO;
}
const guiaOculta = () => { try { return localStorage.getItem('iperc_guia') === '1'; } catch { return false; } };

// Comparación «antes y después de los controles»: una tira por evaluación, dividida por nivel de riesgo.
function comparacion(d, cfg) {
  const niveles = [...cfg.niveles].sort((a, b) => b.orden - a.orden);
  const tira = (datos, nombre) => {
    const mapa = Object.fromEntries(datos.map((x) => [x.clave, x.n]));
    const texto = niveles.map((n) => `${mapa[n.clave] || 0} ${n.etiqueta}`).join(', ');
    return html`<span>${nombre}</span><div class="tira" role="img" aria-label="Riesgo ${nombre.toLowerCase()}: ${texto}">${niveles.filter((n) => mapa[n.clave]).map((n) => html`<span style="flex:${mapa[n.clave]} 1 0;background:${n.color};color:${textoSobre(n.color)}" title="${n.etiqueta}: ${mapa[n.clave]}">${mapa[n.clave]}</span>`)}</div>`;
  };
  return html`<div class="tarjeta"><h2>Riesgo antes y después de los controles</h2>
    <p class="suave chico">Filas de las matrices vigentes según su nivel de riesgo.</p>
    <div class="comparacion">${tira(d.riesgos_iniciales, 'Inicial')}${tira(d.riesgos_residuales, 'Residual')}</div>
    <ul class="claves">${niveles.map((n) => html`<li><i style="background:${n.color}"></i>${n.etiqueta}</li>`)}</ul></div>`;
}

export async function render({ el, query }) {
  titulo('Panel');
  graficos.forEach((g) => g.destroy()); graficos = [];
  const cfg = cfgActiva();
  const filtros = { sede_id: query.sede_id || '', area_id: query.area_id || '' };
  const d = await get(`/dashboard${qs(filtros)}`);
  const total = (arr) => arr.reduce((s, x) => s + x.n, 0);
  const sinDatos = !total(d.riesgos_iniciales);
  const areas = state.boot.areas.filter((a) => !filtros.sede_id || String(a.sede_id) === String(filtros.sede_id));
  const mats = d.estados;
  const esUsuario = !rol('responsable_sst', 'jefe_area', 'comite', 'autoridad', 'admin');

  pintar(el, html`
    <div class="fila entre"><h1>Panel de gestión</h1>
      <form class="fila" id="f-filtro">
        <label class="sr" for="fs">Sede</label>
        <select id="fs" name="sede_id" aria-label="Sede">${opciones(state.boot.sedes.map((s) => [s.id, s.nombre]), filtros.sede_id, 'Todas las sedes')}</select>
        <select id="fa" name="area_id" aria-label="Área">${opciones(areas.map((a) => [a.id, a.nombre]), filtros.area_id, 'Todas las áreas')}</select>
      </form></div>
    ${guiaOculta() ? '' : (() => { const [tit, pasos] = guiaDe(); return html`<section class="tarjeta guia" aria-labelledby="guia-t"><div class="fila entre"><h2 id="guia-t">${tit}</h2><button class="btn chico fantasma" id="b-guia" type="button">Ocultar guía</button></div>
      <p class="suave chico" style="margin-top:0">El sistema trae documentos y solicitudes de ejemplo para que recorras el flujo completo.</p>
      <ol class="guia-pasos">${pasos.map(([href, t, d]) => html`<li><a href="${href}"><b>${t}</b><span>${d}</span></a></li>`)}</ol></section>`; })()}
    ${esUsuario ? html`<div class="tarjeta"><h2>¿Viste algo peligroso?</h2><p>Avisa en menos de un minuto. Tu reporte llega al Responsable de SST y al jefe del área.</p>
      <a class="btn primario" href="#/reportes/nuevo">Reportar un peligro o incidente</a></div>` : ''}
    ${d.matrices_requieren_revision.length ? html`<div class="alerta-caja peligro"><b>Matrices que deben revisarse por un incidente grave:</b>
      <ul style="margin:6px 0 0">${d.matrices_requieren_revision.map((m) => html`<li><a href="#/matrices/${m.id}">${m.codigo} v${m.version}</a> · ${m.area_nombre} — ${m.motivo_revision}</li>`)}</ul></div>` : ''}
    <div class="indicadores">
      <a href="#/matrices?estado=vigente"><div class="n">${mats.vigente || 0}</div><div class="t">Matrices vigentes</div></a>
      <a href="#/matrices?estado=en_revision"><div class="n">${(mats.en_revision || 0)}</div><div class="t">En revisión · ${mats.borrador || 0} en borrador</div></a>
      <a href="#/acciones?estado=abiertas"><div class="n">${d.acciones.abiertas}</div><div class="t">Acciones abiertas · ${d.acciones.por_vencer} vencen en 7 días</div></a>
      <a class="${d.acciones.vencidas ? 'alerta' : ''}" href="#/acciones?vencidas=1"><div class="n">${d.acciones.vencidas}</div><div class="t">Acciones vencidas</div></a>
      ${rol('responsable_sst') ? html`<a class="${d.reportes_nuevos ? 'alerta' : ''}" href="#/reportes?estado=nuevo"><div class="n">${d.reportes_nuevos}</div><div class="t">Reportes por revisar</div></a>` : ''}
      <div><div class="n">${d.acciones.a_tiempo_90d === null ? '—' : `${d.acciones.a_tiempo_90d}%`}</div><div class="t">Acciones cerradas a tiempo (90 días)${d.acciones.cerradas_90d ? ` · ${d.acciones.cerradas_90d} cerradas` : ''}</div></div>
    </div>

    ${sinDatos ? html`<div class="tarjeta vacio">Todavía no hay matrices vigentes para mostrar riesgos. Cuando se apruebe la primera, verás aquí el resumen.</div>` : html`
    ${comparacion(d, cfg)}
    <div class="tarjeta"><h2>Riesgos más críticos</h2>
      <div class="tabla-wrap"><table class="apilar"><thead><tr><th>Matriz</th><th>Área</th><th>Actividad</th><th>Peligro</th><th>Nivel</th></tr></thead><tbody>
      ${d.riesgos_top.map((r) => html`<tr><td data-l="Matriz"><a href="#/matrices/${r.matriz_id}">${r.codigo}</a></td><td data-l="Área">${r.area_nombre}</td><td data-l="Actividad">${r.actividad_texto}</td><td data-l="Peligro">${r.peligro_texto}</td><td data-l="Nivel">${chipNivel(cfg, r.nivel_clave, r.nivel_numero)}</td></tr>`)}
      </tbody></table></div></div>`}

    ${d.matrices_por_vencer.length ? html`<div class="tarjeta"><h2>Matrices por vencer (30 días)</h2><ul>${d.matrices_por_vencer.map((m) => html`<li><a href="#/matrices/${m.id}">${m.codigo} v${m.version}</a> · ${m.area_nombre} · vence el <b>${fFecha(m.vigente_hasta)}</b></li>`)}</ul></div>` : ''}

    ${d.por_area.length ? html`<div class="tarjeta"><h2>Resumen por área</h2><div class="tabla-wrap"><table class="apilar"><thead><tr><th>Área</th><th>Sede</th><th class="num">Matrices vigentes</th><th class="num">En proceso</th><th class="num">Riesgos altos</th><th class="num">Acciones vencidas</th></tr></thead><tbody>
      ${d.por_area.map((a) => html`<tr><td data-l="Área"><a href="#/matrices?area_id=${a.id}">${a.nombre}</a></td><td data-l="Sede">${a.sede_nombre}</td><td data-l="Matrices vigentes" class="num">${a.matrices_vigentes}</td><td data-l="En proceso" class="num">${a.matrices_en_proceso}</td><td data-l="Riesgos altos" class="num">${a.riesgos_altos}</td><td data-l="Acciones vencidas" class="num">${a.acciones_vencidas ? html`<b style="color:var(--peligro)">${a.acciones_vencidas}</b>` : 0}</td></tr>`)}
    </tbody></table></div></div>` : ''}

    ${d.reportes_mensuales.length ? html`<div class="tarjeta"><h2>Reportes por mes</h2><div class="alto-grafico"><canvas id="c-rep" role="img" aria-label="Reportes de seguridad por mes y tipo"></canvas></div></div>` : ''}
  `);

  el.querySelector('#b-guia')?.addEventListener('click', () => { try { localStorage.setItem('iperc_guia', '1'); } catch {} el.querySelector('.guia')?.remove(); });
  const f = el.querySelector('#f-filtro');
  f.addEventListener('change', (ev) => {
    const o = { sede_id: f.sede_id.value, area_id: ev.target.name === 'sede_id' ? '' : f.area_id.value };
    location.hash = `#/${qs(o)}`;
  });
  const cr = el.querySelector('#c-rep');
  if (cr) {
    const meses = [...new Set(d.reportes_mensuales.map((r) => r.mes))].sort();
    const tipos = [['peligro', 'Peligros', '#00508f'], ['casi_accidente', 'Casi accidentes', '#e0a800'], ['incidente', 'Incidentes', '#b3261e']];
    graficos.push(new Chart(cr, {
      type: 'bar',
      data: { labels: meses.map((m) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`), datasets: tipos.map(([k, t, c]) => ({ label: t, backgroundColor: c, data: meses.map((m) => d.reportes_mensuales.find((r) => r.mes === m && r.tipo === k)?.n || 0) })) },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } },
    }));
  }
}
