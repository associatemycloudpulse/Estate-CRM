import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StatusBadge } from '@/components/ui';
import { TemplateFormModal } from '@/features/communications/components/TemplateFormModal';
import { useCheckTemplateStatus, useCreateTemplate, useDeleteTemplate, useTemplates, useUpdateTemplate } from '@/features/communications/hooks/useCommunications';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

const channelLabel = (c) => (c === 'email' ? 'Email' : 'WhatsApp');

/** Reusable WhatsApp and email text. Anyone who can use Communications can read them; only template managers edit. */
export function TemplatesPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'template:manage');
  const [channel, setChannel] = useState('');
  const templates = useTemplates(channel ? { channel } : {});
  const create = useCreateTemplate();
  const update = useUpdateTemplate();
  const remove = useDeleteTemplate();
  const check = useCheckTemplateStatus();
  const [checking, setChecking] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'new' | 'edit' | 'delete', template }
  const { notice, show, clear } = useNotice();
  const close = () => setDialog(null);

  /** Asks WhatsApp (through the server) what it decided about the template, and shows the answer or why it could not. */
  async function checkStatus(t) {
    setChecking(t.id);
    try {
      const res = await check.mutateAsync(t.id);
      show(`${t.name}: ${res.data.approval.status === 'approved' ? 'approved by WhatsApp' : res.data.approval.status}.`, res.data.approval.status === 'approved' ? 'success' : 'warning');
    } catch (error) {
      show(error.message, 'danger');
    } finally {
      setChecking(null);
    }
  }

  let body;
  if (templates.isLoading) body = <LoadingSkeleton count={4} label="Loading templates" />;
  else if (templates.isError) body = <ErrorState kind={templates.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => templates.refetch()} retrying={templates.isFetching} />;
  else if (!templates.data.data.length) {
    body = <EmptyState title="No templates yet" description="Create reusable messages for WhatsApp and email." />;
  } else {
    body = (
      <div className="table-responsive">
        <Table hover className="crm-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Channel</th>
              <th scope="col">Message</th>
              <th scope="col">Status</th>
              {canManage ? <th scope="col" className="crm-end">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {templates.data.data.map((t) => (
              <tr key={t.id}>
                <td className="crm-strong">{t.name}</td>
                <td>{channelLabel(t.channel)}</td>
                <td className="crm-min-0">
                  {t.subject ? <div className="crm-small crm-strong">{t.subject}</div> : null}
                  <div className="crm-small crm-muted crm-truncate">{t.body}</div>
                  {t.whatsappTemplateName ? (
                    <div className="crm-small crm-muted crm-cluster crm-cluster--tight">
                      <span>WhatsApp template: {t.whatsappTemplateName} ({t.language})</span>
                      {t.approval ? <StatusBadge domain="templateApproval" value={t.approval.status} size="sm" title={t.approval.reason ?? undefined} /> : null}
                    </div>
                  ) : null}
                  {t.approval?.reason ? <div className="crm-small crm-danger">{t.approval.reason}</div> : null}
                </td>
                <td>
                  <StatusBadge tone={t.active ? 'success' : 'neutral'}>{t.active ? 'Active' : 'Off'}</StatusBadge>
                </td>
                {canManage ? (
                  <td className="crm-end">
                    <div className="crm-cluster crm-cluster--inline">
                      {t.approval ? (
                        <Button size="sm" onClick={() => checkStatus(t)} loading={checking === t.id} aria-label={`Check WhatsApp status of ${t.name}`}>
                          Check status
                        </Button>
                      ) : null}
                      <Button size="sm" onClick={() => setDialog({ kind: 'edit', template: t })} aria-label={`Edit ${t.name}`}>
                        Edit
                      </Button>
                      <Button size="sm" variant="danger-outline" onClick={() => setDialog({ kind: 'delete', template: t })} aria-label={`Delete ${t.name}`}>
                        Delete
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Message templates"
        subtitle="Reusable WhatsApp and email text with placeholders such as {{firstName}}."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg aria-hidden />} onClick={() => setDialog({ kind: 'new' })}>
              New template
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      <Card body className="crm-stack">
        <Form.Select aria-label="Filter by channel" value={channel} onChange={(e) => setChannel(e.target.value)} className="crm-fit">
          <option value="">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">Email</option>
        </Form.Select>
        {body}
      </Card>

      {dialog?.kind === 'new' ? (
        <TemplateFormModal
          onClose={close}
          onSubmit={async (values) => {
            await create.mutateAsync(values);
            close();
            show('Template created.');
          }}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <TemplateFormModal
          template={dialog.template}
          onClose={close}
          onSubmit={async (values) => {
            await update.mutateAsync({ id: dialog.template.id, body: values });
            close();
            show('Template updated.');
          }}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <Modal
          open
          title={`Delete ${dialog.template.name}?`}
          description="Messages already sent keep their text. This cannot be undone."
          onClose={close}
          submitText="Delete"
          onSubmit={async () => {
            try {
              await remove.mutateAsync(dialog.template.id);
              show('Template deleted.');
            } catch (error) {
              show(error.message, 'danger');
            }
            close();
          }}
        />
      ) : null}
    </div>
  );
}
