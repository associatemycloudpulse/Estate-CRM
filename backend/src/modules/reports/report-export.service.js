// Report exports (CSV, XLSX, PDF). An export is built by the SAME functions as the on-screen report, with the same
// period, filters and permissions, so it can only contain what the caller could already see. Sections a role may not
// view are absent (never blank-filled). Every export is written to the audit log.
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { toCsv } from '../../utils/csv.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { Project } from '../projects/project.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';
import { conversionTables, getConversionReport } from './conversion-report.service.js';
import { estateTables, getEstateReport } from './estate-report.service.js';
import { getLeadsReport, leadsTables } from './leads-report.service.js';
import { allCampaignRows, getMarketingReport, marketingTables } from './marketing-report.service.js';
import { getTeamReport, teamTables } from './team-report.service.js';

const TITLES = { leads: 'Lead report', team: 'Agent and team report', estate: 'Real estate report', marketing: 'Marketing report', conversion: 'Conversion report' };
export const EXPORT_TYPES = {
  csv: { contentType: 'text/csv; charset=utf-8', ext: 'csv' },
  xlsx: { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  pdf: { contentType: 'application/pdf', ext: 'pdf' },
};

/** A calendar date in the company's time zone (the period boundaries are local midnights, not UTC). */
const dayIn = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));

/** Human-readable names for the filters that were applied, so the file says exactly what it covers. */
async function filterLines(ctx) {
  const { f, req } = ctx;
  const [owner, team, project, source] = await Promise.all([
    f.ownerId ? User.findOne({ _id: f.ownerId, companyId: req.companyId }).select('name').lean() : null,
    f.teamId ? Team.findOne({ _id: f.teamId, companyId: req.companyId }).select('name').lean() : null,
    f.projectId ? Project.findOne({ _id: f.projectId, companyId: req.companyId }).select('name').lean() : null,
    f.sourceId ? LeadSource.findOne({ _id: f.sourceId, companyId: req.companyId }).select('name').lean() : null,
  ]);
  return [
    ['Agent', owner?.name ?? (f.ownerId ? 'Unknown' : 'All')],
    ['Team', team?.name ?? (f.teamId ? 'Unknown' : 'All')],
    ['Project', project?.name ?? (f.projectId ? 'Unknown' : 'All')],
    ['Source', source?.name ?? (f.sourceId ? 'Unknown' : 'All')],
    ['Campaign', f.campaign ?? 'All'],
  ];
}

async function tablesFor(ctx, kind) {
  if (kind === 'leads') return leadsTables(await getLeadsReport(ctx));
  if (kind === 'team') return teamTables(await getTeamReport(ctx));
  if (kind === 'estate') return estateTables(await getEstateReport(ctx));
  if (kind === 'conversion') return conversionTables(await getConversionReport(ctx));
  const report = await getMarketingReport(ctx);
  return marketingTables(report, { allCampaigns: await allCampaignRows(ctx) });
}

function toCsvFile(meta, tables) {
  const blocks = [toCsv(meta.map(([k, v]) => [k, v]))];
  for (const t of tables) blocks.push(toCsv([[t.title], t.columns, ...t.rows]));
  return Buffer.from(`﻿${blocks.join('\r\n')}`, 'utf8');
}

async function toXlsxFile(meta, tables, title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Estate CRM';
  wb.created = new Date();
  const info = wb.addWorksheet('About');
  info.addRow([title]).font = { bold: true, size: 14 };
  for (const [k, v] of meta) info.addRow([k, v]);
  info.getColumn(1).width = 22;
  info.getColumn(2).width = 48;
  const used = new Set(['About']);
  for (const t of tables) {
    let name = t.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    for (let i = 2; used.has(name); i += 1) name = `${name.slice(0, 28)} ${i}`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    const head = ws.addRow(t.columns);
    head.font = { bold: true };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDEEAF6' } };
    for (const r of t.rows) ws.addRow(r.map((c) => (typeof c === 'string' && /^[=+\-@]/.test(c) ? `'${c}` : c))); // text starting with = + - @ is not a formula
    ws.columns.forEach((col, i) => {
      const longest = Math.max(String(t.columns[i] ?? '').length, ...t.rows.map((r) => String(r[i] ?? '').length));
      col.width = Math.min(Math.max(longest + 2, 10), 40);
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function toPdfFile(meta, tables, title) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, info: { Title: title, Producer: 'Estate CRM' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const width = doc.page.width - 72;
    doc.font('Helvetica-Bold').fontSize(16).text(title);
    doc.font('Helvetica').fontSize(8).fillColor('#444444');
    for (const [k, v] of meta) doc.text(`${k}: ${v}`);
    doc.fillColor('#000000').moveDown();

    for (const t of tables) {
      if (doc.y > doc.page.height - 110) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(10).text(t.title);
      doc.moveDown(0.3);
      const colW = width / t.columns.length;
      const fontSize = t.columns.length > 10 ? 6 : t.columns.length > 6 ? 7 : 8;
      const line = (cells, bold) => {
        if (doc.y > doc.page.height - 60) doc.addPage();
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
        cells.forEach((c, i) => doc.text(String(c ?? ''), 36 + i * colW, y, { width: colW - 4, height: fontSize + 3, ellipsis: true, lineBreak: false }));
        doc.y = y + fontSize + 5;
      };
      line(t.columns, true);
      doc.moveTo(36, doc.y - 2).lineTo(36 + width, doc.y - 2).strokeColor('#999999').lineWidth(0.5).stroke();
      for (const r of t.rows) line(r, false);
      if (!t.rows.length) {
        doc.font('Helvetica-Oblique').fontSize(8).text('No data for this selection.', 36, doc.y);
      }
      doc.moveDown(1);
    }
    doc.end();
  });
}

export async function buildExport(ctx, { kind, format }) {
  const [company, filters, tables] = await Promise.all([Company.findById(ctx.req.companyId).select('name').lean(), filterLines(ctx), tablesFor(ctx, kind)]);
  const title = TITLES[kind];
  const first = dayIn(ctx.period.from, ctx.tz);
  const last = dayIn(new Date(ctx.period.to.getTime() - 1), ctx.tz);
  const meta = [
    ['Company', company?.name ?? ''],
    ['Report', title],
    ['Period', `${ctx.period.label}: ${first} to ${last}`],
    ...filters,
    ['Generated by', ctx.req.user.name],
    ['Generated at', new Date().toISOString()],
  ];
  let buffer;
  if (format === 'csv') buffer = toCsvFile(meta, tables);
  else if (format === 'xlsx') buffer = await toXlsxFile(meta, tables, title);
  else buffer = await toPdfFile(meta, tables, title);

  await writeAudit({
    req: ctx.req,
    action: 'report.export',
    entityType: 'Report',
    entityId: kind,
    summary: `Exported ${title} as ${format.toUpperCase()}`,
    meta: { kind, format, period: ctx.period.period, from: first, to: last, filters: ctx.f }, // names only, no data
  });

  return { buffer, contentType: EXPORT_TYPES[format].contentType, filename: `${kind}-report-${first}-to-${last}.${EXPORT_TYPES[format].ext}` };
}
