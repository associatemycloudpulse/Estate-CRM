import { asyncHandler } from '../../utils/asyncHandler.js';
import * as dashboard from './dashboard.service.js';
import * as stats from './dashboard-stats.service.js';
import * as sections from './dashboard-sections.service.js';

/** GET /dashboard: headline metrics, stage/source breakdowns, trend, recent leads, upcoming follow-ups. */
/** GET /dashboard/overview: executive dashboard for a period with filters and previous-period comparison. */
export const getOverview = asyncHandler(async (req, res) => {
  res.json({ data: await stats.getOverview({ req, query: req.validated.query }) });
});

/** GET /dashboard/sections: recent activity, follow-ups, leads, agent performance, bookings and inventory. */
export const getSections = asyncHandler(async (req, res) => {
  res.json({ data: await sections.getSections({ req, query: req.validated.query }) });
});

export const getDashboard = asyncHandler(async (req, res) => {
  res.json({ data: await dashboard.getDashboard({ req }) });
});
