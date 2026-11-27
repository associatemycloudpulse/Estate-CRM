import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { CAMPAIGN_STATUS } from '@/features/leads/leadCampaignStatus';
import { useCreateLeadCampaign, useUpdateLeadCampaign } from '@/features/leads/hooks/useLeads';
import { fieldErrorsFromApi } from '@/lib/api/query';

const day = (iso) => (iso ? iso.slice(0, 10) : '');

/**
 * Add or edit an acquisition campaign. `sources` are the lead sources a new campaign can run on. The source of an
 * existing campaign is fixed, because leads are already counted under it.
 */
export function LeadCampaignModal({ campaign, sources, onClose, onSaved }) {
  const create = useCreateLeadCampaign();
  const update = useUpdateLeadCampaign();
  const [values, setValues] = useState(() => ({
    name: campaign?.name ?? '',
    sourceId: campaign?.sourceId ?? '',
    status: campaign?.status ?? 'active',
    startDate: day(campaign?.startDate),
    endDate: day(campaign?.endDate),
  }));
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function submit() {
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    if (!values.sourceId) found.sourceId = 'Choose a lead source';
    if (values.startDate && values.endDate && values.endDate < values.startDate) found.endDate = 'The end date cannot be before the start date';
    setErrors(found);
    if (Object.keys(found).length) return;
    const common = { name: values.name.trim(), status: values.status };
    try {
      if (campaign) {
        // null clears a date that was removed
        await update.mutateAsync({ id: campaign.id, body: { ...common, startDate: values.startDate || null, endDate: values.endDate || null } });
      } else {
        await create.mutateAsync({ ...common, sourceId: values.sourceId, startDate: values.startDate || undefined, endDate: values.endDate || undefined });
      }
      onSaved(campaign ? 'Campaign updated.' : 'Campaign added.');
    } catch (error) {
      const fields = fieldErrorsFromApi(error);
      setErrors(Object.keys(fields).length ? fields : { _form: error.message });
    }
  }

  return (
    <Modal open title={campaign ? `Edit ${campaign.name}` : 'Add lead campaign'} onClose={onClose} onSubmit={submit} submitText={campaign ? 'Save campaign' : 'Add campaign'}>
      <div className="crm-grid">
        {errors._form ? (
          <div className="crm-col-12 alert alert-danger crm-flush" role="alert">
            {errors._form}
          </div>
        ) : null}
        <div className="crm-col-12">
          <FormField label="Campaign name" required error={errors.name}>
            <Form.Control value={values.name} onChange={set('name')} maxLength={120} autoComplete="off" />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Lead source" required error={errors.sourceId} help={campaign ? 'The source cannot be changed.' : undefined}>
            <Form.Select value={values.sourceId} onChange={set('sourceId')} disabled={Boolean(campaign)}>
              {campaign ? (
                <option value={campaign.sourceId}>{campaign.sourceName}</option>
              ) : (
                <>
                  <option value="">Choose a source</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </>
              )}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Status" required error={errors.status} help="Only active campaigns are offered on a new lead.">
            <Form.Select value={values.status} onChange={set('status')}>
              {Object.entries(CAMPAIGN_STATUS).map(([value, s]) => (
                <option key={value} value={value}>
                  {s.label}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Start date" optional error={errors.startDate}>
            <Form.Control type="date" value={values.startDate} onChange={set('startDate')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="End date" optional error={errors.endDate}>
            <Form.Control type="date" value={values.endDate} min={values.startDate || undefined} onChange={set('endDate')} />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
