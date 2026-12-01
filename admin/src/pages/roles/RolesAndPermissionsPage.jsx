import { useMemo, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { People, PlusLg, Shield, ShieldCheck, ShieldLock } from 'react-bootstrap-icons';
import {
  Button,
  ErrorState,
  FormField,
  LoadingSkeleton,
  Modal,
  NoticeBanner,
  PageHeader,
  StatCard,
} from '@/components/ui';
import { EditRoleModal } from '@/features/roles/components/EditRoleModal';
import { RoleEditor } from '@/features/roles/components/RoleEditor';
import {
  useCreateRole,
  useDeleteRole,
  usePermissionCatalogue,
  useRoles,
  useUpdateRole,
} from '@/features/roles/hooks/useRoles';
import './RolesPage.css';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

function NewRoleModal({ onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (name.trim().length < 2) {
      setErrors({ name: 'Enter at least 2 characters' });
      return;
    }
    try {
      await onSubmit({ name: name.trim(), permissions: [], dataScope: 'own' });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title="Create role"
      description="Start with no permissions, then open Edit permissions on the matrix."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Create role"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Role name" required error={errors.name}>
        <Form.Control value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </FormField>
    </Modal>
  );
}

/** Roles and their permission matrix. Super Admin is locked; Admin is Super-Admin-only. */
export function RolesAndPermissionsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'role:manage');
  const roles = useRoles();
  const catalogue = usePermissionCatalogue();
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const deleteRole = useDeleteRole();

  const [selectedId, setSelectedId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState(''); // '' | 'system' | 'custom', set by the summary cards
  const [dialog, setDialog] = useState(null); // { type: 'new' } | { type: 'delete', role }
  const { notice, show, clear } = useNotice();

  const list = useMemo(() => {
    const rows = roles.data?.data ?? [];
    const rank = {
      super_admin: 0,
      company_admin: 1,
      sales_manager: 2,
      sales_agent: 3,
      telecaller: 4,
      property_manager: 5,
    };
    return [...rows].sort((a, b) => (rank[a.key] ?? 100) - (rank[b.key] ?? 100) || a.name.localeCompare(b.name));
  }, [roles.data]);
  const isLocked = (r) => r.editable === false || r.key === 'super_admin';
  const shown = kind ? list.filter((r) => Boolean(r.isSystem) === (kind === 'system')) : list;
  const defaultRole = shown.find((r) => !isLocked(r)) ?? shown[0];
  const selected = shown.find((r) => r.id === selectedId) ?? defaultRole;
  const grantable = useMemo(() => new Set(permissions), [permissions]);
  const systemCount = list.filter((r) => r.isSystem).length;
  const customCount = list.length - systemCount;
  const userTotal = list.reduce((sum, r) => sum + (r.userCount ?? 0), 0);

  function openRole(id, { edit = false } = {}) {
    setSelectedId(id);
    setEditing(edit);
  }

  function showKind(next) {
    setKind(next); // "Roles" is the card that shows everything again
    setEditing(false);
  }

  async function handleCreate(body) {
    const res = await createRole.mutateAsync(body);
    setKind('');
    setSelectedId(res.data.id);
    setEditing(true);
    setDialog(null);
    show('Role created. Choose its permissions below.');
  }

  async function handleSave(id, body) {
    await updateRole.mutateAsync({ id, body });
    setEditing(false);
    show('Role updated. Changes apply on each user’s next request.');
  }

  async function handleDelete() {
    try {
      await deleteRole.mutateAsync(dialog.role.id);
      setSelectedId(null);
      setEditing(false);
      show('Role deleted.');
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  let body;
  if (roles.isLoading || catalogue.isLoading) {
    body = <LoadingSkeleton count={6} label="Loading roles" />;
  } else if (roles.isError || catalogue.isError) {
    const error = roles.error ?? catalogue.error;
    body = (
      <ErrorState
        kind={error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => {
          roles.refetch();
          catalogue.refetch();
        }}
      />
    );
  } else {
    body = (
      <div className="crm-stack crm-stack--lg">
        <div className="crm-roles-stats" aria-label="Role summary">
          <StatCard label="Roles" value={list.length} icon={<ShieldCheck />} hint="Access profiles in your company" onClick={() => showKind('')} />
          <StatCard label="System roles" value={systemCount} icon={<ShieldLock />} tone="info" hint="Built in, name locked" active={kind === 'system'} onClick={() => showKind('system')} />
          <StatCard label="Custom roles" value={customCount} icon={<Shield />} tone="warning" hint="Created by your team" active={kind === 'custom'} onClick={() => showKind('custom')} />
          <StatCard label="Users covered" value={userTotal} icon={<People />} tone="success" hint="Staff holding a role" />
        </div>

        <div className="crm-roles-layout">
          <Card body className="crm-stack crm-no-hover crm-roles-list">
            <div className="crm-roles-list__title">
              <h2 className="crm-title-md">Roles</h2>
              <span className="crm-roles-list__count">
                {shown.length} {shown.length === 1 ? 'role' : 'roles'}
              </span>
            </div>
            <div className="table-responsive">
              <Table className="crm-table crm-table--scroll" aria-label="Roles">
                <thead>
                  <tr>
                    <th scope="col">Role</th>
                    <th scope="col">Users</th>
                    {canManage ? <th scope="col">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const selectedRow = r.id === selected?.id;
                    const locked = isLocked(r);
                    return (
                      <tr
                        key={r.id}
                        className={selectedRow ? 'is-selected' : undefined}
                        onClick={() => openRole(r.id, { edit: false })}
                      >
                        <td>
                          <button
                            type="button"
                            className="btn btn-link p-0 text-start text-decoration-none crm-roles-list__name"
                            aria-current={selectedRow ? 'true' : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              openRole(r.id, { edit: false });
                            }}
                          >
                            {r.name}
                          </button>
                        </td>
                        <td className="crm-num">{r.userCount}</td>
                        {canManage ? (
                          <td>
                            <Button
                              size="sm"
                              className="crm-roles-list__edit"
                              disabled={locked}
                              onClick={(e) => {
                                e.stopPropagation();
                                openRole(r.id, { edit: !locked });
                              }}
                            >
                              Edit
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          </Card>

          {selected ? (
            <RoleEditor
              key={`${selected.id}-${selected.updatedAt}`}
              role={selected}
              groups={catalogue.data.data.groups}
              canManage={canManage}
              onEdit={() => setEditing(true)}
            />
          ) : null}
        </div>

        {editing && selected && !isLocked(selected) ? (
          <EditRoleModal
            key={`edit-${selected.id}-${selected.updatedAt}`}
            role={selected}
            groups={catalogue.data.data.groups}
            grantable={grantable}
            onClose={() => setEditing(false)}
            onSave={handleSave}
            onDelete={(role) => {
              setEditing(false);
              setDialog({ type: 'delete', role });
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        eyebrow="People"
        title="Roles & permissions"
        subtitle="Manage roles, permission matrices and data access."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ type: 'new' })}>
              Create role
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      {body}

      {dialog?.type === 'new' ? <NewRoleModal onClose={() => setDialog(null)} onSubmit={handleCreate} /> : null}
      {dialog?.type === 'delete' ? (
        <Modal
          open
          title={`Delete ${dialog.role.name}?`}
          description="Roles still assigned to users cannot be deleted. Reassign those users first."
          onClose={() => setDialog(null)}
          onSubmit={handleDelete}
          submitText="Delete role"
        />
      ) : null}
    </div>
  );
}
