// Thin HTTP layer for campaigns. Rules live in campaigns.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as campaigns from './campaigns.service.js';

export const list = asyncHandler(async (req, res) => res.json(await campaigns.listCampaigns({ req, query: req.validated.query })));
export const capacity = asyncHandler(async (req, res) => res.json({ data: await campaigns.channelCapacity({ req, channel: req.validated.query.channel }) }));
export const get = asyncHandler(async (req, res) => res.json({ data: await campaigns.getCampaign({ req, id: req.params.id }) }));
export const create = asyncHandler(async (req, res) => res.status(201).json({ data: await campaigns.createCampaign({ req, body: req.body }) }));
export const update = asyncHandler(async (req, res) => res.json({ data: await campaigns.updateCampaign({ req, id: req.params.id, body: req.body }) }));
export const remove = asyncHandler(async (req, res) => res.json({ data: await campaigns.deleteCampaign({ req, id: req.params.id }) }));
export const audiencePreview = asyncHandler(async (req, res) => res.json({ data: await campaigns.previewAudience({ req, channel: req.body.channel, audience: req.body.audience }) }));
export const start = asyncHandler(async (req, res) => res.json({ data: await campaigns.launchCampaign({ req, id: req.params.id }) }));
export const schedule = asyncHandler(async (req, res) => res.json({ data: await campaigns.launchCampaign({ req, id: req.params.id, scheduledAt: req.body.scheduledAt }) }));
export const testSend = asyncHandler(async (req, res) => res.json({ data: await campaigns.testSend({ req, id: req.params.id, to: req.body.to }) }));
export const change = (action) => asyncHandler(async (req, res) => res.json({ data: await campaigns.changeCampaign({ req, id: req.params.id, action }) }));
export const report = asyncHandler(async (req, res) => res.json({ data: await campaigns.campaignReport({ req, id: req.params.id }) }));
export const outcomes = asyncHandler(async (req, res) => res.json(await campaigns.campaignOutcomes({ req, id: req.params.id, ...req.validated.query })));
