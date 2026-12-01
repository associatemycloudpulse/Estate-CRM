import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups } from '@/test/fixtures';
import { booking, instalment, pagedMeta } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';
import { holdRemaining, nextDealStage } from '@/features/bookings/bookingFormat';
import { BookingDetailPage } from '@/pages/bookings/BookingDetailPage';
import { PaymentsPage } from '@/pages/payments/PaymentsPage';
import { BookingsPage } from '@/pages/bookings/BookingsPage';

vi.mock('@/features/bookings/api/bookings.api', () => ({
  bookingsApi: {
    list: vi.fn(), summary: vi.fn(), get: vi.fn(), create: vi.fn(), approveDiscount: vi.fn(), extend: vi.fn(), confirm: vi.fn(),
    cancel: vi.fn(), requestCancellation: vi.fn(), approveCancellation: vi.fn(), rejectCancellation: vi.fn(), verification: vi.fn(),
    dealStage: vi.fn(), payments: vi.fn(), addInstalment: vi.fn(), update: vi.fn(), history: vi.fn(),
  },
}));
vi.mock('@/features/media/api/media.api', () => ({ documentsApi: { list: vi.fn(), upload: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() } }));
vi.mock('@/lib/api/download', () => ({ downloadFile: vi.fn(), filenameFromDisposition: vi.fn() }));
vi.mock('@/features/payments/api/payments.api', () => ({
  paymentsApi: { list: vi.fn(), summary: vi.fn(), transactions: vi.fn(), update: vi.fn(), addTransaction: vi.fn(), voidTransaction: vi.fn(), waive: vi.fn() },
}));
vi.mock('@/features/properties/api/properties.api', () => ({ propertiesApi: { available: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), userOptions: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { downloadFile } = await import('@/lib/api/download');
const { bookingsApi } = await import('@/features/bookings/api/bookings.api');
const { documentsApi } = await import('@/features/media/api/media.api');
const { paymentsApi } = await import('@/features/payments/api/payments.api');
const { propertiesApi } = await import('@/features/properties/api/properties.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const summary = { counts: { reserved: 2, confirmed: 1, cancelled: 0, expired: 0 }, expiringIn24h: 1, pendingDiscountApprovals: 1, pendingCancellations: 0, confirmedValueMinor: 750_000_000 };

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  bookingsApi.summary.mockResolvedValue({ data: summary });
  bookingsApi.payments.mockResolvedValue({ data: [instalment()] });
  bookingsApi.history.mockResolvedValue({ data: [] });
  documentsApi.list.mockResolvedValue({ data: [] });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Rohan' }] });
  paymentsApi.transactions.mockResolvedValue({ data: [], meta: pagedMeta(0) });
});

describe('booking helpers', () => {
  it('walks the deal stages in order and stops at closed', () => {
    expect(nextDealStage('token_received')).toBe('agreement_pending');
    expect(nextDealStage('registered')).toBe('closed');
    expect(nextDealStage('closed')).toBeNull();
    expect(nextDealStage(null)).toBeNull();
  });

  it('describes how long a hold has left', () => {
    const now = new Date('2026-11-17T10:00:00Z');
    expect(holdRemaining('2026-11-17T09:00:00Z', now)).toBe('expired');
    expect(holdRemaining('2026-11-17T10:30:00Z', now)).toBe('in 30 min');
    expect(holdRemaining('2026-11-17T15:00:00Z', now)).toBe('in 5 h');
    expect(holdRemaining('2026-11-22T10:00:00Z', now)).toBe('in 5 days');
    expect(holdRemaining(null, now)).toBeNull();
  });
});

describe('BookingsPage (Part 12)', () => {
  it('shows summary cards, the table with hold countdown, and filters through the cards', async () => {
    bookingsApi.list.mockResolvedValue({ data: [booking(), booking({ id: 'b2', bookingCode: 'BK-000002', status: 'confirmed', dealStage: 'agreement_pending', reservedUntil: null })], meta: pagedMeta(2) });
    renderWithProviders(<BookingsPage />);
    expect(await screen.findByRole('link', { name: 'BK-000001' })).toHaveAttribute('href', '/bookings/b1');
    expect(screen.getByText(/Hold ends in/)).toBeInTheDocument();
    expect(screen.getByText('Agreement pending')).toBeInTheDocument();
    expect(await screen.findByText('1 hold(s) ending within 24 h')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Discounts to approve/ }));
    await waitFor(() => expect(bookingsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ pendingApproval: 'discount', page: 1 })));
    await userEvent.click(screen.getByRole('button', { name: /^Cancellations to approve/ }));
    await waitFor(() =>
      expect(bookingsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ pendingApproval: 'cancellation', page: 1 })),
    );

    // Pressing the same card again keeps its list and asks the server for nothing.
    const calls = bookingsApi.list.mock.calls.length;
    const card = screen.getByRole('button', { name: /^Cancellations to approve/ });
    await userEvent.click(card);
    await userEvent.click(card);
    await userEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
    expect(bookingsApi.list).toHaveBeenCalledTimes(calls);
  });

  it('shows empty, forbidden and error states', async () => {
    bookingsApi.list.mockResolvedValueOnce({ data: [], meta: pagedMeta(0) });
    const a = renderWithProviders(<BookingsPage />);
    expect(await screen.findByText('No bookings yet')).toBeInTheDocument();
    a.unmount();
    bookingsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const b = renderWithProviders(<BookingsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    b.unmount();
    bookingsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<BookingsPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('reserves a unit: pick a lead and a unit, validate, then submit minor-unit amounts', async () => {
    bookingsApi.list.mockResolvedValue({ data: [booking()], meta: pagedMeta(1) });
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: pagedMeta(1) });
    propertiesApi.available.mockResolvedValue({ data: [{ id: 'u1', title: 'Green Valley A-101', unitNumber: 'A-101', projectName: 'Green Valley', priceMinor: 750_000_000 }] });
    bookingsApi.create.mockResolvedValue({ data: booking() });
    renderWithProviders(<BookingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /new booking/i }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Reserve unit' }));
    expect(await within(dialog).findByText('Choose a lead')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose a unit')).toBeInTheDocument();
    expect(bookingsApi.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search available units/i }), 'green{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Green Valley A-101/ }));

    // A price below the list price shows the discount warning and asks for a reason.
    await userEvent.type(within(dialog).getByLabelText(/agreed price/i), '7000000');
    expect(await within(dialog).findByText(/Large discounts must be approved by someone else/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/discount reason/i), 'Loyal customer');
    await userEvent.type(within(dialog).getByLabelText(/booking amount/i), '500000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reserve unit' }));

    await waitFor(() => expect(bookingsApi.create).toHaveBeenCalledTimes(1));
    expect(bookingsApi.create.mock.calls[0][0]).toEqual({
      leadId: 'l1', propertyId: 'u1', bookingAmountMinor: 50_000_000, agreedPriceMinor: 700_000_000, discountReason: 'Loyal customer',
    });
    expect(await screen.findByText('Unit reserved.')).toBeInTheDocument();
  });

  it('refuses a booking amount above the agreed price and shows a double-booking error from the server', async () => {
    bookingsApi.list.mockResolvedValue({ data: [booking()], meta: pagedMeta(1) });
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: pagedMeta(1) });
    propertiesApi.available.mockResolvedValue({ data: [{ id: 'u1', title: 'Green Valley A-101', unitNumber: 'A-101', projectName: 'Green Valley', priceMinor: 750_000_000 }] });
    bookingsApi.create.mockRejectedValue(new ApiError('Someone else has just reserved this unit.', { status: 409, code: 'PROPERTY_UNAVAILABLE' }));
    renderWithProviders(<BookingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /new booking/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search available units/i }), 'green{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Green Valley A-101/ }));

    await userEvent.type(within(dialog).getByLabelText(/booking amount/i), '9000000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reserve unit' }));
    expect(await within(dialog).findByText('The booking amount cannot exceed the agreed price')).toBeInTheDocument();
    expect(bookingsApi.create).not.toHaveBeenCalled();

    const amount = within(dialog).getByLabelText(/booking amount/i);
    await userEvent.clear(amount);
    await userEvent.type(amount, '500000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reserve unit' }));
    expect(await within(dialog).findByText('Someone else has just reserved this unit.')).toBeInTheDocument();
  });

  it('hides New booking without booking:create', async () => {
    bookingsApi.list.mockResolvedValue({ data: [booking()], meta: pagedMeta(1) });
    renderWithProviders(<BookingsPage />, { permissions: ['booking:view'] });
    await screen.findByText('BK-000001');
    expect(screen.queryByRole('button', { name: /new booking/i })).not.toBeInTheDocument();
  });
});

describe('BookingDetailPage (Part 12)', () => {
  const renderPage = (options) =>
    renderWithProviders(<Routes><Route path="/bookings/:bookingId" element={<BookingDetailPage />} /></Routes>, { route: '/bookings/b1', ...options });

  beforeEach(() => bookingsApi.get.mockResolvedValue({ data: booking() }));

  it('shows the deal, the hold warning, money totals and the payment plan', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'BK-000001' })).toBeInTheDocument();
    expect(screen.getByText(/on hold for the buyer/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Anita Rao \(LD-000001\)/ })).toBeInTheDocument();
    expect(await screen.findByText('Booking amount')).toBeInTheDocument();
    expect(screen.getByText('Outstanding')).toBeInTheDocument();
  });

  it('confirms after a confirmation dialog and tells the user the lead is Won', async () => {
    bookingsApi.confirm.mockResolvedValue({ data: booking({ status: 'confirmed' }) });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/lead is marked Won/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));
    await waitFor(() => expect(bookingsApi.confirm).toHaveBeenCalledTimes(1));
    expect(bookingsApi.confirm.mock.calls[0][0]).toBe('b1');
    expect(await screen.findByText('Booking confirmed. The lead is now Won.')).toBeInTheDocument();
  });

  it('blocks confirming while a large discount is unapproved, and lets an approver approve it', async () => {
    bookingsApi.get.mockResolvedValue({ data: booking({ discount: { amountMinor: 50_000_000, percent: 6.67, reason: 'Bulk', requiresApproval: true, approved: false } }) });
    bookingsApi.approveDiscount.mockResolvedValue({ data: booking() });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Confirm booking' })).toBeDisabled();
    expect(screen.getByText('Needs approval')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve discount' }));
    await waitFor(() => expect(bookingsApi.approveDiscount).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Discount approved.')).toBeInTheDocument();
  });

  it('shows a server refusal (self-approval) as an error banner', async () => {
    bookingsApi.get.mockResolvedValue({ data: booking({ discount: { amountMinor: 1, percent: 9, reason: 'x', requiresApproval: true, approved: false } }) });
    bookingsApi.approveDiscount.mockRejectedValue(new ApiError('Someone other than the person who created this must approve it', { status: 403 }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve discount' }));
    expect(await screen.findByText(/Someone other than the person who created this/)).toBeInTheDocument();
  });

  it('cancels a reserved booking only with a reason', async () => {
    bookingsApi.cancel.mockResolvedValue({ data: booking({ status: 'cancelled' }) });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel booking' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    expect(await within(dialog).findByText(/Give a reason/)).toBeInTheDocument();
    expect(bookingsApi.cancel).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Customer withdrew');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(bookingsApi.cancel).toHaveBeenCalledWith('b1', 'Customer withdrew'));
  });

  it('a confirmed booking offers a cancellation request, not a direct cancel', async () => {
    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'confirmed', dealStage: 'token_received', reservedUntil: null, totals: { scheduledMinor: 50_000_000, paidMinor: 50_000_000, refundedMinor: 0, outstandingMinor: 700_000_000 } }) });
    bookingsApi.requestCancellation.mockResolvedValue({ data: booking({ status: 'confirmed' }) });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Request cancellation' }));
    const dialog = await screen.findByRole('dialog');
    const refund = within(dialog).getByLabelText(/refund to the buyer/i);
    expect(refund).toHaveValue('500000'); // defaults to what was received
    await userEvent.type(refund, '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText(/cannot exceed the/)).toBeInTheDocument();
    await userEvent.clear(refund);
    await userEvent.type(refund, '400000');
    await userEvent.type(within(dialog).getByLabelText(/^reason/i), 'Loan rejected');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(bookingsApi.requestCancellation).toHaveBeenCalledTimes(1));
    expect(bookingsApi.requestCancellation.mock.calls[0]).toEqual(['b1', { reason: 'Loan rejected', refundDueMinor: 40_000_000 }]);
  });

  it('lets an approver approve or reject a pending cancellation', async () => {
    bookingsApi.get.mockResolvedValue({
      data: booking({ status: 'confirmed', dealStage: 'token_received', reservedUntil: null, cancellation: { reason: 'Loan rejected', pending: true, refundDueMinor: 40_000_000, approved: false } }),
    });
    bookingsApi.approveCancellation.mockResolvedValue({ data: booking({ status: 'cancelled' }) });
    bookingsApi.rejectCancellation.mockResolvedValue({ data: booking({ status: 'confirmed' }) });
    renderPage();
    expect(await screen.findByText(/Cancellation requested: Loan rejected/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Customer reconsidered');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject request' }));
    await waitFor(() => expect(bookingsApi.rejectCancellation).toHaveBeenCalledWith('b1', 'Customer reconsidered'));

    await userEvent.click(await screen.findByRole('button', { name: 'Approve cancellation' }));
    await waitFor(() => expect(bookingsApi.approveCancellation).toHaveBeenCalledTimes(1));
  });

  it('keeps closing disabled and says what is missing', async () => {
    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'confirmed', dealStage: 'registered', reservedUntil: null }) });
    bookingsApi.payments.mockResolvedValue({ data: [] });
    renderPage();
    const missing = await screen.findByRole('list', { name: 'Before closing' });
    await waitFor(() => expect(within(missing).getByText('Add and settle the payment plan.')).toBeInTheDocument());
    expect(within(missing).getByText(/agreement to Verified/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Move to .*Closed/ })).toBeDisabled();
    expect(bookingsApi.dealStage).not.toHaveBeenCalled();
  });

  it('moves the deal once however often the button is clicked, and shows a refusal', async () => {
    const verification = { agreementStatus: 'verified', documentsStatus: 'verified', notes: '' };
    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'confirmed', dealStage: 'registration_pending', reservedUntil: null, verification }) });
    let refuse;
    bookingsApi.dealStage.mockImplementation(() => new Promise((_resolve, reject) => (refuse = reject)));
    renderPage();
    const button = await screen.findByRole('button', { name: /Move to .*Registered/ });
    await userEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    await userEvent.click(button);
    expect(bookingsApi.dealStage).toHaveBeenCalledTimes(1);
    refuse(new ApiError('The deal stage only moves on a confirmed booking.', { status: 409 }));
    expect(await screen.findByText(/only moves on a confirmed booking/)).toBeInTheDocument();
  });

  it('saves verification, and hides it from people who cannot approve', async () => {
    bookingsApi.verification.mockResolvedValue({ data: booking() });
    const a = renderPage();
    const select = await screen.findByLabelText('Agreement');
    const save = screen.getByRole('button', { name: 'Save verification' });
    expect(save).toBeDisabled();
    await userEvent.selectOptions(select, 'verified');
    await userEvent.click(save);
    await waitFor(() => expect(bookingsApi.verification).toHaveBeenCalledTimes(1));
    expect(bookingsApi.verification.mock.calls[0][1]).toMatchObject({ agreementStatus: 'verified', documentsStatus: 'pending' });
    a.unmount();

    renderPage({ permissions: ['booking:view', 'payment:view'] });
    await screen.findByRole('heading', { name: 'BK-000001' });
    expect(screen.getByLabelText('Agreement')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save verification' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm booking' })).not.toBeInTheDocument();
  });

  it('shows cancelled bookings as read-only and not-found / error states', async () => {
    bookingsApi.get.mockResolvedValueOnce({ data: booking({ status: 'cancelled', cancellation: { reason: 'Out', refundDueMinor: 0, refundStatus: 'not_applicable', pending: false } }) });
    const a = renderPage();
    expect(await screen.findByText(/This booking is cancelled\. Reason: Out\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm booking' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add instalment' })).not.toBeInTheDocument();
    a.unmount();
    bookingsApi.get.mockRejectedValueOnce(new ApiError('nf', { status: 404 }));
    renderPage();
    expect(await screen.findByText('Booking not found')).toBeInTheDocument();
  });
});

describe('payment plan on a booking (Part 12)', () => {
  const renderPage = (options) =>
    renderWithProviders(<Routes><Route path="/bookings/:bookingId" element={<BookingDetailPage />} /></Routes>, { route: '/bookings/b1', ...options });
  const tx = (over = {}) => ({ id: 't1', kind: 'payment', amountMinor: 20_000_000, paidAt: '2026-11-17T06:00:00.000Z', mode: 'upi', referenceNo: 'UPI-1', receiptNo: 'RC-000001', voided: false, voidReason: null, ...over });

  beforeEach(() => bookingsApi.get.mockResolvedValue({ data: booking() }));

  it('records a payment with validation, converting to minor units', async () => {
    paymentsApi.addTransaction.mockResolvedValue({ data: instalment() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText(/^amount/i);
    expect(amount).toHaveValue('500000'); // defaults to the balance due
    await userEvent.clear(amount);
    await userEvent.type(amount, '900000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText(/Only .* is still due/)).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '200000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText(/Enter the transaction reference/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/reference no/i), 'UPI-777');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(paymentsApi.addTransaction).toHaveBeenCalledTimes(1));
    const [id, body] = paymentsApi.addTransaction.mock.calls[0];
    expect(id).toBe('i1');
    expect(body).toMatchObject({ kind: 'payment', amountMinor: 20_000_000, mode: 'upi', referenceNo: 'UPI-777' });
    expect(await screen.findByText('Payment recorded.')).toBeInTheDocument();
  });

  it('does not require a reference for cash', async () => {
    paymentsApi.addTransaction.mockResolvedValue({ data: instalment() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^mode/i), 'cash');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(paymentsApi.addTransaction).toHaveBeenCalledTimes(1));
    expect(paymentsApi.addTransaction.mock.calls[0][1].referenceNo).toBeUndefined();
  });

  it('shows receipts, voids with a reason, and refunds up to what was received', async () => {
    bookingsApi.payments.mockResolvedValue({ data: [instalment({ paidMinor: 20_000_000, balanceMinor: 30_000_000, status: 'partial', transactions: [tx()] })] });
    paymentsApi.voidTransaction.mockResolvedValue({ data: instalment() });
    paymentsApi.addTransaction.mockResolvedValue({ data: instalment() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Receipts (1)' }));
    expect(screen.getByText('RC-000001')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Refund' }));
    const refund = await screen.findByRole('dialog');
    await userEvent.clear(within(refund).getByLabelText(/^amount/i));
    await userEvent.type(within(refund).getByLabelText(/^amount/i), '300000');
    await userEvent.type(within(refund).getByLabelText(/reference no/i), 'NEFT-1');
    await userEvent.click(within(refund).getByRole('button', { name: 'Record refund' }));
    expect(await within(refund).findByText(/cannot exceed the/)).toBeInTheDocument();
    await userEvent.click(within(refund).getByRole('button', { name: 'Cancel' }));

    await userEvent.click(screen.getByRole('button', { name: 'Void' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Wrong instalment');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void entry' }));
    await waitFor(() => expect(paymentsApi.voidTransaction).toHaveBeenCalledWith('i1', 't1', 'Wrong instalment'));
  });

  it('downloads a receipt PDF with the access token, and shows the error if it fails', async () => {
    bookingsApi.payments.mockResolvedValue({ data: [instalment({ paidMinor: 20_000_000, balanceMinor: 30_000_000, status: 'partial', transactions: [tx()] })] });
    downloadFile.mockResolvedValueOnce('RC-000001.pdf');
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Receipts (1)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Download receipt RC-000001' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/payments/i1/transactions/t1/receipt', 'RC-000001.pdf'));

    downloadFile.mockRejectedValueOnce(new ApiError('Transaction not found', { status: 404 }));
    await userEvent.click(screen.getByRole('button', { name: 'Download receipt RC-000001' }));
    expect(await screen.findByText('Transaction not found')).toBeInTheDocument();
  });

  it('hides the receipt button without payment:view', async () => {
    bookingsApi.payments.mockResolvedValue({ data: [instalment({ paidMinor: 20_000_000, status: 'partial', transactions: [tx()] })] });
    renderPage({ permissions: ['booking:view', 'lead:view', 'payment:record'] });
    await userEvent.click(await screen.findByRole('button', { name: 'Receipts (1)' }));
    expect(screen.getByText('RC-000001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download receipt/i })).not.toBeInTheDocument();
  });

  it('adds an instalment within the room left in the plan, and waives a balance', async () => {
    bookingsApi.addInstalment.mockResolvedValue({ data: instalment() });
    paymentsApi.waive.mockResolvedValue({ data: instalment() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add instalment' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^title/i), 'On agreement');
    await userEvent.type(within(dialog).getByLabelText(/^amount/i), '99999999');
    const due = within(dialog).getByLabelText(/due date/i);
    await userEvent.type(due, '2024-02-01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add instalment' }));
    expect(await within(dialog).findByText('The due date cannot be in the past')).toBeInTheDocument();
    expect(bookingsApi.addInstalment).not.toHaveBeenCalled();
    await userEvent.clear(due);
    await userEvent.type(due, '2099-12-01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add instalment' }));
    expect(await within(dialog).findByText(/is left in the plan/)).toBeInTheDocument();
    const amount = within(dialog).getByLabelText(/^amount/i);
    await userEvent.clear(amount);
    await userEvent.type(amount, '1000000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add instalment' }));
    await waitFor(() => expect(bookingsApi.addInstalment).toHaveBeenCalledTimes(1));
    expect(bookingsApi.addInstalment.mock.calls[0][1]).toMatchObject({ title: 'On agreement', amountMinor: 100_000_000 });

    await userEvent.click(await screen.findByRole('button', { name: 'Waive' }));
    const waive = await screen.findByRole('dialog');
    await userEvent.type(within(waive).getByLabelText(/reason/i), 'Goodwill');
    await userEvent.click(within(waive).getByRole('button', { name: 'Waive balance' }));
    await waitFor(() => expect(paymentsApi.waive).toHaveBeenCalledWith('i1', 'Goodwill'));
  });

  it('hides money actions without payment permissions and on cancelled bookings (refund stays possible)', async () => {
    const a = renderPage({ permissions: ['booking:view', 'payment:view'] });
    await screen.findByText('Booking amount', { selector: '.crm-strong' });
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add instalment' })).not.toBeInTheDocument();
    a.unmount();

    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'cancelled' }) });
    bookingsApi.payments.mockResolvedValue({ data: [instalment({ paidMinor: 50_000_000, balanceMinor: 0, status: 'paid' })] });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Refund' })).toBeInTheDocument(); // waits for the plan to load
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
  });
});

describe('Part 12: edit, documents, deal history and payment history', () => {
  const renderPage = (options) =>
    renderWithProviders(<Routes><Route path="/bookings/:bookingId" element={<BookingDetailPage />} /></Routes>, { route: '/bookings/b1', ...options });
  beforeEach(() => bookingsApi.get.mockResolvedValue({ data: booking({ notes: 'Wants parking' }) }));

  it('shows agreement status and closure date on the deal', async () => {
    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'confirmed', dealStage: 'closed', dealClosedAt: '2026-12-01T05:00:00.000Z', verification: { agreementStatus: 'verified', documentsStatus: 'verified', verifiedAt: null, notes: null } }) });
    renderPage();
    expect(await screen.findByText('Closure date')).toBeInTheDocument();
    expect(screen.getByText('Agreement', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByText('Verified', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByText(/1 Dec 2026|01 Dec 2026|Dec 1, 2026/)).toBeInTheDocument();
  });

  it('edits notes and the agent, sending only what changed', async () => {
    bookingsApi.update.mockResolvedValue({ data: booking() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Notes')).toHaveValue('Wants parking');
    await userEvent.selectOptions(within(dialog).getByLabelText('Assigned agent'), 'u2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(bookingsApi.update).toHaveBeenCalledWith('b1', { agentId: 'u2' }));
    expect(await screen.findByText('Booking updated.')).toBeInTheDocument();
  });

  it('shows a server error in the edit dialog and offers no Edit on a cancelled booking or without booking:create', async () => {
    bookingsApi.update.mockRejectedValue(new ApiError('You do not have permission to change the agent', { status: 403 }));
    const a = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Notes'), ' today');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('You do not have permission to change the agent')).toBeInTheDocument();
    a.unmount();

    const b = renderPage({ permissions: ['booking:view'] });
    await screen.findByRole('heading', { name: 'BK-000001' });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    b.unmount();
    bookingsApi.get.mockResolvedValue({ data: booking({ status: 'cancelled' }) });
    renderPage();
    await screen.findByRole('heading', { name: 'BK-000001' });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('lists the booking documents, and uploads one through the booking endpoint', async () => {
    documentsApi.list.mockResolvedValue({ data: [{ id: 'd1', name: 'agreement.pdf', kind: 'booking_document', mimeType: 'application/pdf', size: 2048, createdAt: '2026-11-18T05:00:00.000Z' }] });
    documentsApi.upload.mockResolvedValue({ data: {} });
    renderPage();
    expect(await screen.findByText('agreement.pdf')).toBeInTheDocument();
    expect(documentsApi.list).toHaveBeenCalledWith('b1', 'booking_document', 'bookings');
    await userEvent.upload(screen.getByLabelText('Upload documents'), new File(['%PDF-1.4'], 'id-proof.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(documentsApi.upload).toHaveBeenCalledWith('b1', 'booking_document', expect.any(File), 'bookings'));
    fireEvent.change(screen.getByLabelText('Upload documents'), { target: { files: [new File(['x'], 'run.exe')] } }); // the picker's accept filter is bypassed, as a drag-and-drop would
    expect(await screen.findByText(/not allowed/)).toBeInTheDocument();
  });

  it('shows the deal history, newest first, with who and when', async () => {
    bookingsApi.history.mockResolvedValue({ data: [
      { id: 'h2', action: 'payment.refund', summary: 'Refunded ₹1,00,000 on "Booking amount"', actorName: 'Meera', at: '2026-11-19T05:00:00.000Z' },
      { id: 'h1', action: 'booking.reserve', summary: 'Reserved Green Valley A-101 for LD-000001 (BK-000001)', actorName: 'Meera', at: '2026-11-17T05:00:00.000Z' },
    ] });
    renderPage();
    const list = await screen.findByRole('list', { name: 'Deal history' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Refunded');
    expect(items[1]).toHaveTextContent('Reserved Green Valley A-101');
    expect(items[0]).toHaveTextContent('Meera');
  });

  it('shows an empty deal history calmly', async () => {
    renderPage();
    expect(await screen.findByText('No history yet.')).toBeInTheDocument();
  });
});

describe('Part 12: payment and refund history, receipts, pending', () => {
  const tx = (over = {}) => ({
    id: 't1', instalmentId: 'i1', instalmentTitle: 'Booking amount', bookingId: 'b1', bookingCode: 'BK-000001', customerName: 'Anita Rao',
    kind: 'payment', amountMinor: 50_000_000, paidAt: '2026-11-17T05:00:00.000Z', mode: 'upi', referenceNo: 'UPI-77', receiptNo: 'RC-000001', note: null, voided: false, ...over,
  });
  beforeEach(() => {
    paymentsApi.summary.mockResolvedValue({ data: { overdue: { count: 0, amountMinor: 0 }, dueNext30Days: { count: 0, amountMinor: 0 }, collectedLast30DaysMinor: 0 } });
    paymentsApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
  });

  it('lists pending instalments beside the overdue ones', async () => {
    renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText('Nothing overdue')).toBeInTheDocument();
    expect(await screen.findByText('Nothing pending')).toBeInTheDocument();
    expect(paymentsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' }));
  });

  it('shows each payment with customer, method, reference and receipt, and downloads the receipt', async () => {
    paymentsApi.transactions.mockResolvedValue({ data: [tx(), tx({ id: 't2', kind: 'refund', receiptNo: 'RF-000001', amountMinor: 10_000_000, voided: false }), tx({ id: 't3', voided: true, receiptNo: 'RC-000002' })], meta: pagedMeta(3) });
    renderWithProviders(<PaymentsPage />);
    const history = (await screen.findByRole('heading', { name: 'Payment history' })).closest('.card');
    expect(await within(history).findAllByText('BK-000001')).toHaveLength(3);
    expect(within(history).getAllByText('Anita Rao')).toHaveLength(3);
    expect(within(history).getAllByText('UPI-77').length).toBeGreaterThan(0);
    expect(within(history).getByText('Refund')).toBeInTheDocument();
    expect(within(history).getByText('Voided')).toBeInTheDocument();
    await userEvent.click(within(history).getByRole('button', { name: 'Download receipt RF-000001' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/payments/i1/transactions/t2/receipt', 'RF-000001.pdf'));
  });

  it('filters to refunds and explains an empty history', async () => {
    renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText('No payments yet')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Show payments or refunds'), 'refund');
    expect(await screen.findByText('No refunds yet')).toBeInTheDocument();
    expect(paymentsApi.transactions).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'refund', page: 1 }));
  });

  it('reports a receipt that could not be downloaded and a history that could not load', async () => {
    paymentsApi.transactions.mockResolvedValue({ data: [tx()], meta: pagedMeta(1) });
    downloadFile.mockRejectedValueOnce(new Error('Receipt unavailable'));
    const a = renderWithProviders(<PaymentsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download receipt RC-000001' }));
    expect(await screen.findByText('Receipt unavailable')).toBeInTheDocument();
    a.unmount();
    paymentsApi.transactions.mockRejectedValue(new ApiError('no', { status: 403 }));
    renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });
});
