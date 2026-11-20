// Thin HTTP layer for integration settings. Rules live in integrations.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import { usageSummary } from '../communications/usage.service.js';
import * as integrations from './integrations.service.js';
import * as logs from './integration-logs.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ data: await integrations.listIntegrations({ req }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await integrations.updateIntegration({ req, provider: req.params.provider, body: req.body }) });
});

export const test = asyncHandler(async (req, res) => {
  res.json({ data: await integrations.testIntegration({ req, provider: req.params.provider }) });
});

export const sendTest = asyncHandler(async (req, res) => {
  res.json({ data: await integrations.sendTestMessage({ req, provider: req.params.provider, body: req.body }) });
});

export const disconnect = asyncHandler(async (req, res) => {
  res.json({ data: await integrations.disconnectIntegration({ req, provider: req.params.provider }) });
});

export const usage = asyncHandler(async (req, res) => {
  res.json({ data: await usageSummary(req.companyId) });
});

export const deliveryLogs = asyncHandler(async (req, res) => {
  res.json(await logs.listDeliveryLogs({ req, query: req.validated.query }));
});

export const webhookEvents = asyncHandler(async (req, res) => {
  res.json(await logs.listWebhookEvents({ req, query: req.validated.query }));
});
