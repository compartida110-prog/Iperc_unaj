import PDFDocument from 'pdfkit';
import { fmtFecha } from '../util.js';
import { exportarPdfUnaj } from './pdf_unaj.js';
import { formatoDe, cabeceraDatos, columnasExport, leyendaNiveles, nivelTexto, rutaLogo, textoSobre, ESTADO_ETIQUETA } from './comun.js';

const M = 28; // margen
export function exportarPdf(d, stream) {
  const { matriz: m, config: cfg, lineas, participantes } = d;
  const formato = formatoDe(cfg);
  if (formato === 'area') return exportarPdfUnaj(d, stream);
  const suma = true;
  // El formato con índices A–D, P, IS y RS tiene muchas columnas: se imprime en A3 horizontal.
  const doc = new PDFDocument({ size: suma ? 'A3' : 'A4', layout: 'landscape', margin: M, bufferPages: true, info: { Title: `${m.codigo} v${m.version}`, Author: d.institucion } });
  doc.pipe(stream);
  const W = doc.page.width - 2 * M;
  const base = columnasExport(cfg);
  const total = base.reduce((a, c) => a + c.w, 0);
  const COLS = base.map((c) => ({ ...c, w: (c.w * W) / total }));
  const bottom = doc.page.height - M - 18;
  const logo = rutaLogo();

  function encabezadoPagina(primera) {
    let y = M;
    if (logo) { try { doc.image(logo, M, y, { fit: [60, 44] }); } catch { /* logo ilegible: se omite */ } }
    const x0 = logo ? M + 70 : M;
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(12).text(d.institucion.toUpperCase(), x0, y, { width: W - (x0 - M) });
    doc.font('Helvetica-Bold').fontSize(10).text('MATRIZ DE IDENTIFICACIÓN DE PELIGROS, EVALUACIÓN DE RIESGOS Y MEDIDAS DE CONTROL (IPERC)', x0, y + 16, { width: W - (x0 - M) });
    doc.font('Helvetica').fontSize(8).fillColor('#444').text(`${m.codigo} · versión ${m.version} · ${ESTADO_ETIQUETA[m.estado] || m.estado}`, x0, y + 30, { width: W - (x0 - M) });
    y += 48;
    if (primera) {
      const datos = cabeceraDatos(d);
      const mitad = Math.ceil(datos.length / 2);
      const colW = W / 2;
      datos.forEach(([k, v], i) => {
        const cx = M + (i < mitad ? 0 : colW);
        const cy = y + (i % mitad) * 12;
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#222').text(`${k}:`, cx, cy, { width: 105, continued: false });
        doc.font('Helvetica').text(String(v ?? ''), cx + 105, cy, { width: colW - 110, lineBreak: false, ellipsis: true });
      });
      y += mitad * 12 + 6;
    }
    return y;
  }

  function filaCabecera(y) {
    let x = M;
    const h = 24;
    doc.font('Helvetica-Bold').fontSize(7);
    for (const c of COLS) {
      doc.rect(x, y, c.w, h).fillAndStroke('#1f3a5f', '#1f3a5f');
      doc.fillColor('#fff').text(c.t, x + 2, y + 3, { width: c.w - 4, align: 'center', height: h - 4 });
      x += c.w;
    }
    return y + h;
  }

  let y = encabezadoPagina(true);
  y = filaCabecera(y);

  lineas.forEach((l, i) => {
    const ini = nivelTexto(cfg, l.nivel_clave, l.nivel_numero);
    const res = nivelTexto(cfg, l.nivel_res_clave, l.nivel_res_numero);
    const celdas = COLS.map((c) => String(c.v(l, i) ?? ''));
    doc.font('Helvetica').fontSize(7);
    const alto = Math.max(20, ...COLS.map((c, ci) => doc.heightOfString(celdas[ci], { width: c.w - 4 }) + 6));
    if (y + alto > bottom) {
      doc.addPage();
      y = filaCabecera(encabezadoPagina(false));
    }
    let x = M;
    COLS.forEach((c, ci) => {
      const fondo = c.nivel === 'ini' ? ini.color : c.nivel === 'res' ? res.color : null;
      if (fondo) doc.rect(x, y, c.w, alto).fillAndStroke(fondo, '#888');
      else doc.rect(x, y, c.w, alto).stroke('#888');
      doc.fillColor(fondo ? textoSobre(fondo) : '#111').font(fondo ? 'Helvetica-Bold' : 'Helvetica').fontSize(7)
        .text(celdas[ci], x + 2, y + 3, { width: c.w - 4, align: c.al === 'c' ? 'center' : 'left' });
      x += c.w;
    });
    y += alto;
  });

  // Leyenda de niveles y acciones (formato con acción por nivel)
  const leyenda = leyendaNiveles(cfg);
  if (leyenda.length) {
    if (y + 20 + leyenda.length * 11 > bottom) { doc.addPage(); y = encabezadoPagina(false); }
    y += 10;
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Nivel de riesgo y acciones a tomar', M, y);
    y += 11;
    for (const n of leyenda) {
      doc.rect(M, y, 70, 10).fillAndStroke(n.color, '#888');
      doc.fillColor(textoSobre(n.color)).font('Helvetica-Bold').fontSize(7).text(`${n.etiqueta.toUpperCase()}${n.min != null ? ` (${n.min}+)` : ''}`, M + 2, y + 2, { width: 66, lineBreak: false });
      doc.fillColor('#111').font('Helvetica').fontSize(7.5).text(`${n.significativo ? 'RS: SÍ · ' : n.significativo === false ? 'RS: NO · ' : ''}${n.accion}`, M + 76, y + 1, { width: W - 76, lineBreak: false, ellipsis: true });
      y += 11;
    }
  }

  // Justificaciones
  const justificadas = lineas.map((l, i) => ({ n: i + 1, l })).filter((x) => x.l.justificacion);
  if (justificadas.length) {
    if (y + 40 > bottom) { doc.addPage(); y = encabezadoPagina(false); }
    y += 10;
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Justificaciones registradas', M, y);
    y += 11;
    for (const { n, l } of justificadas) {
      doc.font('Helvetica').fontSize(7.5);
      const txt = `Fila ${n}: ${l.justificacion}`;
      const h = doc.heightOfString(txt, { width: W }) + 2;
      if (y + h > bottom) { doc.addPage(); y = encabezadoPagina(false); }
      doc.text(txt, M, y, { width: W });
      y += h;
    }
  }

  // Participantes y firmas
  if (y + 110 > bottom) { doc.addPage(); y = encabezadoPagina(false); }
  y += 12;
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Participantes en la identificación de peligros y evaluación de riesgos', M, y);
  y += 11;
  doc.font('Helvetica').fontSize(7.5);
  const etiquetaTipo = { autoridad: 'Autoridad', responsable_sst: 'Responsable de SST', comite: 'Comité de SST', jefe: 'Jefe de oficina o laboratorio', trabajador: 'Empleado', otro: 'Otro' };
  if (!participantes.length) { doc.text('Sin participantes registrados.', M, y); y += 11; }
  for (const p of participantes) {
    if (y + 10 > bottom) { doc.addPage(); y = encabezadoPagina(false); }
    doc.text(`• ${p.nombre}${p.cargo ? ` — ${p.cargo}` : ''} (${etiquetaTipo[p.tipo] || p.tipo})`, M, y, { width: W });
    y += 10;
  }
  if (y + 60 > bottom) { doc.addPage(); y = encabezadoPagina(false); }
  y += 30;
  const bloques = [['Elaborado por', m.elaborado_nombre], ['Revisado por', m.revisado_nombre], ['Aprobado por', m.aprobado_nombre]];
  const bw = (W - 40) / 3;
  bloques.forEach(([t, nombre], i) => {
    const x = M + i * (bw + 20);
    doc.moveTo(x, y).lineTo(x + bw, y).stroke('#555');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text(t, x, y + 3, { width: bw, align: 'center' });
    doc.font('Helvetica').fontSize(8).text(nombre || '', x, y + 14, { width: bw, align: 'center' });
  });

  // Pie con numeración
  const rango = doc.bufferedPageRange();
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    doc.page.margins.bottom = 0; // el pie va dentro del margen inferior: sin esto pdfkit agrega una página en blanco
    doc.font('Helvetica').fontSize(7).fillColor('#666')
      .text(`${d.sigla} · ${m.codigo} v${m.version} · Generado el ${fmtFecha(new Date().toISOString())} · Página ${i + 1} de ${rango.count}`, M, doc.page.height - M - 6, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
}
