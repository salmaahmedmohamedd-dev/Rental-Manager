const PDFDocument = require('pdfkit');

const money = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const INK = '#3b2a22';
const TERRA = '#bf5530';

function toBuffer(draw) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'Property Rental Manager report' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc);
    doc.end();
  });
}

function header(doc, title, subtitle) {
  doc.fillColor(TERRA).fontSize(20).font('Helvetica-Bold').text(title.toUpperCase());
  doc.fillColor(INK).fontSize(10).font('Helvetica').text(subtitle);
  doc.text(`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  doc.moveDown();
}

function table(doc, columns, rows, totalsRow) {
  const left = doc.page.margins.left;
  const drawRow = (cells, bold) => {
    if (doc.y > doc.page.height - 80) doc.addPage();
    const y = doc.y;
    let x = left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(INK);
    columns.forEach((col, i) => {
      doc.text(String(cells[i] ?? ''), x, y, { width: col.width - 6, align: col.align || 'left' });
      x += col.width;
    });
    doc.x = left;
    doc.moveDown(0.6);
  };
  drawRow(columns.map((c) => c.label.toUpperCase()), true);
  doc.moveTo(left, doc.y).lineTo(left + columns.reduce((s, c) => s + c.width, 0), doc.y).strokeColor(INK).stroke();
  doc.moveDown(0.3);
  if (rows.length === 0) drawRow(['No data for this selection.'], false);
  rows.forEach((row) => drawRow(columns.map((c) => c.value(row)), false));
  if (totalsRow) drawRow(columns.map((c) => c.value(totalsRow)), true);
  doc.moveDown();
}

function section(doc, title) {
  doc.x = doc.page.margins.left;
  doc.fillColor(TERRA).font('Helvetica-Bold').fontSize(12).text(title.toUpperCase());
  doc.moveDown(0.4);
}

function rentPdf(report) {
  return toBuffer((doc) => {
    header(doc, 'Rent collection report', `Month: ${report.month}`);
    section(doc, 'Per property');
    table(doc, [
      { label: 'Property', width: 175, value: (r) => r.propertyName },
      { label: 'Expected', width: 85, align: 'right', value: (r) => money(r.expected) },
      { label: 'Collected', width: 85, align: 'right', value: (r) => money(r.collected) },
      { label: 'Outstanding', width: 85, align: 'right', value: (r) => money(r.outstanding) },
      { label: 'Overdue', width: 85, align: 'right', value: (r) => money(r.overdue) }
    ], report.properties, { propertyName: 'Total', ...report.totals });
    section(doc, 'Tenants with overdue rent');
    table(doc, [
      { label: 'Tenant', width: 130, value: (r) => r.tenantName },
      { label: 'Property / unit', width: 140, value: (r) => `${r.propertyName} · ${r.unitNumber}` },
      { label: 'Month', width: 70, value: (r) => r.period },
      { label: 'Days late', width: 70, align: 'right', value: (r) => r.daysLate },
      { label: 'Outstanding', width: 105, align: 'right', value: (r) => money(r.outstanding) }
    ], report.overdueTenants);
  });
}

function maintenancePdf(report) {
  return toBuffer((doc) => {
    header(doc, 'Maintenance report', `Requests created from ${report.from} to ${report.to}`);
    section(doc, 'Per property');
    table(doc, [
      { label: 'Property', width: 135, value: (r) => r.propertyName },
      { label: 'Open', width: 55, align: 'right', value: (r) => r.open },
      { label: 'In progress', width: 70, align: 'right', value: (r) => r.inProgress },
      { label: 'Resolved', width: 60, align: 'right', value: (r) => r.resolved },
      { label: 'Closed', width: 55, align: 'right', value: (r) => r.closed },
      { label: 'Total', width: 50, align: 'right', value: (r) => r.total },
      { label: 'Cost', width: 90, align: 'right', value: (r) => money(r.totalCost) }
    ], report.properties, { propertyName: 'Total', ...report.totals });
    section(doc, 'Requests');
    table(doc, [
      { label: 'Created', width: 70, value: (r) => new Date(r.createdAt).toISOString().slice(0, 10) },
      { label: 'Property / unit', width: 120, value: (r) => `${r.property.name} · ${r.unit.unitNumber}` },
      { label: 'Category', width: 70, value: (r) => r.category },
      { label: 'Priority', width: 55, value: (r) => r.priority },
      { label: 'Status', width: 70, value: (r) => r.status },
      { label: 'Cost', width: 130, align: 'right', value: (r) => (r.cost === null ? '-' : money(r.cost)) }
    ], report.requests);
  });
}

module.exports = { rentPdf, maintenancePdf };
