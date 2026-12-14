import { state, get, post, html, pintar, raw, rol, fFecha, fFechaHora, titulo, bind, modal, datosForm, mostrarErrores, limpiarErrores, enviando, toast, opciones, aviso, chipEstadoMatriz, ico } from '../core.js';
import { TIPO_TXT, GRAV_TXT, chipRepEstado, chipGrav } from './reportes.js';

export async function render({ el, params, recargar }) {
  const r = await get(`/reportes/${params.id}`);
  titulo(r.codigo);
  const abierto = ['nuevo', 'aceptado'].includes(r.estado);
  pintar(el, html`
    <p class="volver"><a href="#/reportes">${ico('volver')}Reportes</a></p>
    <div class="fila entre"><h1>${r.codigo}</h1><div class="fila">${chipRepEstado(r.estado)}${r.anonimo ? html`<span class="chip neutro">Anónimo</span>` : ''}</div></div>
    <div class="tarjeta"><div class="campos" style="margin:0">
      <div><div class="mini">Tipo</div>${TIPO_TXT[r.tipo]} ${chipGrav(r.gravedad, r.tipo)}</div>
      <div><div class="mini">Fecha del evento</div>${fFecha(r.fecha_evento)}</div>
      <div><div class="mini">Sede y área</div>${r.sede_nombre}${r.area_nombre ? ` · ${r.area_nombre}` : ''}${r.lugar ? html`<div class="mini">${r.lugar}</div>` : ''}</div>
      <div><div class="mini">Reportado por</div>${r.anonimo ? 'Anónimo' : (r.reportante_nombre || '—')}<div class="mini">${fFechaHora(r.creado_en)}</div></div>
      ${r.tipo !== 'peligro' ? html`<div><div class="mini">Personas afectadas</div>${r.personas_afectadas}${r.forma_accidente ? html`<div class="mini">${r.forma_accidente}</div>` : ''}</div>` : ''}
    </div><hr><div class="mini">Descripción</div><p style="white-space:pre-wrap;margin-top:4px">${r.descripcion}</p>
      ${r.fotos.length ? html`<div class="fotos">${r.fotos.map((f) => html`<a href="/api/archivos/${f.id}" target="_blank" rel="noopener"><img src="/api/archivos/${f.id}" alt="Foto adjunta: ${f.nombre_original}" loading="lazy"></a>`)}</div>` : ''}
      ${r.comentario_revision ? html`<div class="alerta-caja info" style="margin-top:10px"><b>Comentario de revisión:</b> ${r.comentario_revision}</div>` : ''}</div>
    ${r.linea ? html`<div class="tarjeta"><h2>Vinculado a la matriz IPERC</h2><p>Peligro «${r.linea.peligro_texto}» en <a href="#/matrices/${r.linea.matriz_id}">${r.linea.codigo} v${r.linea.version}</a> ${chipEstadoMatriz(r.linea.estado)}</p></div>` : ''}
    ${r.acciones.length ? html`<div class="tarjeta"><h2>Acciones</h2><ul>${r.acciones.map((a) => html`<li>${a.codigo} · ${a.titulo} <span class="chip neutro">${a.estado}</span> ${a.plazo ? html`<span class="mini">plazo ${fFecha(a.plazo)}</span>` : ''}</li>`)}</ul></div>` : ''}
    ${r.puede_revisar && !['descartado', 'cerrado'].includes(r.estado) ? html`<div class="tarjeta"><h2>Revisión (Responsable SST)</h2><div class="fila">
      ${r.estado === 'nuevo' ? html`<button class="btn primario" data-act="aceptar">Aceptar</button>` : ''}
      ${!r.linea_id ? html`<button class="btn" data-act="vincular">Vincular a un peligro existente</button><button class="btn" data-act="crear">Crear peligro en una matriz</button>` : ''}
      ${abierto || r.estado === 'vinculado' ? html`<button class="btn" data-act="accion">Crear acción</button><button class="btn" data-act="cerrar">Cerrar reporte</button>` : ''}
      <button class="btn peligro" data-act="descartar">Descartar</button></div></div>` : ''}`);

  const revisar = (cuerpo, ok) => post(`/reportes/${r.id}/revisar`, cuerpo).then(() => { toast(ok, 'ok'); recargar(); });
  bind(el, {
    aceptar: () => revisar({ accion: 'aceptar' }, 'Reporte aceptado'),
    cerrar: () => pedir('Cerrar reporte', 'Comentario (opcional)', false, (t) => revisar({ accion: 'cerrar', comentario: t }, 'Reporte cerrado')),
    descartar: () => pedir('Descartar reporte', 'Motivo del descarte *', true, (t) => revisar({ accion: 'descartar', comentario: t }, 'Reporte descartado')),
    vincular: async () => {
      const md = modal({ titulo: 'Vincular a un peligro existente', cuerpo: html`<p class="cargando">Buscando matrices del área…</p>`, pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="v-ok">Vincular</button>` });
      const ms = await get(`/matrices${r.area_id ? `?area_id=${r.area_id}` : ''}`);
      const opts = [];
      for (const m of ms.filter((x) => ['vigente', 'borrador', 'en_revision'].includes(x.estado)).slice(0, 8)) {
        const d = await get(`/matrices/${m.id}`);
        d.lineas.forEach((l) => opts.push([l.id, `${m.codigo} v${m.version} · ${l.actividad_texto} — ${l.peligro_texto}`]));
      }
      pintar(md.cuerpo, opts.length ? html`<div class="campo"><label for="v-l">Peligro de la matriz</label><select id="v-l">${opciones(opts, '', 'Elige un peligro…')}</select></div>` : html`<p class="vacio">No hay peligros registrados para esta área.</p>`);
      md.el.querySelector('#v-ok').addEventListener('click', async (ev) => {
        const v = md.el.querySelector('#v-l')?.value; if (!v) return mostrarErrores(md.cuerpo, aviso('Elige un peligro.'));
        await enviando(ev.target, async () => { try { await revisar({ accion: 'vincular', linea_id: v }, 'Reporte vinculado'); md.cerrar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
      });
    },
    crear: () => {
      const bs = r.borradores;
      const md = modal({
        titulo: 'Crear peligro en una matriz borrador',
        cuerpo: bs.length ? html`<form id="f-c"><div class="campo"><label for="c-m">Matriz en borrador *</label><select id="c-m" name="matriz_id">${opciones(bs.map((b) => [b.id, `${b.codigo} v${b.version} · ${b.titulo}`]), '', 'Elige…')}</select></div>
          <div class="campo"><label for="c-a">Actividad</label><input id="c-a" name="actividad_texto" maxlength="300"></div>
          <div class="campo"><label for="c-p">Peligro</label><input id="c-p" name="peligro_texto" maxlength="400" value="${r.descripcion.slice(0, 120)}"></div>
          <div class="ayuda">Se crea una fila marcada «por revisar»; luego complétala en la matriz.</div></form>` : html`<p>Esta área no tiene matrices en borrador. Crea primero una matriz o una nueva versión.</p>`,
        pie: html`<button class="btn" data-cerrar>Cancelar</button>${bs.length ? html`<button class="btn primario" id="c-ok">Crear fila</button>` : ''}`,
      });
      md.el.querySelector('#c-ok')?.addEventListener('click', async (ev) => {
        const d = datosForm(md.el.querySelector('#f-c')); if (!d.matriz_id) return mostrarErrores(md.cuerpo, aviso('Elige la matriz.'));
        await enviando(ev.target, async () => { try { await revisar({ accion: 'crear_peligro', ...d }, 'Fila creada en la matriz'); md.cerrar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
      });
    },
    accion: () => {
      const md = modal({
        titulo: 'Crear acción desde el reporte',
        cuerpo: html`<form id="f-a"><div class="campo"><label for="a-t">Título *</label><input id="a-t" name="titulo" maxlength="200" value="${`Atender reporte ${r.codigo}`}"></div>
          <div class="campo"><label for="a-r">Responsable</label><select id="a-r" name="responsable_id">${opciones(state.boot.usuarios.map((u) => [u.id, u.nombre]), '', 'Jefe del área')}</select></div>
          <div class="campo"><label for="a-p">Plazo</label><input id="a-p" name="plazo" type="date"></div></form>`,
        pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="a-ok">Crear acción</button>`,
      });
      md.el.querySelector('#a-ok').addEventListener('click', async (ev) => {
        const d = datosForm(md.el.querySelector('#f-a'));
        await enviando(ev.target, async () => { try { await post('/acciones', { ...d, area_id: r.area_id, origen: 'reporte', origen_id: r.id, descripcion: r.descripcion.slice(0, 600), responsable_id: d.responsable_id || null, plazo: d.plazo || null }); md.cerrar(); toast('Acción creada', 'ok'); recargar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
      });
    },
  });
}

function pedir(tit, etiqueta, obligatorio, fn) {
  const md = modal({ titulo: tit, cuerpo: html`<div class="campo"><label for="pt">${etiqueta}</label><textarea id="pt" rows="3" maxlength="1000"></textarea></div>`, pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="pt-ok">Confirmar</button>` });
  md.el.querySelector('#pt-ok').addEventListener('click', async (ev) => {
    limpiarErrores(md.cuerpo);
    const t = md.el.querySelector('#pt').value.trim();
    if (obligatorio && !t) return mostrarErrores(md.cuerpo, aviso('Escribe el motivo.'));
    await enviando(ev.target, async () => { try { await fn(t || undefined); md.cerrar(); } catch (e) { mostrarErrores(md.cuerpo, e); } });
  });
}
