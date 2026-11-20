// Receipt PDFs for recorded payments and refunds. Built on demand from the stored transaction (nothing is saved),
// so a receipt always matches the ledger, including a "VOID" mark if the transaction was later voided.
import PDFDocument from 'pdfkit';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { bookingScopeFilter, loadBooking } from '../bookings/booking.shared.js';
import { CustomerProfile } from '../bookings/customer-profile.model.js';
import { Company } from '../companies/company.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { User } from '../users/user.model.js';
import { Payment } from './payment.model.js';

const MODE_LABELS = { upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', card: 'Card', cash: 'Cash', gateway: 'Online gateway' };

/** Money is stored in minor units (paise). The built-in PDF font has no rupee sign, so the currency code is printed instead. */
export function formatAmount(minor, currency) {
  const major = (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${major}`;
}

const dateText = (d) => new Date(d).toISOString().slice(0, 10);

function render(doc, r) {
  const left = 50;
  const right = doc.page.width - 50;

  doc.font('Helvetica-Bold').fontSize(18).text(r.companyName, left, 50);
  doc.font('Helvetica').fontSize(10).fillColor('#555555').text(r.isRefund ? 'REFUND RECEIPT' : 'PAYMENT RECEIPT', left, 74);
  doc.fillColor('#000000');
  doc.moveTo(left, 96).lineTo(right, 96).strokeColor('#cccccc').stroke();

  const rows = [
    ['Receipt no.', r.receiptNo],
    ['Date', r.date],
    [r.isRefund ? 'Refunded to' : 'Received from', r.customerName],
    ['Phone', r.customerPhone],
    ['Booking', r.bookingCode],
    ['Unit', r.unit],
    ['Instalment', r.instalment],
    ['Payment mode', r.mode],
    ['Reference', r.referenceNo],
    ['Note', r.note],
    ['Recorded by', r.recordedBy],
  ].filter(([, value]) => value);

  let y = 116;
  for (const [label, value] of rows) {
    doc.font('Helvetica').fontSize(10).fillColor('#555555').text(label, left, y, { width: 130 });
    doc.font('Helvetica-Bold').fillColor('#000000').text(String(value), left + 140, y, { width: right - left - 140 });
    y = Math.max(y + 20, doc.y + 6);
  }

  y += 10;
  doc.roundedRect(left, y, right - left, 52, 4).strokeColor('#999999').stroke();
  doc.font('Helvetica').fontSize(10).fillColor('#555555').text(r.isRefund ? 'Amount refunded' : 'Amount received', left + 14, y + 10);
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#000000').text(r.amount, left + 14, y + 25);

  if (r.voided) {
    doc.save().rotate(-30, { origin: [doc.page.width / 2, 400] });
    doc.font('Helvetica-Bold').fontSize(90).fillColor('#cc0000').opacity(0.18).text('VOID', 150, 360);
    doc.restore();
    doc.opacity(1).font('Helvetica').fontSize(10).fillColor('#cc0000').text(`This transaction was voided${r.voidReason ? `: ${r.voidReason}` : '.'}`, left, y + 70);
  }
  doc.opacity(1).font('Helvetica').fontSize(8).fillColor('#777777').text('This is a computer-generated receipt and does not need a signature.', left, 760, { width: right - left, align: 'center' });
}

function toBuffer(r) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Receipt ${r.receiptNo}`, Producer: 'Estate CRM' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    render(doc, r);
    doc.end();
  });
}

/** Loads the transaction through the same booking-scope rules as the payments API, then renders it. */
export async function buildReceipt({ req, id, transactionId }) {
  const p = await Payment.findOne({ _id: id, ...bookingScopeFilter(req) });
  if (!p) throw new AppError('Instalment not found', { status: 404, code: 'NOT_FOUND' });
  const tx = p.transactions.id(transactionId);
  if (!tx || !tx.receiptNo) throw new AppError('Transaction not found', { status: 404, code: 'NOT_FOUND' });

  const booking = await loadBooking(req, p.bookingId);
  const [company, settings, customer, recorder] = await Promise.all([
    Company.findById(req.companyId).select('name legalName'),
    getSettingsDocument(req.companyId),
    p.customerProfileId ? CustomerProfile.findOne({ _id: p.customerProfileId, companyId: req.companyId }).select('name phone') : null,
    tx.recordedBy ? User.findOne({ _id: tx.recordedBy, companyId: req.companyId }).select('name') : null,
  ]);
  const currency = settings.currency ?? 'INR';
  const snap = booking.propertySnapshot ?? {};

  const buffer = await toBuffer({
    companyName: company?.legalName || company?.name || 'Estate CRM',
    isRefund: tx.kind === 'refund',
    receiptNo: tx.receiptNo,
    date: dateText(tx.paidAt),
    customerName: customer?.name ?? '',
    customerPhone: customer?.phone ?? '',
    bookingCode: booking.bookingCode,
    unit: [snap.projectName, snap.title, snap.unitNumber ? `Unit ${snap.unitNumber}` : null].filter(Boolean).join(' · '),
    instalment: p.title,
    mode: MODE_LABELS[tx.mode] ?? tx.mode,
    referenceNo: tx.referenceNo,
    note: tx.note,
    recordedBy: recorder?.name ?? '',
    amount: formatAmount(tx.amountMinor, currency),
    voided: tx.voided,
    voidReason: tx.voidReason,
  });

  await writeAudit({
    req,
    action: 'payment.receipt_download',
    entityType: 'Payment',
    entityId: p._id,
    summary: `Downloaded receipt ${tx.receiptNo}`,
    meta: { bookingId: booking._id.toString(), receiptNo: tx.receiptNo },
  });
  return { buffer, filename: `${tx.receiptNo}.pdf` };
}
