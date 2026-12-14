import { state, get, post, put, html, pintar, raw, rol, fFecha, titulo, bind, modal, datosForm, mostrarErrores, enviando, toast, ROLES, aviso } from '../core.js';

// Quién es quién en la universidad y qué puede hacer cada integrante en el sistema
const FUNCIONES = [
  ['autoridad', 'Presidente y vicepresidencias de la Comisión Organizadora', 'Consulta todas las matrices, el plan de acción, los reportes y los indicadores; comenta y exporta. No edita ni aprueba. Forma parte del equipo evaluador.'],
  ['responsable_sst', 'Responsable de SST / Calidad', 'Elabora, revisa y aprueba las matrices; define la metodología, las áreas y los catálogos; gestiona el plan de acción y las inspecciones.'],
  ['jefe_area', 'Jefes de oficina o de laboratorio', 'Elaboran y editan las matrices de las áreas que dirigen, registran inspecciones y cierran las acciones que les asignan.'],
  ['comite', 'Miembros del Comité de SST (representantes del empleador y de los trabajadores)', 'Consultan todo, comentan las matrices y revisan la auditoría y los indicadores. No editan. Forman parte del equipo evaluador.'],
  ['usuario', 'Integrantes de la comunidad universitaria con cuenta', 'Reportan peligros e incidentes y siguen sus reportes. Ven las matrices vigentes mientras el Responsable de SST lo permita en Ajustes.'],
  ['admin', 'Administrador del sistema (TI)', 'Crea cuentas, asigna roles y hace respaldos. Es un rol técnico: no forma parte del equipo evaluador.'],
];

export async function render({ el, recargar }) {
  titulo('Usuarios');
  const lista = await get('/usuarios');
  const admin = rol('admin');
  pintar(el, html`<div class="fila entre"><h1>Usuarios</h1>${admin ? html`<button class="btn primario" data-act="nuevo">+ Nuevo usuario</button>` : ''}</div>
    ${admin ? '' : html`<p class="suave">Solo el administrador del sistema puede crear o modificar usuarios.</p>`}
    <details class="mas" style="margin-bottom:12px"><summary><b>¿Quién es quién y qué puede hacer cada integrante?</b></summary>
      <div class="tabla-wrap"><table class="apilar"><thead><tr><th>Rol en el sistema</th><th>Integrantes de la UNAJ</th><th>Qué puede hacer</th></tr></thead><tbody>
      ${FUNCIONES.map(([k, quien, que]) => html`<tr><td data-l="Rol"><b>${ROLES[k]}</b></td><td data-l="Integrantes">${quien}</td><td data-l="Puede">${que}</td></tr>`)}</tbody></table></div>
      <p class="suave chico">Una persona puede tener varios roles (por ejemplo, Jefe de laboratorio y Miembro del Comité). El «cargo» es el texto que sale en el equipo evaluador de la matriz.</p></details>
    <div class="tabla-wrap"><table class="apilar"><thead><tr><th>Nombre</th><th>Cargo</th><th>Correo</th><th>Roles</th><th>Áreas a cargo</th><th>Estado</th>${admin ? html`<th></th>` : ''}</tr></thead><tbody>
    ${lista.map((u) => html`<tr class="${u.activo ? '' : 'copiada'}"><td data-l="Nombre"><b>${u.nombre}</b></td><td data-l="Cargo">${u.cargo || '—'}</td><td data-l="Correo">${u.email}</td>
      <td data-l="Roles">${u.roles.map((r) => html`<span class="chip neutro" style="margin:1px">${ROLES[r] || r}</span>`)}</td><td data-l="Áreas">${u.areas_a_cargo.length ? u.areas_a_cargo.join(', ') : '—'}</td>
      <td data-l="Estado">${u.activo ? html`<span class="chip ok">Activo</span>` : html`<span class="chip neutro">Inactivo</span>`}</td>
      ${admin ? html`<td><button class="btn chico" data-act="editar" data-id="${u.id}">Editar</button></td>` : ''}</tr>`)}</tbody></table></div>`);
  bind(el, { nuevo: () => dialogo(null, recargar), editar: (b) => dialogo(lista.find((u) => String(u.id) === b.dataset.id), recargar) });
}

function dialogo(u, recargar) {
  const yo = u && u.id === state.boot.user.id;
  const md = modal({
    titulo: u ? `Editar a ${u.nombre}` : 'Nuevo usuario',
    cuerpo: html`<form id="f" autocomplete="off"><div class="campo"><label for="u-n">Nombre completo *</label><input id="u-n" name="nombre" maxlength="150" value="${u?.nombre ?? ''}"></div>
      <div class="campo"><label for="u-c">Cargo en la universidad</label><input id="u-c" name="cargo" maxlength="150" value="${u?.cargo ?? ''}" placeholder="Ej.: Presidente de la Comisión Organizadora"><div class="ayuda">Sale en el equipo evaluador de las matrices.</div></div>
      <div class="campo"><label for="u-e">Correo *</label><input id="u-e" name="email" type="email" maxlength="200" value="${u?.email ?? ''}"></div>
      ${u ? '' : html`<div class="campo"><label for="u-p">Contraseña inicial * (mín. 8 caracteres)</label><input id="u-p" name="password" type="text" autocomplete="off"><div class="ayuda">Entrégasela al usuario; podrá cambiarla en «Mi cuenta».</div></div>`}
      <div class="campo"><label>Roles *</label><div class="checks" style="flex-direction:column;align-items:flex-start">${Object.entries(ROLES).map(([k, t]) => html`<label><input type="checkbox" data-multi="1" name="roles" value="${k}" ${u?.roles.includes(k) ? raw('checked') : raw('')} ${yo && k === 'admin' ? raw('disabled') : raw('')}> ${t}</label>`)}</div>
        <div class="ayuda">Para dirigir una oficina o laboratorio, el usuario debe tener «Jefe de oficina o laboratorio» y luego asignarse como jefe en Áreas y procesos.</div></div>
      ${u && !yo ? html`<div class="campo"><label class="checks"><input type="checkbox" name="activo" ${u.activo ? raw('checked') : raw('')}> Usuario activo</label></div>` : ''}
      ${u ? html`<hr><div class="campo"><label for="u-np">Restablecer contraseña (opcional)</label><input id="u-np" name="nuevo_password" type="text" autocomplete="off" placeholder="Nueva contraseña"></div>` : ''}</form>`,
    pie: html`<button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="ok">Guardar</button>`,
  });
  md.el.querySelector('#ok').addEventListener('click', async (ev) => {
    const f = md.el.querySelector('#f'); const d = datosForm(f);
    const roles = d.roles || []; if (yo && !roles.includes('admin')) roles.push('admin');
    if (!d.nombre.trim() || !d.email.trim() || !roles.length) return mostrarErrores(md.cuerpo, aviso('Completa nombre, correo y al menos un rol.'));
    await enviando(ev.target, async () => {
      try {
        if (u) {
          await put(`/usuarios/${u.id}`, { nombre: d.nombre, email: d.email, cargo: d.cargo, roles, ...(yo ? {} : { activo: !!d.activo }) });
          if (d.nuevo_password) await post(`/usuarios/${u.id}/password`, { password: d.nuevo_password });
        } else await post('/usuarios', { nombre: d.nombre, email: d.email, cargo: d.cargo, password: d.password, roles });
        md.cerrar(); toast('Usuario guardado', 'ok'); recargar();
      } catch (e) { mostrarErrores(md.cuerpo, e); }
    });
  });
}
