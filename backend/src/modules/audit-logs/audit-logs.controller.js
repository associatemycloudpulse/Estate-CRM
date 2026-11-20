import { asyncHandler } from '../../utils/asyncHandler.js';
import * as auditLogs from './audit-logs.service.js';

/** GET /audit-logs: paginated audit trail (filtered by query). */
export const listAudit = asyncHandler(async (req, res) => {
  res.json(await auditLogs.listAuditLogs({ req, query: req.validated.query }));
});

/** GET /audit-logs/export: the filtered trail as a CSV download (needs audit:export; the export is audited). */
export const exportAudit = asyncHandler(async (req, res) => {
  const csv = await auditLogs.exportAuditLogs({ req, query: req.validated.query });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="audit-log.csv"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(`\uFEFF${csv}`);
});

/** GET /audit-logs/actions: distinct action names for the filter dropdown. */
export const auditActions = asyncHandler(async (req, res) => {
  res.json({ data: await auditLogs.listAuditActions({ req }) });
});
