import { state, get, html, pintar, rol, qs, fFechaHora, titulo, opciones, datosForm } from '../core.js';

export async function render({ el, query }) {
  titulo('Auditoría');
  const f = { entidad: query.entidad || '', accion: query.accion || '', desde: query.desde || '', hasta: query.hasta || '' };
  const filas = await get(`/auditoria${qs({ ...f, limite: 300 })}`);
  const entidades = ['matriz', 'iperc_linea', 'accion', 'reporte', 'inspeccion', 'usuario', 'catalogo', 'metodologia', 'area', 'sede', 'configuracion', 'sistema'];
  const detalle = (d) => (d && typeof d === 'object' ? Object.entries(d).filter(([, v]) => v !== null && v !== '').slice(0, 5).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 100) : String(v).slice(0, 100)}`).join(' · ') : '');
  pintar(el, html`<div class="fila entre"><h1>Registro de auditoría</h1><a class="btn" href="/api/exportar/auditoria.xlsx${qs(f)}">Exportar (Excel)</a></div>
    <p class="suave">Registro inalterable de quién hizo qué y cuándo. No se puede editar ni borrar. Los reportes anónimos no guardan quién los envió.</p>
    <form class="tarjeta campos" id="f"><div class="campo"><label for="e">Entidad</label><select id="e" name="entidad">${opciones(entidades.map((x) => [x, x]), f.entidad, 'Todas')}</select></div>
      <div class="campo"><label for="a">Acción</label><input id="a" name="accion" value="${f.accion}" placeholder="aprobar, crear…"></div>
      <div class="campo"><label for="d">Desde</label><input id="d" type="date" name="desde" value="${f.desde}"></div><div class="campo"><label for="h">Hasta</label><input id="h" type="date" name="hasta" value="${f.hasta}"></div></form>
    ${filas.length ? html`<div class="tabla-wrap"><table class="apilar"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr></thead><tbody>
      ${filas.map((a) => html`<tr><td data-l="Fecha">${fFechaHora(a.fecha)}</td><td data-l="Usuario">${a.usuario_nombre || html`<span class="mini">Sistema / anónimo</span>`}</td><td data-l="Acción">${a.accion.replaceAll('_', ' ')}</td><td data-l="Entidad">${a.entidad}${a.entidad_id ? ` #${a.entidad_id}` : ''}</td><td data-l="Detalle" class="mini">${detalle(a.detalle)}</td></tr>`)}</tbody></table></div><p class="mini">Se muestran los ${filas.length} eventos más recientes que cumplen los filtros.</p>`
      : html`<div class="tarjeta vacio">Sin eventos con esos filtros.</div>`}`);
  const form = el.querySelector('#f');
  form.addEventListener('change', () => { location.hash = `#/admin/auditoria${qs(datosForm(form))}`; });
}
