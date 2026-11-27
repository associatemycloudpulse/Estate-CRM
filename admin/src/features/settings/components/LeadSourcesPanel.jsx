import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, ErrorState, FormField, LoadingSkeleton, Modal, NoticeBanner, StatusBadge } from '@/components/ui';
import {
  useCreateSource,
  useDeleteSource,
  useSources,
  useUpdateSource,
} from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './LeadSourcesPanel.css';

const CHANNELS = [
  ['web_form', 'Web form'],
  ['paid_social', 'Paid social'],
  ['paid_search', 'Paid search'],
  ['messaging', 'Messaging'],
  ['portal', 'Property portal'],
  ['offline', 'Offline'],
  ['manual', 'Manual'],
];
const channelLabel = (value) => CHANNELS.find(([v]) => v === value)?.[1] ?? value;

/** Facebook and Instagram are the platforms behind Meta Ads, so they are listed under it. */
const META_PLATFORMS = ['facebook', 'instagram'];

/**
 * Sources in display order, with Facebook and Instagram directly after Meta Ads (`child`). Meta Ads carries the leads of
 * all three as `totalLeads`. Nothing is renamed or moved in the data: older leads keep their own source.
 */
export function groupSources(list) {
  const parent = list.find((s) => s.key === 'meta_ads');
  if (!parent) return list;
  const children = META_PLATFORMS.map((key) => list.find((s) => s.key === key)).filter(Boolean);
  const totalLeads = [parent, ...children].reduce((sum, s) => sum + (s.leadCount ?? 0), 0);
  return list.flatMap((s) => {
    if (children.includes(s)) return [];
    if (s !== parent) return [s];
    return [{ ...parent, totalLeads: children.length ? totalLeads : undefined }, ...children.map((c) => ({ ...c, child: true }))];
  });
}

function SourceModal({ onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('manual');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (name.trim().length < 2) {
      setErrors({ name: 'Enter at least 2 characters' });
      return;
    }
    try {
      await onSubmit({ name: name.trim(), channel });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title="Add lead source" onClose={onClose} onSubmit={handleSubmit} submitText="Add source">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Source name" required error={errors.name}>
        <Form.Control value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </FormField>
      <FormField label="Channel" help="Used to group sources in reports." error={errors.channel}>
        <Form.Select value={channel} onChange={(e) => setChannel(e.target.value)}>
          {CHANNELS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Form.Select>
      </FormField>
    </Modal>
  );
}

/** Lead sources table. System sources can be deactivated only; custom ones can be deleted while no lead uses them. */
export function LeadSourcesPanel({ canManage }) {
  const sources = useSources();
  const create = useCreateSource();
  const update = useUpdateSource();
  const remove = useDeleteSource();
  const [adding, setAdding] = useState(false);
  const { notice, show, clear } = useNotice();

  async function setActive(source, active) {
    if (source.active === active) return; // that button is already the chosen one
    // Facebook and Instagram belong to Meta Ads: they are switched on and off together with it.
    const platforms = source.key === 'meta_ads' ? sources.data.data.filter((s) => META_PLATFORMS.includes(s.key) && s.active !== active) : [];
    try {
      // Sent together, not one after another, so three sources take no longer than one.
      await Promise.all([source, ...platforms].map((s) => update.mutateAsync({ id: s.id, body: { active } })));
      if (platforms.length) show(`${[source, ...platforms].map((s) => s.name).join(', ')} are now ${active ? 'active' : 'inactive'}.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  async function handleRemove(source) {
    try {
      await remove.mutateAsync(source.id);
      show(`Deleted ${source.name}.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  if (sources.isLoading) return <LoadingSkeleton variant="table" count={5} columns={4} label="Loading sources" />;
  if (sources.isError) return <ErrorState onRetry={() => sources.refetch()} retrying={sources.isFetching} />;

  return (
    <div className="crm-stack">
      <NoticeBanner notice={notice} onClose={clear} />
      <div className="crm-sources">
        <div className="crm-sources__top">
          <div>
            <h2 className="crm-card-title">Lead sources</h2>
            <p className="crm-sources__sub">Manage lead source configurations</p>
          </div>
          {canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setAdding(true)}>
              Add source
            </Button>
          ) : null}
        </div>
        <dl className="crm-sources__summary">
          <dt>Total leads</dt>
          <dd>{sources.data.data.reduce((sum, s) => sum + (s.leadCount ?? 0), 0)}</dd>
        </dl>
        <div className="table-responsive">
          <Table hover className="crm-table crm-sources__table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Channel</th>
                <th scope="col" className="crm-center">Leads</th>
                <th scope="col" className="crm-center">Status</th>
                {canManage ? (
                  <th scope="col" className="crm-center">
                    Actions
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {groupSources(sources.data.data).map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className="crm-strong">{s.name}</span>
                    {s.child ? <span className="crm-sources__under">Meta Ads child</span> : null}
                  </td>
                  <td className="crm-sources__channel">{s.child ? `Meta Ads · ${channelLabel(s.channel)}` : channelLabel(s.channel)}</td>
                  <td className="crm-center">{s.leadCount}</td>
                  <td className="crm-center">
                    <StatusBadge tone={s.active ? 'success' : 'neutral'} size="sm" dot={false}>
                      {s.active ? 'Active' : 'Inactive'}
                    </StatusBadge>
                  </td>
                  {canManage ? (
                    <td className="crm-center">
                      <div className="crm-sources__actions">
                        {/* The filled button is the current state; pressing the other one changes it. */}
                        <button type="button" className="crm-sources__state crm-sources__state--on" aria-pressed={s.active} aria-label={`Set ${s.name} active`} onClick={() => setActive(s, true)}>
                          Active
                        </button>
                        <button type="button" className="crm-sources__state crm-sources__state--off" aria-pressed={!s.active} aria-label={`Set ${s.name} inactive`} onClick={() => setActive(s, false)}>
                          Inactive
                        </button>
                        {!s.isSystem && s.leadCount === 0 ? (
                          <Button size="sm" variant="danger-outline" onClick={() => handleRemove(s)}>
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
      {adding ? (
        <SourceModal
          onClose={() => setAdding(false)}
          onSubmit={async (body) => {
            await create.mutateAsync(body);
            setAdding(false);
            show('Lead source added.');
          }}
        />
      ) : null}
    </div>
  );
}
