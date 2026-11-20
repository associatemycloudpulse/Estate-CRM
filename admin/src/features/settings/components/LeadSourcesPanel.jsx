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

  async function toggle(source) {
    try {
      await update.mutateAsync({ id: source.id, body: { active: !source.active } });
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
      {canManage ? (
        <div>
          <Button variant="primary" icon={<PlusLg />} onClick={() => setAdding(true)}>
            Add source
          </Button>
        </div>
      ) : null}
      <div className="table-responsive">
        <Table hover className="crm-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Channel</th>
              <th scope="col">Leads</th>
              <th scope="col">Status</th>
              {canManage ? (
                <th scope="col" className="crm-end">
                  Actions
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {sources.data.data.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className="crm-strong">{s.name}</span>
                  {s.isSystem ? <span className="crm-ms-2 crm-small crm-muted">System</span> : null}
                </td>
                <td>{channelLabel(s.channel)}</td>
                <td>{s.leadCount}</td>
                <td>
                  <StatusBadge tone={s.active ? 'success' : 'neutral'} size="sm">
                    {s.active ? 'Active' : 'Inactive'}
                  </StatusBadge>
                </td>
                {canManage ? (
                  <td className="crm-end">
                    <div className="crm-cluster crm-cluster--inline">
                      <Button size="sm" onClick={() => toggle(s)}>
                        {s.active ? 'Deactivate' : 'Activate'}
                      </Button>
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
