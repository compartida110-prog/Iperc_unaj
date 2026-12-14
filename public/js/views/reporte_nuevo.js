import { state, post, html, pintar, titulo, opciones, bind, catalogo, comprimirImagen, enviando, mostrarErrores, limpiarErrores, aviso, hoyISO, api, ico } from '../core.js';

export async function render({ el }) {
  titulo('Reportar un peligro o incidente');
  const boot = state.boot;
  const formas = catalogo('forma_accidente');
  let tipo = '';
  let fotos = [];
  const unaSede = boot.sedes.length === 1;

  pintar(el, html`
    <p class="volver"><a href="#/reportes">${ico('volver')}Reportes</a></p>
    <h1>Reportar un peligro o incidente</h1>
    <p class="suave">Tarda menos de un minuto. Lo que reportes llega al Responsable de SST y al jefe del área.</p>
    <form id="f-rep" class="tarjeta" novalidate>
      <fieldset style="border:0;padding:0;margin:0 0 14px"><legend style="font-weight:600;margin-bottom:6px">¿Qué quieres reportar? *</legend>
        <div class="rejilla">
          <button type="button" class="tipo-btn" data-tipo="peligro" aria-pressed="false">${ico('alerta')}<b>Un peligro</b><span>Algo inseguro que podría causar un daño</span></button>
          <button type="button" class="tipo-btn" data-tipo="casi_accidente" aria-pressed="false">${ico('casi')}<b>Casi accidente</b><span>Estuvo a punto de pasar algo, sin daños</span></button>
          <button type="button" class="tipo-btn" data-tipo="incidente" aria-pressed="false">${ico('herida')}<b>Incidente</b><span>Ocurrió un accidente o hubo daños</span></button>
        </div></fieldset>
      <div class="campos">
        <div class="campo"><label for="r-sede">Sede *</label><select id="r-sede" name="sede_id" required>${opciones(boot.sedes.map((s) => [s.id, s.nombre]), unaSede ? boot.sedes[0].id : '', unaSede ? null : 'Elige la sede…')}</select></div>
        <div class="campo"><label for="r-area">Laboratorio o área</label><select id="r-area" name="area_id"></select></div>
        <div class="campo"><label for="r-lug">Lugar exacto</label><input id="r-lug" name="lugar" maxlength="200" placeholder="Ej.: pasillo junto a la puerta 2"></div>
        <div class="campo"><label for="r-fec">Fecha</label><input id="r-fec" name="fecha_evento" type="date" max="${hoyISO()}" value="${hoyISO()}"></div>
      </div>
      <div class="campo"><label for="r-des">¿Qué viste o qué pasó? *</label><textarea id="r-des" name="descripcion" rows="4" maxlength="2000" required placeholder="Describe lo ocurrido con el mayor detalle posible"></textarea></div>
      <div id="extra" hidden>
        <div class="campos">
          <div class="campo"><label for="r-gra">Gravedad</label><select id="r-gra" name="gravedad">${opciones([['leve', 'Leve (sin lesión o primeros auxilios)'], ['moderada', 'Moderada (atención médica)'], ['grave', 'Grave (hospitalización)'], ['mortal', 'Mortal']], 'leve')}</select></div>
          <div class="campo"><label for="r-afe">Personas afectadas</label><input id="r-afe" name="personas_afectadas" type="number" min="0" max="500" value="0"></div>
          ${formas.length ? html`<div class="campo"><label for="r-for">¿Cómo ocurrió?</label><select id="r-for" name="forma_accidente_id">${opciones(formas.map((c) => [c.id, c.nombre]), '', 'No lo sé')}</select></div>` : ''}
        </div>
      </div>
      <div class="campo"><label for="r-fot">Fotos (hasta 4)</label><input id="r-fot" type="file" accept="image/*" capture="environment" multiple><div class="fotos" id="prev"></div>
        <div class="ayuda">Las fotos se reducen automáticamente antes de enviarse.</div></div>
      <div class="campo"><label class="checks"><input type="checkbox" name="anonimo"> Quiero reportar de forma anónima</label>
        <div class="ayuda">Si marcas esta opción no guardamos quién eres. Anota el código que se te dará para consultar el estado.</div></div>
      <div id="r-err"></div>
      <button class="btn primario" type="submit" style="width:100%;min-height:48px;font-size:1.05rem">Enviar reporte</button>
    </form>`);

  const f = el.querySelector('#f-rep');
  const pintarAreas = () => {
    const sid = f.sede_id.value;
    pintar(f.area_id, opciones(boot.areas.filter((a) => String(a.sede_id) === String(sid)).map((a) => [a.id, a.nombre]), '', sid ? 'No sé / otra' : 'Primero elige la sede'));
  };
  f.sede_id.addEventListener('change', pintarAreas); pintarAreas();

  bind(el, { otro: () => render({ el }) });
  f.querySelectorAll('.tipo-btn').forEach((b) => b.addEventListener('click', () => {
    tipo = b.dataset.tipo;
    f.querySelectorAll('.tipo-btn').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    f.querySelector('#extra').hidden = tipo === 'peligro';
  }));
  const pintarFotos = () => {
    const prev = f.querySelector('#prev'); prev.innerHTML = '';
    fotos.forEach((x, i) => {
      const w = document.createElement('div'); const im = document.createElement('img'); im.alt = `Foto ${i + 1}`; im.src = URL.createObjectURL(x);
      const q = document.createElement('button'); q.type = 'button'; q.className = 'btn chico fantasma'; q.textContent = 'Quitar'; q.addEventListener('click', () => { fotos.splice(i, 1); pintarFotos(); });
      w.append(im, q); prev.append(w);
    });
  };
  f.querySelector('#r-fot').addEventListener('change', async (ev) => {
    const nuevos = [...ev.target.files].slice(0, 4);
    ev.target.value = '';
    fotos = [...fotos, ...(await Promise.all(nuevos.map((x) => comprimirImagen(x))))].slice(0, 4);
    pintarFotos();
  });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const caja = el.querySelector('#r-err'); limpiarErrores(caja);
    if (!tipo) return mostrarErrores(caja, aviso('Elige qué quieres reportar: un peligro, un casi accidente o un incidente.'));
    if (!f.sede_id.value) return mostrarErrores(caja, aviso('Elige la sede.'));
    if (f.descripcion.value.trim().length < 10) return mostrarErrores(caja, aviso('Describe lo ocurrido con un poco más de detalle (mínimo 10 caracteres).'));
    const fd = new FormData();
    fd.append('tipo', tipo);
    for (const k of ['sede_id', 'area_id', 'lugar', 'fecha_evento', 'descripcion']) if (f[k].value) fd.append(k, f[k].value);
    if (tipo !== 'peligro') for (const k of ['gravedad', 'personas_afectadas', 'forma_accidente_id']) if (f[k]?.value) fd.append(k, f[k].value);
    if (f.anonimo.checked) fd.append('anonimo', '1');
    fotos.forEach((x) => fd.append('fotos', x, x.name));
    await enviando(f.querySelector('[type=submit]'), async () => {
      try {
        const r = await api('POST', '/reportes', fd);
        pintar(el, html`<div class="tarjeta centro exito">${ico('hecho')}<h1>¡Gracias por avisar!</h1>
          <p>Tu reporte fue enviado.</p><p>Código de seguimiento:</p><p><b class="codigo-seg">${r.codigo}</b></p>
          ${r.anonimo ? html`<div class="alerta-caja">Es un reporte anónimo. <b>Guarda este código:</b> es la única forma de consultar su estado.</div>` : ''}
          <div class="fila" style="justify-content:center;margin-top:12px"><button class="btn primario" data-act="otro">Hacer otro reporte</button><a class="btn" href="#/seguimiento">Consultar estado</a><a class="btn" href="#/">Ir al inicio</a></div></div>`);
      } catch (e) { mostrarErrores(caja, e); }
    });
  });
}
