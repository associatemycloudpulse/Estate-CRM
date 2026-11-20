import { asyncHandler } from '../../utils/asyncHandler.js';
import { campaignPerformance } from '../campaigns/campaigns.service.js';
import { getInsights } from './insights.service.js';
import { getConversionReport } from './conversion-report.service.js';
import { getEstateReport } from './estate-report.service.js';
import { getLeadsReport, listReportLeads } from './leads-report.service.js';
import { getMarketingReport } from './marketing-report.service.js';
import { buildContext } from './report-base.js';
import { buildExport } from './report-export.service.js';
import { getTeamReport } from './team-report.service.js';
import * as reports from './reports.service.js';

/** GET /reports/summary: lead totals and breakdowns for the chosen date range. */
export const summary = asyncHandler(async (req, res) => {
  res.json({ data: await reports.getSummary({ req, query: req.validated.query }) });
});

/** GET /reports/agents: per-agent performance; `?format=csv` downloads it as a CSV file. */
export const agents = asyncHandler(async (req, res) => {
  const result = await reports.getAgentPerformance({ req, query: req.validated.query });
  if (req.validated.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="agent-performance.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(`﻿${reports.agentsToCsv(result.agents)}`);
    return;
  }
  res.json({ data: result });
});

/** GET /reports/insights: revenue over time, follow-up activity, target achievement and leads by location. */
export const insights = asyncHandler(async (req, res) => {
  res.json({ data: await getInsights({ req, query: req.validated.query }) });
});

/** GET /reports/campaigns: results of the campaigns that started in the period, with the revenue they led to. */
export const campaigns = asyncHandler(async (req, res) => {
  res.json({ data: await campaignPerformance({ req, from: req.validated.query.from, to: req.validated.query.to }) });
});

/* ------------------------------------------------------------------ Reports hub */

const hub = (build) =>
  asyncHandler(async (req, res) => {
    res.json({ data: await build(await buildContext({ req, query: req.validated.query })) });
  });

/** GET /reports/leads: totals, new leads, breakdowns by source, stage, priority, city, locality and project, unassigned and lost. */
export const leadsReport = hub(getLeadsReport);
/** GET /reports/leads/list: the lead records behind the numbers, paginated. */
export const leadsReportList = asyncHandler(async (req, res) => {
  res.json(await listReportLeads(await buildContext({ req, query: req.validated.query })));
});
/** GET /reports/team: agent and team performance. */
export const teamReport = hub(getTeamReport);
/** GET /reports/estate: projects, inventory, bookings and payments. */
export const estateReport = hub(getEstateReport);
/** GET /reports/marketing: source and campaign results (no invented spend or revenue). */
export const marketingReport = hub(getMarketingReport);
/** GET /reports/conversion: stage-by-stage conversion and drop-off. */
export const conversionReport = hub(getConversionReport);

/** GET /reports/export?report=&format=csv|xlsx|pdf: the same data and filters as the screen, as a file. */
export const exportReport = asyncHandler(async (req, res) => {
  const { report, format } = req.validated.query;
  const ctx = await buildContext({ req, query: { ...req.validated.query, compare: 'false' } });
  const file = await buildExport(ctx, { kind: report, format });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(file.buffer);
});
