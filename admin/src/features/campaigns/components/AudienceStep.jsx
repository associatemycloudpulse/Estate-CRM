import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { ErrorState, FormField, LoadingSkeleton } from '@/components/ui';
import { STATUS_PRESETS } from '@/components/ui/StatusBadge';
import { audiencePayload } from '@/features/campaigns/campaignFormat';
import { useAudienceCount } from '@/features/campaigns/hooks/useCampaigns';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

/** A group of checkboxes that adds or removes values in a list. */
function Checks({ legend, options, value, onChange, scroll = false }) {
  const toggle = (key) => onChange(value.includes(key) ? value.filter((v) => v !== key) : [...value, key]);
  return (
    <fieldset className="crm-campaign-filter">
      <legend className="crm-campaign-filter__legend">{legend}</legend>
      <div className={scroll ? 'crm-campaign-checks crm-campaign-checks--scroll' : 'crm-campaign-checks'}>
        {options.map(([key, label]) => (
          <Form.Check
            key={key}
            type="checkbox"
            id={`aud-${legend}-${key}`}
            className="crm-campaign-check"
            label={label}
            checked={value.includes(key)}
            onChange={() => toggle(key)}
          />
        ))}
      </div>
    </fieldset>
  );
}

/** Who gets the campaign: filters over leads, and a live count of who that really is. Nothing here is a tag. */
export function AudienceStep({ channel, audience, onChange }) {
  const permissions = useAuthStore((s) => s.permissions);
  const lookups = useLookups();
  const owners = useUserOptions(can(permissions, 'user:view') || can(permissions, 'lead:assign'));
  // The text box keeps what was typed (commas and spaces included); the list sent to the server is derived from it.
  const [cityText, setCityText] = useState(audience.cities.join(', '));
  const count = useAudienceCount(channel, audiencePayload(audience));
  const lk = lookups.data?.data ?? {};
  const set = (key) => (value) => onChange({ ...audience, [key]: value });
  const label = channel === 'whatsapp' ? 'phone number' : 'email address';

  return (
    <div className="crm-grid crm-grid--lg crm-campaign-audience">
      <div className="crm-col-lg-7 crm-stack crm-stack--lg">
        <p className="crm-muted crm-flush crm-campaign-audience__hint">
          Leave a filter empty to include everyone for it. Only leads you can see are counted.
        </p>
        <Checks legend="Pipeline stage" options={(lk.stages ?? []).map((s) => [s.key, s.name])} value={audience.stageKeys} onChange={set('stageKeys')} />
        <Checks legend="Priority" options={(lk.priorities ?? ['hot', 'warm', 'cold']).map((p) => [p, STATUS_PRESETS.leadPriority[p]?.label ?? p])} value={audience.priorities} onChange={set('priorities')} />
        <Checks legend="Lead source" options={(lk.sources ?? []).map((s) => [s.id, s.name])} value={audience.sourceIds} onChange={set('sourceIds')} />
        {owners.data?.data?.length ? <Checks legend="Assigned agent" scroll options={owners.data.data.map((o) => [o.id, o.name])} value={audience.ownerIds} onChange={set('ownerIds')} /> : null}
        <div className="crm-campaign-filter crm-campaign-filter--fields">
          <FormField label="City" optional help="Separate several cities with commas. Spelling case does not matter.">
            <Form.Control
              value={cityText}
              onChange={(e) => {
                setCityText(e.target.value);
                set('cities')(
                  e.target.value
                    .split(',')
                    .map((c) => c.trim())
                    .filter(Boolean),
                );
              }}
              placeholder="Pune, Mumbai"
            />
          </FormField>
          <div className="crm-grid crm-grid--sm">
            <div className="crm-col-sm-6">
              <FormField label="Lead created from" optional>
                <DatePicker value={audience.createdFrom} onChange={set('createdFrom')} />
              </FormField>
            </div>
            <div className="crm-col-sm-6">
              <FormField label="Lead created until" optional>
                <DatePicker value={audience.createdTo} onChange={set('createdTo')} />
              </FormField>
            </div>
          </div>
        </div>
      </div>

      <div className="crm-col-lg-5">
        <div className="crm-campaign-audience-card" aria-live="polite">
          <h3 className="crm-campaign-audience-card__title">Who will be messaged</h3>
          {count.isLoading ? (
            <LoadingSkeleton count={2} label="Counting leads" />
          ) : count.isError ? (
            <ErrorState compact onRetry={() => count.refetch()} />
          ) : (
            <dl className="crm-campaign-audience-card__facts">
              <div className="crm-campaign-audience-card__fact">
                <dt>Leads matching the filters</dt>
                <dd>{count.data.data.matched}</dd>
              </div>
              <div className="crm-campaign-audience-card__fact">
                <dt>Left out: no {label}</dt>
                <dd>{count.data.data.noAddress}</dd>
              </div>
              <div className="crm-campaign-audience-card__fact">
                <dt>Left out: opted out</dt>
                <dd>{count.data.data.optedOut}</dd>
              </div>
              <div className="crm-campaign-audience-card__fact crm-campaign-audience-card__fact--total">
                <dt>Will be messaged</dt>
                <dd>
                  <strong className="crm-campaign-audience-card__big">{count.data.data.eligible}</strong>
                </dd>
              </div>
            </dl>
          )}
          {count.data?.data.tooLarge ? (
            <div className="alert alert-danger crm-alert-tight" role="alert">
              More than {count.data.data.limit} leads match. One campaign can have at most {count.data.data.limit}; narrow the filters.
            </div>
          ) : null}
          {count.data && count.data.data.eligible === 0 && !count.data.data.tooLarge ? (
            <p className="crm-muted crm-flush">No lead can be messaged with these filters.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
