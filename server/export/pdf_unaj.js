// PDF con la estructura de la formato por área (A3 horizontal):
// recuadro de registro (código, versión, fecha, proceso), responsable de SST, equipo evaluador, leyenda de jerarquía y tabla con
// ÁREA · Actividad · Tarea · Puesto · Máquinas · Peligros · Riesgos · Evaluación · Jerarquía de control · Reevaluación · Acción de mejora · Responsable.
import PDFDocument from 'pdfkit';
import { fmtFecha } from '../util.js';
import { columnasUnaj, claveFusion, rachas, encabezadoUnaj, registroUnaj, leyendaEscalas, LEYENDA_JERARQUIA, nivelTexto, rutaLogo, textoSobre, ESTADO_ETIQUETA } from './comun.js';

const M = 28;
const NAVY = '#1f3a5f';
const CLARO = '#b9d8ea';
const FS = 6.6;

export function exportarPdfUnaj(d, stream) {
  const { matriz: m, config: cfg, lineas } = d;
  const doc = new PDFDocument({ size: 'A3', layout: 'landscape', margin: M, bufferPages: true, info: { Title: `${m.codigo} v${m.version}`, Author: d.institucion } });
  doc.pipe(stream);
  const W = doc.page.width - 2 * M;
  const base = columnasUnaj(cfg, m);
  const total = base.reduce((a, c) => a + c.w, 0);
  const COLS = base.map((c) => ({ ...c, w: (c.w * W) / total }));
  const bottom = doc.page.height - M - 18;
  const logo = rutaLogo();
  const { izq, equipo } = encabezadoUnaj(d);
  const reg = registroUnaj(d);

  // ---------- Encabezado ----------
  function titulo() {
    // Recuadro de registro: [logo o institución] | título del sistema de gestión | código, versión y fecha
    const y = M; const h = 56; const wL = 110; const wR = 190; const wC = W - wL - wR;
    doc.lineWidth(0.8).rect(M, y, wL, h).stroke('#111');
    doc.rect(M + wL, y, wC, h).stroke('#111');
    doc.rect(M + wL + wC, y, wR, h).stroke('#111');
    if (logo) { try { doc.image(logo, M + 6, y + 6, { fit: [wL - 12, h - 12], align: 'center', valign: 'center' }); } catch { /* logo ilegible: se omite */ } }
    else doc.fillColor('#111').font('Helvetica-Bold').fontSize(7.5).text(d.institucion.toUpperCase(), M + 4, y + h / 2 - 12, { width: wL - 8, align: 'center' });
    const t = reg.titulo;
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(11.5).text(t[0], M + wL, y + 5, { width: wC, align: 'center', lineBreak: false });
    doc.fontSize(9).text(t[1], M + wL, y + 20, { width: wC, align: 'center', lineBreak: false });
    doc.fontSize(8.5).text(t[2], M + wL, y + 32, { width: wC, align: 'center', lineBreak: false });
    doc.fontSize(8).text(t[3], M + wL + 2, y + 43, { width: wC - 4, align: 'center', lineBreak: false, ellipsis: true });
    const xr = M + wL + wC;
    doc.moveTo(xr, y + h / 3).lineTo(xr + wR, y + h / 3).stroke('#111');
    doc.moveTo(xr, y + (2 * h) / 3).lineTo(xr + wR, y + (2 * h) / 3).stroke('#111');
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(8.5).text(`Código: ${reg.codigo}`, xr + 4, y + 5, { width: wR - 8, align: 'center', lineBreak: false, ellipsis: true });
    doc.text(`Versión: ${reg.version}`, xr + 4, y + h / 3 + 5, { width: wR - 8, align: 'center', lineBreak: false });
    doc.text(`Fecha: ${reg.fecha}`, xr + 4, y + (2 * h) / 3 + 5, { width: wR - 8, align: 'center', lineBreak: false });
    doc.lineWidth(1);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111').text('PROCESO :', M, y + h + 8, { continued: true, lineBreak: false });
    doc.font('Helvetica').text(` ${reg.proceso.toUpperCase()}`, { lineBreak: false });
    return y + h + 24;
  }
  function bloqueDatos(y) {
    // Izquierda: datos de la matriz · centro: equipo evaluador · derecha: leyenda de la jerarquía
    const wA = W * 0.42; const xB = M + W * 0.44; const wB = W * 0.31; const xC = M + W * 0.77; const wC = W * 0.23;
    izq.forEach(([k, v], i) => {
      const cy = y + i * 11.5;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text(`${k}:`, M, cy, { width: 105, lineBreak: false });
      doc.font('Helvetica').text(String(v ?? ''), M + 108, cy, { width: wA - 110, lineBreak: false, ellipsis: true });
    });
    // Equipo evaluador
    const lineasEq = equipo.length ? equipo : ['(sin participantes registrados)'];
    const hB = 14 + lineasEq.length * 12;
    doc.rect(xB, y, wB, hB).stroke('#555');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Equipo Evaluador:', xB + 4, y + 3, { width: wB - 8, lineBreak: false });
    lineasEq.forEach((t, i) => {
      doc.rect(xB, y + 14 + i * 12 - 2, wB, 12).stroke('#999');
      doc.font('Helvetica').fontSize(7.5).text(t, xB + 4, y + 14 + i * 12, { width: wB - 8, lineBreak: false, ellipsis: true });
    });
    // Leyenda numerada
    LEYENDA_JERARQUIA.forEach(([n, t], i) => {
      const cy = y + i * 13;
      doc.rect(xC, cy, 16, 13).stroke('#555');
      doc.rect(xC + 16, cy, wC - 16, 13).stroke('#555');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111').text(n, xC, cy + 3, { width: 16, align: 'center', lineBreak: false });
      doc.font('Helvetica').fontSize(7.5).text(t, xC + 20, cy + 3, { width: wC - 22, lineBreak: false, ellipsis: true });
    });
    return y + Math.max(izq.length * 11.5, hB, LEYENDA_JERARQUIA.length * 13) + 10;
  }

  // ---------- Encabezado de la tabla (dos niveles) ----------
  const claro = (c) => !!c.grupo || c.k === 'pel' || c.k === 'rie' || c.k === 'pue' || c.k === 'maq';
  function cabeceraTabla(y) {
    const h1 = 15; const h2 = 36;
    let x = M;
    let i = 0;
    while (i < COLS.length) {
      const c = COLS[i];
      if (!c.grupo) {
        doc.rect(x, y, c.w, h1 + h2).fillAndStroke(claro(c) ? CLARO : NAVY, '#fff');
        doc.fillColor(claro(c) ? '#111' : '#fff').font('Helvetica-Bold').fontSize(7.2).text(c.t, x + 2, y + (h1 + h2) / 2 - 4, { width: c.w - 4, align: 'center' });
        x += c.w; i++;
      } else {
        let j = i; let ancho = 0;
        while (j < COLS.length && COLS[j].grupo === c.grupo) { ancho += COLS[j].w; j++; }
        doc.rect(x, y, ancho, h1).fillAndStroke(NAVY, '#fff');
        doc.fillColor('#fff').font('Helvetica-Bold').fontSize(7.6).text(c.grupo, x + 2, y + 4, { width: ancho - 4, align: 'center', lineBreak: false });
        let xx = x;
        for (let k = i; k < j; k++) {
          doc.rect(xx, y + h1, COLS[k].w, h2).fillAndStroke(CLARO, '#fff');
          doc.fillColor('#111').font('Helvetica-Bold').fontSize(6.6).text(COLS[k].t, xx + 1.5, y + h1 + 4, { width: COLS[k].w - 3, align: 'center' });
          xx += COLS[k].w;
        }
        x += ancho; i = j;
      }
    }
    return y + h1 + h2;
  }

  // ---------- Alturas de fila y fusiones ----------
  doc.font('Helvetica').fontSize(FS);
  const fusiones = COLS.filter((c) => c.fusion);
  const rach = Object.fromEntries(fusiones.map((c) => [c.fusion, rachas(lineas, claveFusion[c.fusion])]));
  const inicio = Object.fromEntries(fusiones.map((c) => {
    const arr = []; let ini = 0;
    rach[c.fusion].forEach((n, i) => { if (n > 0) ini = i; arr[i] = ini; });
    return [c.fusion, arr];
  }));
  const texto = lineas.map((l) => COLS.map((c) => String(c.v(l) ?? '')));
  const alto = lineas.map((l, i) => Math.max(24, ...COLS.map((c, ci) => (c.fusion ? 0 : doc.heightOfString(texto[i][ci], { width: c.w - 4 }) + 7))));
  // las celdas fusionadas de texto (Actividad, Tarea) deben caber en la suma de sus filas
  for (const c of fusiones.filter((x) => x.fusion !== 'area')) {
    const ci = COLS.indexOf(c);
    rach[c.fusion].forEach((n, i) => {
      if (!n) return;
      const necesario = doc.heightOfString(texto[i][ci], { width: c.w - 4 }) + 7;
      const suma = alto.slice(i, i + n).reduce((a, b) => a + b, 0);
      if (suma < necesario) alto[i + n - 1] += necesario - suma;
    });
  }

  // ---------- Paginación ----------
  const paginas = []; // cada página: { filas: [índices], y0 (arriba de la primera fila) }
  let actual = null; let yAcum = 0;
  // primera página: se mide el encabezado dibujándolo
  let y = titulo();
  y = bloqueDatos(y);
  y = cabeceraTabla(y);
  let yFila = y;
  actual = { filas: [], y0: yFila };
  paginas.push(actual);
  yAcum = yFila;
  lineas.forEach((l, i) => {
    if (yAcum + alto[i] > bottom && actual.filas.length) {
      doc.addPage();
      const yy = cabeceraTabla(titulo());
      actual = { filas: [], y0: yy };
      paginas.push(actual);
      yAcum = yy;
    }
    actual.filas.push({ i, y: yAcum });
    yAcum += alto[i];
  });
  const yFinTabla = yAcum;

  // ---------- Dibujo de filas ----------
  paginas.forEach((pg, pi) => {
    doc.switchToPage(pi);
    for (const { i, y: yy } of pg.filas) {
      const l = lineas[i];
      const ini = nivelTexto(cfg, l.nivel_clave, l.nivel_numero);
      const res = nivelTexto(cfg, l.nivel_res_clave, l.nivel_res_numero);
      let x = M;
      COLS.forEach((c, ci) => {
        if (!c.fusion) {
          const fondo = c.nivel === 'ini' ? ini.color : c.nivel === 'res' ? res.color : null;
          if (fondo && texto[i][ci] !== '') doc.rect(x, yy, c.w, alto[i]).fillAndStroke(fondo, '#777');
          else doc.rect(x, yy, c.w, alto[i]).stroke('#777');
          doc.fillColor(fondo && texto[i][ci] !== '' ? textoSobre(fondo) : '#111').font(fondo ? 'Helvetica-Bold' : 'Helvetica').fontSize(fondo ? (c.k === 'tr' || c.k === 'trr' ? 6.4 : 8) : FS)
            .text(texto[i][ci], x + 2, fondo ? yy + alto[i] / 2 - 4 : yy + 3, { width: c.w - 4, align: c.al === 'c' ? 'center' : 'left' });
        }
        x += c.w;
      });
    }
    // celdas fusionadas: un segmento por (columna, tramo de filas de esta página)
    for (const c of fusiones) {
      const ci = COLS.indexOf(c);
      const x = M + COLS.slice(0, ci).reduce((a, b) => a + b.w, 0);
      let k = 0;
      while (k < pg.filas.length) {
        const ini = inicio[c.fusion][pg.filas[k].i];
        let k2 = k;
        while (k2 + 1 < pg.filas.length && inicio[c.fusion][pg.filas[k2 + 1].i] === ini) k2++;
        const yTop = pg.filas[k].y;
        const h = pg.filas[k2].y + alto[pg.filas[k2].i] - yTop;
        doc.rect(x, yTop, c.w, h).stroke('#777');
        const t = texto[ini][ci];
        if (t) {
          doc.fillColor('#111').font(c.fusion === 'area' ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.fusion === 'area' ? 7.2 : FS);
          if (c.fusion === 'area' && h > 60) {
            // texto vertical, como en la plantilla
            const wt = h - 8; const th = doc.heightOfString(t, { width: wt });
            doc.save(); doc.translate(x + c.w / 2, yTop + h / 2).rotate(-90);
            doc.text(t, -wt / 2, -th / 2, { width: wt, align: 'center' });
            doc.restore();
          } else {
            doc.text(t, x + 2, yTop + 3, { width: c.w - 4, height: h - 4, align: c.al === 'c' ? 'center' : 'left', ellipsis: true });
          }
        }
        k = k2 + 1;
      }
    }
  });
  doc.switchToPage(paginas.length - 1);
  y = yFinTabla;

  // ---------- Pie de la tabla: escalas, niveles, justificaciones y firmas ----------
  const nuevaPagina = () => { doc.addPage(); return titulo(); };
  const asegurar = (alturaNecesaria) => { if (y + alturaNecesaria > bottom) y = nuevaPagina(); };

  const esc = leyendaEscalas(cfg);
  asegurar(50);
  y += 10;
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Probabilidad (P):', M, y, { width: 90, lineBreak: false });
  doc.font('Helvetica').text(esc.p.join('   ·   '), M + 92, y, { width: W - 92, lineBreak: false, ellipsis: true });
  y += 11;
  doc.font('Helvetica-Bold').text('Severidad (S):', M, y, { width: 90, lineBreak: false });
  doc.font('Helvetica').text(esc.s.join('   ·   '), M + 92, y, { width: W - 92, lineBreak: false, ellipsis: true });
  y += 13;
  doc.font('Helvetica-Bold').text('Clasificación de riesgo:', M, y, { width: 105, lineBreak: false });
  let xl = M + 108;
  for (const n of [...cfg.niveles].sort((a, b) => (b.orden ?? 0) - (a.orden ?? 0))) {
    const txt = `${n.etiqueta}${n.min != null ? ` (desde ${n.min})` : ''}`;
    doc.rect(xl, y - 1, 11, 10).fillAndStroke(n.color, '#777');
    doc.fillColor('#111').font('Helvetica').text(txt, xl + 15, y, { width: 90, lineBreak: false });
    xl += 110;
  }
  if (cfg.tipo === 'matriz') {
    doc.fillColor('#444').font('Helvetica').fontSize(7.5).text('El número es la prioridad de la matriz 5×5: 1 = más urgente, 25 = menos urgente.', xl + 10, y, { width: W - (xl - M) - 10, lineBreak: false, ellipsis: true });
  }
  y += 14;

  const justificadas = lineas.map((l, i) => ({ n: i + 1, l })).filter((x) => x.l.justificacion);
  if (justificadas.length) {
    asegurar(40);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Justificaciones registradas', M, y);
    y += 11;
    for (const { n, l } of justificadas) {
      doc.font('Helvetica').fontSize(7.5);
      const txt = `Fila ${n} (${l.actividad_texto} – ${l.peligro_texto}): ${l.justificacion}`;
      const h = doc.heightOfString(txt, { width: W }) + 2;
      asegurar(h);
      doc.fillColor('#111').text(txt, M, y, { width: W });
      y += h;
    }
    y += 4;
  }

  asegurar(70);
  y += 28;
  const bloques = [['Elaborado por', m.elaborado_nombre], ['Revisado por', m.revisado_nombre], ['Aprobado por', m.aprobado_nombre]];
  const bw = (W - 40) / 3;
  bloques.forEach(([t, nombre], i) => {
    const x = M + i * (bw + 20);
    doc.moveTo(x, y).lineTo(x + bw, y).stroke('#555');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text(t, x, y + 3, { width: bw, align: 'center' });
    doc.font('Helvetica').fontSize(8).text(nombre || '', x, y + 14, { width: bw, align: 'center' });
  });

  const rango = doc.bufferedPageRange();
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    doc.page.margins.bottom = 0; // el pie va dentro del margen inferior: sin esto pdfkit agrega una página en blanco
    doc.font('Helvetica').fontSize(7).fillColor('#666')
      .text(`${d.sigla} · ${m.codigo} v${m.version} · Generado el ${fmtFecha(new Date())} · Página ${i + 1} de ${rango.count}`, M, doc.page.height - M - 6, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
}
