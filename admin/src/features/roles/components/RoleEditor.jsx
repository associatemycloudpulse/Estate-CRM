import { useMemo, useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Search } from 'react-bootstrap-icons';
import { Button, StatusBadge } from '@/components/ui';
import { PermissionMatrix } from '@/features/roles/components/PermissionMatrix';
import { grantedCount } from '@/features/roles/permissionMatrix';

export const SCOPES = [
  { value: 'own', label: 'Own records only' },
  { value: 'team', label: "Own and team's records" },
  { value: 'branch', label: 'Branch records' },
  { value: 'company', label: 'All company records' },
];

function roleDescription(role) {
  if (role.key === 'super_admin') return 'Owner of the company. Full access, and the only role that can change Admin.';
  if (role.key === 'company_admin') return 'Full company access by default. Only the Super Admin can change this role.';
  const scope = SCOPES.find((s) => s.value === role.dataScope)?.label ?? role.dataScope;
  if (role.isSystem) return `Built-in role · ${scope}.`;
  return `Custom role · ${scope}.`;
}

/**
 * Read-only permission panel for the selected role. Editing opens EditRoleModal via `onEdit`.
 */
export function RoleEditor({ role, groups, canManage, onEdit }) {
  const locked = role.editable === false || role.key === 'super_admin';
  const canEdit = canManage && !locked;
  const [filter, setFilter] = useState('');
  const allKeys = useMemo(() => groups.flatMap((g) => g.keys), [groups]);
  const permissions = useMemo(() => new Set(role.permissions), [role.permissions]);
  const shownGroups = useMemo(
    () => groups.filter((g) => !filter.trim() || g.label.toLowerCase().includes(filter.trim().toLowerCase())),
    [groups, filter],
  );
  const isAll = permissions.has('*');
  const granted = grantedCount(permissions, allKeys);

  return (
    <Card body className="crm-stack crm-role-editor crm-no-hover">
      <div className="crm-role-editor__head">
        <div className="crm-role-editor__titles">
          <div className="crm-cluster crm-cluster--nowrap">
            <h2 className="crm-title-md">Permissions — {role.name}</h2>
            {role.isSystem ? (
              <StatusBadge tone="neutral" size="sm" dot={false}>
                System
              </StatusBadge>
            ) : (
              <StatusBadge tone="accent" size="sm" dot={false}>
                Custom
              </StatusBadge>
            )}
          </div>
          <p className="crm-role-editor__blurb">{roleDescription(role)}</p>
          <p className="crm-muted crm-small crm-flush">
            {granted} of {allKeys.length} permissions · {role.userCount}{' '}
            {role.userCount === 1 ? 'user' : 'users'}
          </p>
        </div>
        {canEdit ? (
          <Button variant="primary" onClick={onEdit}>
            Edit permissions
          </Button>
        ) : null}
        {locked ? (
          <StatusBadge tone="info" size="sm" dot={false}>
            Locked
          </StatusBadge>
        ) : null}
      </div>

      {locked ? (
        <div className="alert alert-info crm-flush" role="status">
          {role.key === 'super_admin'
            ? 'Super Admin always has full access and cannot be edited by anyone.'
            : `${role.name} can only be changed by the Super Admin.`}{' '}
          Pick another role from the list to change permissions.
        </div>
      ) : null}

      <div className="crm-role-editor__toolbar">
        <div className="crm-global-search crm-role-editor__search">
          <Search className="crm-global-search__icon" aria-hidden="true" />
          <input
            type="search"
            className="crm-global-search__input"
            placeholder="Find a module"
            aria-label="Find a module"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      {shownGroups.length ? (
        <PermissionMatrix
          roleId={role.id}
          groups={shownGroups}
          permissions={permissions}
          isAll={isAll}
          readOnly
          canSet={() => false}
          onSetMany={() => {}}
        />
      ) : (
        <div className="crm-muted crm-small">No module matches “{filter}”.</div>
      )}
    </Card>
  );
}
