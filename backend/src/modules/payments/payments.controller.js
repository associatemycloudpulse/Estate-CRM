// Thin HTTP layer for payments: parse the request, call the service, return JSON. Rules live in payments.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as payments from './payments.service.js';
import { buildReceipt } from './receipt.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await payments.listInstalments({ req, query: req.validated.query }));
});

export const summary = asyncHandler(async (req, res) => {
  res.json({ data: await payments.paymentSummary({ req }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await payments.updateInstalment({ req, id: req.params.id, body: req.body }) });
});

export const transactions = asyncHandler(async (req, res) => {
  res.json(await payments.listTransactions({ req, query: req.validated.query }));
});

export const addTransaction = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await payments.addTransaction({ req, id: req.params.id, body: req.body }) });
});

export const voidTransaction = asyncHandler(async (req, res) => {
  res.json({ data: await payments.voidTransaction({ req, id: req.params.id, transactionId: req.params.transactionId, body: req.body }) });
});

export const receipt = asyncHandler(async (req, res) => {
  const { buffer, filename } = await buildReceipt({ req, id: req.params.id, transactionId: req.params.transactionId });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(buffer);
});

export const waive =asyncHandler(async (req, res) => {
  res.json({ data: await payments.waiveInstalment({ req, id: req.params.id, body: req.body }) });
});
