// Arranque de la aplicación: sesión, estructura general, menú y enrutador por hash.
import { state, get, post, html, pintar, esc, rol, ROLES, toast, falla, errorMsg, bind, modal, datosForm, fFechaHora, enviando, titulo, ico, raw } from './core.js';

if (window.Chart) {
  Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--cuerpo');
  Chart.defaults.color = '#56636f';
  Chart.defaults.borderColor = '#e2e6e9';
  Chart.defaults.plugins.legend.labels.boxWidth = 12;
  Chart.defaults.plugins.legend.labels.boxHeight = 12;
}

// Señal de advertencia (triángulo amarillo): marca del sistema.
const SENAL = raw('<svg class="senal-marca" viewBox="0 0 36 33" aria-hidden="true" focusable="false"><path d="M15.4 2.6a3 3 0 0 1 5.2 0l14 24.5a3 3 0 0 1-2.6 4.5H4a3 3 0 0 1-2.6-4.5z" fill="#ffcc00" stroke="#17212b" stroke-width="2.4" stroke-linejoin="round"/><path d="M18 11v10" stroke="#17212b" stroke-width="3.6" stroke-linecap="round"/><circle cx="18" cy="26" r="2.1" fill="#17212b"/></svg>');


const app = document.getElementById('app');

// Cada ruta: patrón, módulo de la vista, quién puede entrar (null = cualquier usuario con sesión).
const RUTAS = [
  ['/', 'dashboard', null],
  ['/matrices', 'matrices', null],
  ['/matrices/:id', 'matriz', null],
  ['/reportes', 'reportes', null],
  ['/reportes/nuevo', 'reporte_nuevo', null],
  ['/reportes/:id', 'reporte', null],
  ['/seguimiento', 'seguimiento', null],
  ['/acciones', 'acciones', null],
  ['/inspecciones', 'inspecciones', ['responsable_sst', 'jefe_area', 'comite', 'autoridad', 'admin']],
  ['/inspecciones/plantillas', 'plantillas', ['responsable_sst', 'comite']],
  ['/inspecciones/:id', 'inspeccion', ['responsable_sst', 'jefe_area', 'comite', 'autoridad', 'admin']],
  ['/estructura', 'estructura', ['responsable_sst', 'jefe_area', 'admin', 'comite']],
  ['/catalogos', 'catalogos', ['responsable_sst', 'jefe_area', 'comite', 'admin']],
  ['/metodologia', 'metodologia', ['responsable_sst', 'comite', 'admin']],
  ['/indicadores', 'indicadores', ['responsable_sst', 'comite', 'autoridad', 'admin']],
  ['/admin/usuarios', 'usuarios', ['admin', 'responsable_sst']],
  ['/admin/auditoria', 'auditoria', ['admin', 'responsable_sst', 'comite']],
  ['/admin/configuracion', 'configuracion', ['admin', 'responsable_sst']],
];

const MENU = [
  { grupo: 'Trabajo' },
  { ruta: '/', t: 'Panel', i: 'panel' },
  { ruta: '/matrices', t: 'Matrices IPERC', i: 'matriz' },
  { ruta: '/acciones', t: 'Plan de acción', i: 'accion' },
  { ruta: '/reportes', t: 'Reportes de seguridad', i: 'alerta' },
  { ruta: '/inspecciones', t: 'Inspecciones', i: 'lupa', roles: ['responsable_sst', 'jefe_area', 'comite', 'autoridad', 'admin'] },
  { ruta: '/indicadores', t: 'Indicadores', i: 'grafico', roles: ['responsable_sst', 'comite', 'autoridad', 'admin'] },
  { grupo: 'Configuración', roles: ['responsable_sst', 'jefe_area', 'comite', 'admin'] },
  { ruta: '/estructura', t: 'Áreas y procesos', i: 'areas', roles: ['responsable_sst', 'jefe_area', 'comite', 'admin'] },
  { ruta: '/catalogos', t: 'Catálogos', i: 'catalogo', roles: ['responsable_sst', 'jefe_area', 'comite', 'admin'] },
  { ruta: '/metodologia', t: 'Metodología de riesgo', i: 'metodo', roles: ['responsable_sst', 'comite', 'admin'] },
  { grupo: 'Administración', roles: ['admin', 'responsable_sst', 'comite'] },
  { ruta: '/admin/usuarios', t: 'Usuarios', i: 'personas', roles: ['admin', 'responsable_sst'] },
  { ruta: '/admin/auditoria', t: 'Auditoría', i: 'auditoria', roles: ['admin', 'responsable_sst', 'comite'] },
  { ruta: '/admin/configuracion', t: 'Ajustes del sistema', i: 'ajustes', roles: ['admin', 'responsable_sst'] },
];

function coincide(patron, ruta) {
  const a = patron.split('/'); const b = ruta.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}
function rutaActual() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [ruta, q] = h.split('?');
  return { ruta: ruta.replace(/\/+$/, '') || '/', query: Object.fromEntries(new URLSearchParams(q || '')) };
}

// ---------- Arranque ----------
async function arrancar() {
  try {
    const b = await get('/auth/bootstrap');
    if (!b.user) { state.boot = null; return pantallaLogin(); }
    state.boot = b;
    armarShell();
    await enrutar();
  } catch (e) {
    pintar(app, html`<div class="vacio"><h1>No se pudo cargar</h1><p>${errorMsg(e)}</p><button class="btn primario" id="b-reint">Reintentar</button></div>`);
    document.getElementById('b-reint')?.addEventListener('click', () => location.reload());
  }
}

// ---------- Inicio de sesión ----------
async function pantallaLogin(mensaje = '') {
  let inst = { institucion: 'Universidad Nacional de Juliaca', sigla: 'UNAJ' };
  pintar(app, html`<div class="login"><figure class="login-foto"><img src="/img/portada-unaj.jpg" alt="Integrantes de la UNAJ con cascos de seguridad y mandiles frente al campus"><figcaption>Identificar el peligro es el primer paso para evitar el daño.</figcaption></figure><main class="login-forma"><div class="caja">
    <div class="marca-ing">${SENAL}<div><h1>IPERC ${inst.sigla}</h1><p>${inst.institucion}</p></div></div>
    <p>Ingresa para gestionar peligros, evaluar riesgos y hacer seguimiento a los controles.</p>
    ${mensaje ? html`<div class="alerta-caja" role="alert">${mensaje}</div>` : ''}
    <form id="f-login" novalidate>
      <div class="campo"><label for="l-email">Correo</label><input id="l-email" name="email" type="email" autocomplete="username" required autofocus></div>
      <div class="campo"><label for="l-pass">Contraseña</label><input id="l-pass" name="password" type="password" autocomplete="current-password" required></div>
      <div class="error-form" id="l-err" hidden role="alert"></div>
      <button class="btn primario" type="submit">Ingresar</button>
    </form>
    <p class="ayuda" style="margin-top:14px">Si olvidaste tu contraseña, pide al administrador que la restablezca.</p>
  </div></main></div>`);
  document.getElementById('f-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target; const err = document.getElementById('l-err');
    err.hidden = true;
    if (!f.email.value || !f.password.value) { err.hidden = false; err.textContent = 'Escribe tu correo y tu contraseña.'; return; }
    await enviando(f.querySelector('button'), async () => {
      try { await post('/auth/login', { email: f.email.value, password: f.password.value }); await arrancar(); }
      catch (e) { err.hidden = false; err.textContent = errorMsg(e); f.password.value = ''; f.password.focus(); }
    });
  });
}
window.addEventListener('sesion-vencida', () => { state.boot = null; pantallaLogin('Tu sesión venció. Ingresa de nuevo.'); });

// ---------- Estructura general ----------
function armarShell() {
  const u = state.boot.user;
  const item = (m) => html`<a href="#${m.ruta}" data-ruta="${m.ruta}">${ico(m.i)}${m.t}</a>`;
  const visible = (m) => !m.roles || rol(...m.roles);
  const menu = [];
  MENU.forEach((m, idx) => {
    if (!visible(m)) return;
    if (m.grupo) { const sig = MENU.slice(idx + 1).find((x) => visible(x)); if (sig && !sig.grupo) menu.push(html`<div class="grupo">${m.grupo}</div>`); }
    else menu.push(item(m));
  });
  const rolesTxt = u.roles.map((r) => ROLES[r] || r).join(' · ');
  pintar(app, html`<div class="shell">
    <aside class="side" id="side" aria-label="Menú principal">
      <div class="marca">${SENAL}<div>IPERC ${state.boot.config.sigla}<small>${state.boot.config.institucion}</small></div></div>
      <nav>${menu}
        <div class="grupo">Atajos</div>
        <a href="#/reportes/nuevo">${ico('megafono')}Reportar un peligro</a>
        <a href="#/seguimiento">${ico('lupa')}Seguir un reporte</a>
      </nav>
      <div class="version-ui">Versión ${state.boot.config.version || ''}</div>
    </aside>
    <div class="velo-menu" id="velo-menu"></div>
    <div class="principal">
      <header class="top">
        <button class="btn fantasma burger" id="burger" aria-label="Abrir menú" aria-controls="side">${ico('menu')}</button>
        <div class="espacio"></div>
        <div class="notif">
          <button class="btn fantasma" id="b-notif" aria-label="Notificaciones" aria-expanded="false">${ico('campana')}${state.boot.noLeidas ? html`<span class="punto" id="n-punto">${state.boot.noLeidas > 99 ? '99+' : state.boot.noLeidas}</span>` : html`<span class="punto" id="n-punto" hidden>0</span>`}</button>
          <div class="panel-notif" id="p-notif" hidden></div>
        </div>
        <div class="quien"><b>${u.nombre}</b><span class="suave">${rolesTxt}</span></div>
        <button class="btn" id="b-user" aria-label="Mi cuenta">${ico('usuario')}<span class="txt-cuenta">Mi cuenta</span></button>
      </header>
      <main class="contenido" id="main" tabindex="-1"><p class="cargando">Cargando…</p></main>
    </div></div>`);
  const cerrarMenu = () => { document.getElementById('side').classList.remove('abierto'); document.getElementById('velo-menu').classList.remove('on'); document.getElementById('burger').setAttribute('aria-expanded', 'false'); };
  document.getElementById('burger').addEventListener('click', () => { const a = document.getElementById('side').classList.toggle('abierto'); document.getElementById('velo-menu').classList.toggle('on', a); document.getElementById('burger').setAttribute('aria-expanded', String(a)); });
  document.getElementById('velo-menu').addEventListener('click', cerrarMenu);
  window.addEventListener('hashchange', cerrarMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarMenu(); });
  document.getElementById('side').addEventListener('click', (e) => { if (e.target.closest('a')) cerrarMenu(); });
  document.getElementById('b-notif').addEventListener('click', alternarNotif);
  document.getElementById('b-user').addEventListener('click', menuCuenta);
  document.addEventListener('click', (e) => {
    const p = document.getElementById('p-notif');
    if (p && !p.hidden && !e.target.closest('.notif')) { p.hidden = true; document.getElementById('b-notif')?.setAttribute('aria-expanded', 'false'); }
  });
}

function marcarMenu(ruta) {
  document.querySelectorAll('.side nav a').forEach((a) => {
    const r = a.dataset.ruta;
    const activo = r === ruta || (r !== '/' && ruta.startsWith(`${r}/`) && !(r === '/inspecciones' && ruta === '/inspecciones/plantillas'));
    if (activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

// ---------- Notificaciones ----------
async function alternarNotif() {
  const p = document.getElementById('p-notif'); const b = document.getElementById('b-notif');
  if (!p.hidden) { p.hidden = true; b.setAttribute('aria-expanded', 'false'); return; }
  try {
    const d = await get('/notificaciones');
    pintar(p, html`<div class="fila entre" style="padding:10px 14px;border-bottom:1px solid var(--borde)"><b>Notificaciones</b>${d.items.length ? html`<button class="btn chico fantasma" id="n-todas">Marcar todas como leídas</button>` : ''}</div>
      ${d.items.length ? d.items.map((n) => html`<a href="${n.enlace || '#'}" data-nid="${n.id}" class="${n.leida ? '' : 'nueva'}"><b>${n.titulo}</b>${n.mensaje ? html`<div class="chico">${n.mensaje}</div>` : ''}<div class="mini">${fFechaHora(n.creada_en)}</div></a>`) : html`<div class="vacio">No tienes notificaciones.</div>`}`);
    p.hidden = false; b.setAttribute('aria-expanded', 'true');
    p.querySelector('#n-todas')?.addEventListener('click', async () => { await post('/notificaciones/leer-todas'); fijarPunto(0); p.hidden = true; });
    p.querySelectorAll('a[data-nid]').forEach((a) => a.addEventListener('click', async () => { try { await post(`/notificaciones/${a.dataset.nid}/leer`); } catch { /* sin efecto */ } p.hidden = true; refrescarPunto(); }));
  } catch (e) { falla(e); }
}
function fijarPunto(n) {
  const el = document.getElementById('n-punto'); if (!el) return;
  el.hidden = !n; el.textContent = n > 99 ? '99+' : n;
}
async function refrescarPunto() { try { fijarPunto((await get('/notificaciones')).no_leidas); } catch { /* sin efecto */ } }
setInterval(() => { if (state.boot && !document.hidden) refrescarPunto(); }, 120000);

// ---------- Cuenta ----------
function menuCuenta() {
  const m = modal({
    titulo: 'Mi cuenta',
    cuerpo: html`<p><b>${state.boot.user.nombre}</b><br><span class="suave">${state.boot.user.email}</span></p>
      <h3>Cambiar contraseña</h3>
      <form id="f-pass" novalidate>
        <div class="campo"><label for="p-a">Contraseña actual</label><input id="p-a" name="actual" type="password" autocomplete="current-password" required></div>
        <div class="campo"><label for="p-n">Contraseña nueva</label><input id="p-n" name="nueva" type="password" autocomplete="new-password" minlength="8" required><div class="ayuda">Mínimo 8 caracteres.</div></div>
        <div class="error-form" id="p-err" hidden role="alert"></div>
        <button class="btn primario" type="submit">Guardar contraseña</button>
      </form>`,
    pie: html`<button class="btn" data-cerrar>Cerrar</button><button class="btn peligro" id="b-salir">Cerrar sesión</button>`,
  });
  m.el.querySelector('#b-salir').addEventListener('click', async () => { try { await post('/auth/logout'); } catch { /* sin efecto */ } state.boot = null; location.hash = '#/'; m.cerrar(); pantallaLogin(); });
  m.el.querySelector('#f-pass').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target; const err = m.el.querySelector('#p-err'); err.hidden = true;
    await enviando(f.querySelector('button'), async () => {
      try { await post('/auth/password', datosForm(f)); toast('Contraseña actualizada', 'ok'); m.cerrar(); }
      catch (e) { err.hidden = false; err.textContent = errorMsg(e); }
    });
  });
}

// ---------- Enrutador ----------
let versionRender = 0;
async function enrutar() {
  if (!state.boot) return;
  const { ruta, query } = rutaActual();
  const main = document.getElementById('main');
  if (!main) return;
  let elegida = null; let params = {};
  for (const [patron, modulo, roles] of RUTAS) {
    const p = coincide(patron, ruta);
    if (p) { elegida = { patron, modulo, roles }; params = p; break; }
  }
  marcarMenu(ruta);
  if (!elegida) { titulo('No encontrado'); pintar(main, html`<div class="vacio"><h1>Página no encontrada</h1><a class="btn" href="#/">Ir al panel</a></div>`); return; }
  if (elegida.roles && !rol(...elegida.roles)) { titulo('Sin acceso'); pintar(main, html`<div class="vacio"><h1>No tienes acceso a esta sección</h1><p>Tu rol no incluye este módulo.</p><a class="btn" href="#/">Ir al panel</a></div>`); return; }
  const mia = ++versionRender;
  pintar(main, html`<p class="cargando">Cargando…</p>`);
  try {
    const mod = await import(`/js/views/${elegida.modulo}.js`);
    if (mia !== versionRender) return;
    const limpiar = main.cloneNode(false); // quita escuchas de la vista anterior
    main.replaceWith(limpiar);
    limpiar.innerHTML = '';
    await mod.render({ el: limpiar, params, query, ruta, recargar: () => enrutar(), ir: (h) => { location.hash = h; } });
    if (mia === versionRender) { limpiar.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  } catch (e) {
    if (mia !== versionRender) return;
    const m = document.getElementById('main');
    if (e?.status === 401) return;
    pintar(m, html`<div class="vacio"><h1>No se pudo abrir esta página</h1><p>${errorMsg(e)}</p><a class="btn" href="#/">Ir al panel</a></div>`);
    if (!(e?.status)) console.error(e);
  }
}
window.addEventListener('hashchange', () => { if (state.boot) enrutar(); });

arrancar();
