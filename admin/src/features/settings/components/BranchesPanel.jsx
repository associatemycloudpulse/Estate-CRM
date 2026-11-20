import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, ConfirmDialog, DataTable, FormField, Modal, StatusBadge } from '@/components/ui';
import { useBranches, useCreateBranch, useDeleteBranch, useUpdateBranch } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';

const EMPTY = { name: '', code: '', city: '', address: '', phone: '' };

function BranchModal({ branch, onClose, onSaved }) {
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const [values, setValues] = useState(branch ? { name: branch.name, code: branch.code ?? '', city: branch.city, address: branch.address ?? '', phone: branch.phone ?? '' } : EMPTY);
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function submit() {
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    if (values.city.trim().length < 2) found.city = 'Enter the city';
    setErrors(found);
    if (Object.keys(found).length) throw new Error('Check the highlighted fields');
    const body = { name: values.name.trim(), code: values.code.trim() || null, city: values.city.trim(), address: values.address.trim() || null, phone: values.phone.trim() || null };
    try {
      if (branch) await update.mutateAsync({ id: branch.id, body });
      else await create.mutateAsync(body);
      onSaved(branch ? 'Branch updated.' : 'Branch added.');
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      throw error;
    }
  }

  return (
    <Modal open title={branch ? `Edit ${branch.name}` : 'Add branch'} onClose={onClose} onSubmit={submit} submitText={branch ? 'Save branch' : 'Add branch'}>
      <div className="crm-grid">
        {errors._form ? <div className="crm-col-12 alert alert-danger crm-flush">{errors._form}</div> : null}
        <div className="crm-col-sm-8"><FormField label="Branch name" required error={errors.name}><Form.Control value={values.name} onChange={set('name')} maxLength={80} /></FormField></div>
        <div className="crm-col-sm-4"><FormField label="Code" optional error={errors.code}><Form.Control value={values.code} onChange={set('code')} maxLength={12} /></FormField></div>
        <div className="crm-col-sm-6"><FormField label="City" required error={errors.city}><Form.Control value={values.city} onChange={set('city')} maxLength={80} /></FormField></div>
        <div className="crm-col-sm-6"><FormField label="Phone" optional><Form.Control value={values.phone} onChange={set('phone')} maxLength={30} /></FormField></div>
        <div className="crm-col-12"><FormField label="Address" optional><Form.Control value={values.address} onChange={set('address')} maxLength={200} /></FormField></div>
      </div>
    </Modal>
  );
}

/** The company's offices. Teams are placed in a branch from the Teams page; a branch with teams can only be deactivated. */
export function BranchesPanel({ canManage }) {
  const branches = useBranches();
  const update = useUpdateBranch();
  const remove = useDeleteBranch();
  const { show } = useNotice();
  const [editing, setEditing] = useState(null); // null | 'new' | branch
  const [removing, setRemoving] = useState(null);
  const rows = branches.data?.data ?? [];

  const columns = [
    { key: 'name', header: 'Branch', render: (b) => <div className="crm-stack crm-stack--xs"><span className="crm-strong crm-cell-wrap">{b.name}</span>{b.code ? <span className="crm-small crm-muted">{b.code}</span> : null}</div> },
    { key: 'city', header: 'City', render: (b) => <span className="crm-cell-wrap">{[b.city, b.address].filter(Boolean).join(' · ')}</span> },
    { key: 'teams', header: 'Teams', render: (b) => b.teamCount },
    { key: 'status', header: 'Status', render: (b) => <StatusBadge tone={b.status === 'active' ? 'success' : 'neutral'}>{b.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge> },
    {
      key: 'ops',
      header: '',
      align: 'end',
      render: (b) =>
        canManage ? (
          <div className="crm-cluster crm-cluster--end crm-cluster--nowrap">
            <Button size="sm" onClick={() => setEditing(b)}>Edit</Button>
            <Button size="sm" onClick={() => update.mutate({ id: b.id, body: { status: b.status === 'active' ? 'inactive' : 'active' } }, { onError: (e) => show(e.message, 'danger') })}>
              {b.status === 'active' ? 'Deactivate' : 'Activate'}
            </Button>
            <Button size="sm" variant="danger-outline" disabled={b.teamCount > 0} title={b.teamCount ? 'Move its teams first' : undefined} onClick={() => setRemoving(b)} aria-label={`Delete ${b.name}`}>
              Delete
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <Card body className="crm-stack">
      <div className="crm-cluster crm-cluster--between">
        <p className="crm-muted crm-flush">Offices of the company. A team belongs to one branch.</p>
        {canManage ? <Button variant="primary" icon={<PlusLg aria-hidden />} onClick={() => setEditing('new')}>Add branch</Button> : null}
      </div>
      <DataTable caption="Branches" columns={columns} rows={rows} loading={branches.isLoading} error={branches.isError ? branches.error : null} onRetry={() => branches.refetch()} emptyTitle="No branches yet" emptyDescription="Add the offices your teams work from." maxHeight="28rem" />
      {editing ? <BranchModal branch={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(message) => { setEditing(null); show(message); }} /> : null}
      {removing ? (
        <ConfirmDialog title={`Delete ${removing.name}?`} description="Only a branch without teams can be deleted." confirmText="Delete branch" danger onClose={() => setRemoving(null)} onConfirm={async () => { await remove.mutateAsync(removing.id); show('Branch deleted.'); }} />
      ) : null}
    </Card>
  );
}
