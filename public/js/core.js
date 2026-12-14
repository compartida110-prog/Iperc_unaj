// Utilidades comunes de la interfaz: API, plantillas HTML seguras, modales, avisos y ayudas de formulario.
import { evaluar, probDesdeIndices, formatoDe, etiquetasDe } from '/shared/risk.js';
import { svg } from './iconos.js';

export { evaluar, probDesdeIndices, formatoDe, etiquetasDe };
export const state = { boot: null, matrizActual: null };

// ---------- HTML seguro ----------
export class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s ?? ''));
export const ico = (nombre) => raw(svg(nombre));
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conv = (v) => {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(conv).join('');
  return esc(v);
};
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += conv(v) + strings[i + 1]; });
  return new Raw(out);
}
export const pintar = (el, contenido) => { el.innerHTML = contenido instanceof Raw ? contenido.s : String(contenido); };

// ---------- Fechas ----------
export const fFecha = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
export const fFechaHora = (v) => (v ? new Date(v).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

// ---------- API ----------
export class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }
export async function api(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(`/api${url}`, opts); } catch { throw new ApiError('No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.', 0, {}); }
  const tipo = r.headers.get('content-type') || '';
  const data = tipo.includes('json') ? await r.json() : null;
  if (r.status === 401 && !url.startsWith('/auth/')) { window.dispatchEvent(new Event('sesion-vencida')); throw new ApiError('Tu sesión venció. Vuelve a iniciar sesión.', 401, data); }
  if (!r.ok) throw new ApiError(data?.error || `Error ${r.status}`, r.status, data || {});
  return data;
}
export const get = (u) => api('GET', u);
export const post = (u, b = {}) => api('POST', u, b);
export const put = (u, b) => api('PUT', u, b);
export const del = (u) => api('DELETE', u);
export const qs = (o) => { const p = new URLSearchParams(); Object.entries(o).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) p.set(k, v); }); const s = p.toString(); return s ? `?${s}` : ''; };

// ---------- Roles ----------
export const rol = (...r) => !!state.boot && r.some((x) => state.boot.user.roles.includes(x));
export const ROLES = { autoridad: 'Autoridad (Comisión Organizadora)', responsable_sst: 'Responsable SST / Calidad', jefe_area: 'Jefe de oficina o laboratorio', comite: 'Miembro del Comité de SST', usuario: 'Integrante de la comunidad universitaria', admin: 'Administrador del sistema' };

// ---------- Avisos ----------
export function toast(msg, tipo = '') {
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  el.textContent = msg;
  el.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), tipo === 'error' ? 7000 : 3500);
}
export const aviso = (m, data = {}) => new ApiError(m, 400, data);
export const errorMsg = (e) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
export const falla = (e) => { if (e?.status !== 401) toast(errorMsg(e), 'error'); };

// ---------- Modal ----------
export function modal({ titulo, cuerpo, pie = null, ancho = false, alCerrar }) {
  const previo = document.activeElement;
  const velo = document.createElement('div');
  velo.className = 'velo';
  velo.innerHTML = `<div class="modal ${ancho ? 'ancho' : ''}" role="dialog" aria-modal="true" aria-labelledby="mt"><header><h2 id="mt"></h2><button type="button" class="btn fantasma" data-cerrar aria-label="Cerrar">${svg('cerrar')}</button></header><div class="cuerpo"></div>${pie ? '<footer></footer>' : ''}</div>`;
  velo.querySelector('h2').textContent = titulo;
  pintar(velo.querySelector('.cuerpo'), cuerpo);
  if (pie) pintar(velo.querySelector('footer'), pie);
  document.body.append(velo);
  document.body.style.overflow = 'hidden';
  const cerrar = (valor) => {
    velo.remove();
    if (!document.querySelector('.velo')) document.body.style.overflow = '';
    document.removeEventListener('keydown', tecla);
    previo?.focus?.();
    alCerrar?.(valor);
  };
  const tecla = (e) => { if (e.key === 'Escape' && velo === [...document.querySelectorAll('.velo')].pop()) cerrar(); };
  document.addEventListener('keydown', tecla);
  velo.addEventListener('mousedown', (e) => { if (e.target === velo) cerrar(); });
  velo.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => cerrar()));
  setTimeout(() => (velo.querySelector('input:not([type=hidden]), select, textarea, .cuerpo button') || velo.querySelector('[data-cerrar]'))?.focus(), 30);
  return { el: velo, cuerpo: velo.querySelector('.cuerpo'), pie: velo.querySelector('footer'), cerrar };
}
export function confirmar(mensaje, { si = 'Confirmar', peligro = false } = {}) {
  return new Promise((res) => {
    const m = modal({
      titulo: 'Confirmar', cuerpo: html`<p>${mensaje}</p>`,
      pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn ${peligro ? 'peligro' : 'primario'}" id="ok">${si}</button>`,
      alCerrar: (v) => res(v === true),
    });
    m.el.querySelector('#ok').addEventListener('click', () => m.cerrar(true));
  });
}

// ---------- Eventos por delegación ----------
/** Conecta elementos con data-act="nombre" a funciones: bind(raiz, { nombre: (el, ev) => ... }) */
export function bind(raiz, acciones) {
  raiz.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || !raiz.contains(el)) return;
    const fn = acciones[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'A' && el.getAttribute('href') === '#') ev.preventDefault();
    if (el.disabled) return;
    try { await fn(el, ev); } catch (e) { falla(e); }
  });
}
export async function enviando(boton, fn) {
  if (boton) boton.disabled = true;
  try { return await fn(); } finally { if (boton) boton.disabled = false; }
}
export function datosForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') { if (el.dataset.multi) { (o[el.name] ??= []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; }
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else if (el.type === 'file') continue;
    else o[el.name] = el.value;
  }
  return o;
}
export const vacioNull = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v]));

export function mostrarErrores(contenedor, e) {
  const lista = e?.data?.problemas || e?.data?.errores || [];
  const caja = contenedor.querySelector('.error-form') || (() => { const d = document.createElement('div'); d.className = 'error-form'; d.setAttribute('role', 'alert'); contenedor.prepend(d); return d; })();
  pintar(caja, html`<strong>${errorMsg(e)}</strong>${lista.length > 1 || (lista.length === 1 && lista[0] !== e.message) ? html`<ul>${lista.map((p) => html`<li>${p}</li>`)}</ul>` : ''}`);
  caja.scrollIntoView({ block: 'nearest' });
}
export const limpiarErrores = (c) => c.querySelector('.error-form')?.remove();

// ---------- Elementos de dominio ----------
export const cfgActiva = () => state.boot?.metodologia?.config;
export function textoSobre(hex) {
  const h = (hex || '#888').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16); const g = parseInt(h.slice(2, 4), 16); const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff';
}
export function chipNivel(cfg, clave, numero) {
  if (!clave || !cfg) return html`<span class="mini">—</span>`;
  const n = cfg.niveles.find((x) => x.clave === clave);
  if (!n) return html`<span class="chip neutro">${clave}</span>`;
  return html`<span class="chip" style="background:${n.color};color:${textoSobre(n.color)}">${n.etiqueta}${numero != null ? ` · ${numero}` : ''}</span>`;
}
export const ESTADOS_MATRIZ = {
  borrador: ['Borrador', 'neutro'], en_revision: ['En revisión', 'info'], aprobada: ['Aprobada', 'ok'], vigente: ['Vigente', 'ok'], vencida: ['Vencida', 'peligro'], archivada: ['Archivada', 'neutro'],
};
export const chipEstadoMatriz = (e) => { const [t, c] = ESTADOS_MATRIZ[e] || [e, 'neutro']; return html`<span class="chip ${c}">${t}</span>`; };
export const ESTADOS_ACCION = { pendiente: ['Pendiente', 'aviso'], en_proceso: ['En proceso', 'info'], cerrada: ['Cerrada', 'ok'], cancelada: ['Cancelada', 'neutro'] };
export const chipAccion = (a) => {
  if (a.vencida) return html`<span class="chip peligro">Vencida</span>`;
  const [t, c] = ESTADOS_ACCION[a.estado] || [a.estado, 'neutro'];
  return html`<span class="chip ${c}">${t}</span>`;
};
export const JERARQUIA_TXT = { eliminacion: 'Eliminación', sustitucion: 'Sustitución', ingenieria: 'Ingeniería', administrativo: 'Administrativo', epp: 'EPP' };

/** Cuadrícula P×S (o G×P) interactiva o de solo lectura (para elegir probabilidad y severidad con un toque). */
export function gridRiesgo(cfg, { p = null, s = null, prefijo = 'g', leer = false } = {}) {
  const filas = cfg.severidad.map((sv) => html`<tr><th scope="row">${sv.codigo}<br><span style="font-weight:400">${sv.etiqueta}</span></th>${cfg.probabilidad.map((pr) => {
    const r = evaluar(cfg, pr.codigo, sv.codigo);
    const sel = String(p) === String(pr.codigo) && String(s) === String(sv.codigo);
    return html`<td><button type="button" ${leer ? raw('tabindex="-1"') : raw('')} data-p="${pr.codigo}" data-s="${sv.codigo}" data-grid="${prefijo}" aria-pressed="${sel}"
      aria-label="Probabilidad ${pr.codigo} ${pr.etiqueta}, ${etiquetasDe(cfg).severidad.toLowerCase()} ${sv.codigo} ${sv.etiqueta}: nivel ${r.nivel_etiqueta}" style="background:${r.color};color:${textoSobre(r.color)}">${r.numero}</button></td>`;
  })}</tr>`);
  return html`<table class="grid-riesgo ${leer ? 'soloLeer' : ''}" role="group" aria-label="Matriz de riesgo"><thead><tr><th></th>${cfg.probabilidad.map((pr) => html`<th scope="col">${pr.codigo}<br><span style="font-weight:400">${pr.etiqueta}</span></th>`)}</tr></thead><tbody>${filas}</tbody></table>`;
}

/** Estado de una evaluación (inicial o residual): p = probabilidad (en «suma» es A+B+C+D), s = severidad, ind = índices A–D. */
export const estadoEval = (cfg, p, s, ind) => ({ p: p ?? null, s: s ?? null, ind: cfg?.tipo === 'suma' ? { ...(ind || {}) } : null });

/** Texto corto del cálculo para tablas y resúmenes. */
export function detalleEval(cfg, prob, sev, ind) {
  if (cfg?.tipo === 'suma' && ind) return `${cfg.factores.map((f) => `${f.clave}${ind[f.clave] ?? '?'}`).join(' ')} → P ${prob ?? '?'} × IS ${sev ?? '?'}`;
  const e = etiquetasDe(cfg);
  return cfg?.tipo === 'suma' ? `P ${prob ?? '?'} × IS ${sev ?? '?'}` : `${e.prob_abrev} ${prob ?? '?'} · ${e.sev_abrev} ${sev ?? '?'}`;
}

/** Entradas para evaluar el riesgo: cuadrícula (matriz o producto) o preguntas con tarjetas (suma de índices). */
export function evaluador(cfg, est, pref) {
  if (cfg.tipo !== 'suma') return html`<div class="tabla-wrap" style="padding:6px;display:inline-block">${gridRiesgo(cfg, { p: est.p, s: est.s, prefijo: pref })}</div>`;
  const opc = (attrs, activa, num, texto, extra = '') => html`<button type="button" class="opc" ${raw(attrs)} aria-pressed="${activa}"><span class="opc-n">${num}</span><span>${texto}${extra ? html`<span class="opc-x">${extra}</span>` : ''}</span></button>`;
  return html`<div class="factores">${cfg.factores.map((f) => html`<fieldset class="factor"><legend><b>${f.clave}</b> · ${f.etiqueta}</legend><p class="ayuda">${f.pregunta}</p>
      <div class="opc-grupo">${f.opciones.map((o) => opc(`data-ind="${f.clave}" data-v="${o.valor}" data-eval="${pref}"`, est.ind?.[f.clave] === o.valor, o.valor, o.etiqueta))}</div></fieldset>`)}
    <fieldset class="factor"><legend><b>IS</b> · Severidad</legend><p class="ayuda">Si el accidente ocurre, ¿qué tan grave sería el daño?</p>
      <div class="opc-grupo">${cfg.severidad.map((v) => opc(`data-sev="${v.codigo}" data-eval="${pref}"`, String(est.s) === String(v.codigo), v.codigo, v.etiqueta, v.ejemplo))}</div></fieldset></div>`;
}

/** Aplica un clic a la evaluación. Devuelve true si cambió algo (hay que volver a pintar). */
export function clickEvaluador(ev, cfg, est, pref) {
  const g = ev.target.closest('[data-grid]');
  if (g && g.dataset.grid === pref) { est.p = g.dataset.p; est.s = g.dataset.s; return true; }
  const i = ev.target.closest('[data-ind]');
  if (i && i.dataset.eval === pref) { est.ind[i.dataset.ind] = Number(i.dataset.v); est.p = probDesdeIndices(cfg, est.ind); return true; }
  const v = ev.target.closest('[data-sev]');
  if (v && v.dataset.eval === pref) { est.s = v.dataset.sev; return true; }
  return false;
}

/** Resultado de la evaluación en lenguaje claro: nivel, cuenta y acción a tomar. */
export function resumenEval(cfg, est, vacio = 'Aún no completas la evaluación.') {
  const r = evaluar(cfg, est.p, est.s);
  if (cfg.tipo === 'suma') {
    const faltan = cfg.factores.filter((f) => est.ind?.[f.clave] === undefined).length + (est.s ? 0 : 1);
    if (!r) return html`<p class="suave">${faltan && faltan < cfg.factores.length + 1 ? `Faltan ${faltan} respuesta(s) para calcular el nivel.` : vacio}</p>`;
    const n = cfg.niveles.find((x) => x.clave === r.nivel_clave);
    return html`<div class="resultado-eval"><div style="font-size:1.1rem">${chipNivel(cfg, r.nivel_clave)} <span class="chico suave">${detalleEval(cfg, est.p, est.s, est.ind)} = <b>${r.numero}</b></span></div>
      ${n?.significativo !== undefined && n?.significativo !== null ? html`<div class="chico" style="margin-top:4px">Riesgo significativo: <b>${n.significativo ? 'SÍ' : 'NO'}</b></div>` : ''}
      ${n?.accion ? html`<div class="chico suave" style="margin-top:4px">${n.accion}</div>` : ''}</div>`;
  }
  if (!r) return html`<p class="suave">${vacio}</p>`;
  const pr = cfg.probabilidad.find((x) => String(x.codigo) === String(r.prob_codigo)); const sv = cfg.severidad.find((x) => String(x.codigo) === String(r.sev_codigo));
  return html`<div class="resultado-eval"><div style="font-size:1.05rem">${chipNivel(cfg, r.nivel_clave, r.numero)}</div><div class="chico suave" style="margin-top:6px">Probabilidad ${r.prob_codigo} — ${pr.etiqueta}<br>${etiquetasDe(cfg).severidad} ${r.sev_codigo} — ${sv.etiqueta}</div></div>`;
}

export const opciones = (lista, valor, vacio = null) => html`${vacio !== null ? html`<option value="">${vacio}</option>` : ''}${lista.map(([v, t]) => html`<option value="${v}" ${String(v) === String(valor ?? '') ? raw('selected') : raw('')}>${t}</option>`)}`;
export const catalogo = (tipo) => (state.boot?.catalogos || []).filter((c) => c.tipo === tipo && c.estado === 'aprobado');
export const usuariosOpc = (soloRol) => (state.boot?.usuarios || []).filter((u) => !soloRol || u.roles.includes(soloRol)).map((u) => [u.id, u.nombre]);
export const areaNombre = (id) => state.boot.areas.find((a) => a.id === id)?.nombre ?? '';

/** Reduce el tamaño de una foto antes de subirla (RNF-05). */
export async function comprimirImagen(file, max = 1280, calidad = 0.72) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', calidad));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

export function descargar(url) { window.location.href = `/api${url}`; }
export const sedeNombre = (id) => state.boot.sedes.find((s) => s.id === id)?.nombre ?? '';
export const titulo = (t) => { document.title = `${t} · IPERC UNAJ`; };
