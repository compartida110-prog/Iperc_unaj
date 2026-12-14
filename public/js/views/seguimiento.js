import { get, html, pintar, titulo, fFecha, enviando, falla } from '../core.js';
import { TIPO_TXT, chipRepEstado } from './reportes.js';

export async function render({ el }) {
  titulo('Seguir un reporte');
  pintar(el, html`<h1>Seguir un reporte</h1><form class="tarjeta" id="f" style="max-width:520px"><div class="campo"><label for="c">Código del reporte</label><input id="c" name="codigo" placeholder="REP-2026-0001-ABCD" required></div>
    <button class="btn primario" type="submit">Consultar</button><div id="res" style="margin-top:12px" aria-live="polite"></div></form>`);
  const f = el.querySelector('#f');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const c = f.codigo.value.trim(); if (!c) return;
    await enviando(f.querySelector('button'), async () => {
      try {
        const r = await get(`/reportes/seguimiento/${encodeURIComponent(c)}`);
        pintar(el.querySelector('#res'), html`<div class="alerta-caja info"><b>${r.codigo}</b> · ${TIPO_TXT[r.tipo]} del ${fFecha(r.fecha_evento)}<br>Estado: ${chipRepEstado(r.estado)}</div>`);
      } catch (e) { pintar(el.querySelector('#res'), html`<div class="alerta-caja peligro">${e.message}</div>`); }
    });
  });
}
