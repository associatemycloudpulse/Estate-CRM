import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { Button, ConfirmDialog, FormField, Modal, Pagination } from '@/components/ui';
import { useAdSpend, useCreateSpend, useDeleteSpend, useSpendCampaigns, useUpdateSpend } from '@/features/reports/hooks/useReports';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { amountPreview, formatMoney, fromMinor, toMinor } from '@/lib/utils/money';
import { ReportTable, dash } from './HubKit';

const today = () => new Date().toISOString().slice(0, 10);
const dateText = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

/** Add or edit one spend entry: a source (and optionally a campaign), the days it covers and the amount actually paid. */
function SpendModal({ entry, sources, currency, onClose }) {
  const create = useCreateSpend();
  const update = useUpdateSpend();
  const [values, setValues] = useState({
    sourceId: entry?.sourceId ?? sources[0]?.id ?? '',
    campaign: entry?.campaign ?? '',
    startDay: entry?.startDay ?? today(),
    endDay: entry?.endDay ?? today(),
    amount: entry ? fromMinor(entry.amountMinor) : '',
    notes: entry?.notes ?? '',
  });
  const [errors, setErrors] = useState({});
  const names = useSpendCampaigns({ sourceId: values.sourceId || undefined }, { enabled: Boolean(values.sourceId) });
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const listId = 'spend-campaign-names';

  async function handleSubmit() {
    const found = {};
    const amountMinor = toMinor(values.amount);
    if (!values.sourceId) found.sourceId = 'Choose a lead source';
    if (!values.startDay) found.startDay = 'Choose the first day';
    if (!values.endDay) found.endDay = 'Choose the last day';
    if (values.startDay && values.endDay && values.startDay > values.endDay) found.startDay = 'The start date must not be after the end date';
    if (amountMinor == null || amountMinor <= 0) found.amount = 'Enter the amount paid, more than zero';
    setErrors(found);
    if (Object.keys(found).length) return;
    const body = { sourceId: values.sourceId, campaign: values.campaign.trim(), startDay: values.startDay, endDay: values.endDay, amountMinor, notes: values.notes.trim() || (entry ? null : undefined) };
    try {
      if (entry) await update.mutateAsync({ id: entry.id, body });
      else await create.mutateAsync(body);
      onClose();
    } catch (error) {
      const mapped = fieldErrorsFromApi(error);
      if (mapped.amountMinor) mapped.amount = mapped.amountMinor;
      setErrors(mapped);
    }
  }

  return (
    <Modal
      open
      title={entry ? 'Edit ad spend' : 'Add ad spend'}
      description="Record what you actually paid. The amount is spread evenly over the days it covers, so any report period gets its share."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={entry ? 'Save changes' : 'Add spend'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Lead source" required error={errors.sourceId}>
        <Form.Select value={values.sourceId} onChange={set('sourceId')}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Form.Select>
      </FormField>
      <FormField label="Campaign" optional help="Leave blank for spend on the whole source. A name must match the campaign leads are tagged with.">
        <Form.Control value={values.campaign} onChange={set('campaign')} list={listId} maxLength={120} autoComplete="off" />
        <datalist id={listId}>
          {(names.data?.data ?? []).map((n) => (
            <option key={n.name} value={n.name} />
          ))}
        </datalist>
      </FormField>
      <div className="rh-form-row">
        <FormField label="First day" required error={errors.startDay}>
          <DatePicker value={values.startDay} onChange={(day) => set('startDay')({ target: { value: day } })} />
        </FormField>
        <FormField label="Last day" required error={errors.endDay}>
          <DatePicker value={values.endDay} min={values.startDay || undefined} onChange={(day) => set('endDay')({ target: { value: day } })} />
        </FormField>
      </div>
      <FormField label={`Amount paid (${currency})`} preview={amountPreview(values.amount, currency)} required error={errors.amount} help="The total for all of these days.">
        <Form.Control value={values.amount} onChange={set('amount')} inputMode="decimal" autoComplete="off" />
      </FormField>
      <FormField label="Notes" optional>
        <Form.Control as="textarea" rows={2} maxLength={500} value={values.notes} onChange={set('notes')} />
      </FormField>
    </Modal>
  );
}

/** The recorded spend, with add / edit / delete for people who may manage it. */
export function AdSpendPanel({ params, sources, currency, canManage }) {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null | 'new' | entry
  const [deleting, setDeleting] = useState(null);
  const list = useAdSpend({ page, limit: 10, ...(params.sourceId ? { sourceId: params.sourceId } : {}), ...(params.campaign ? { campaign: params.campaign } : {}) });
  const remove = useDeleteSpend();
  const rows = list.data?.data ?? [];

  return (
    <>
      <ReportTable
        title="Ad spend records"
        note={list.data ? `Total recorded: ${formatMoney(list.data.meta.totalAmountMinor, currency)}` : undefined}
        columns={[
          { key: 'sourceName', label: 'Source' },
          { key: 'campaign', label: 'Campaign', render: (e) => e.campaign ?? <span className="crm-muted">Whole source</span> },
          { key: 'days', label: 'Days', render: (e) => `${dateText(e.startDay)} to ${dateText(e.endDay)} (${e.days})` },
          { key: 'amountMinor', label: 'Amount', align: 'end', render: (e) => formatMoney(e.amountMinor, currency) },
          { key: 'perDayMinor', label: 'Per day', align: 'end', render: (e) => formatMoney(e.perDayMinor, currency) },
          { key: 'notes', label: 'Notes', render: (e) => e.notes ?? dash },
          ...(canManage
            ? [
                {
                  key: 'actions',
                  label: '',
                  align: 'end',
                  render: (e) => (
                    <span className="rh-actions">
                      <Button size="sm" onClick={() => setEditing(e)} aria-label={`Edit spend ${e.sourceName} ${e.startDay}`}>
                        Edit
                      </Button>
                      <Button size="sm" variant="danger-outline" onClick={() => setDeleting(e)} aria-label={`Delete spend ${e.sourceName} ${e.startDay}`}>
                        Delete
                      </Button>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
        rows={rows}
        empty="No ad spend recorded yet. Add what you paid to see cost per lead."
        foot={
          <div className="crm-card-foot">
            {list.data ? <Pagination meta={list.data.meta} onPageChange={setPage} /> : null}
            {canManage ? (
              <Button variant="primary" size="sm" onClick={() => setEditing('new')} disabled={!sources.length}>
                Add ad spend
              </Button>
            ) : null}
          </div>
        }
      />
      {editing ? <SpendModal entry={editing === 'new' ? null : editing} sources={sources} currency={currency} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmDialog
          title="Delete this ad spend?"
          description={`${deleting.sourceName}${deleting.campaign ? ` / ${deleting.campaign}` : ''}: ${formatMoney(deleting.amountMinor, currency)} for ${deleting.startDay} to ${deleting.endDay}. Cost per lead will no longer include it.`}
          confirmText="Delete"
          danger
          onConfirm={() => remove.mutateAsync(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
