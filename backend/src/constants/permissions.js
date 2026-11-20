/** Permission catalogue — roles store a subset (or `*`). */
export const PERMISSIONS = [
  'dashboard:view',
  'lead:view',
  'lead:create',
  'lead:update',
  'lead:archive',
  'lead:delete',
  'lead:assign',
  'lead:reassign',
  'lead:export',
  'lead:import',
  'lead:merge',
  'followup:view',
  'followup:manage',
  'user:view',
  'user:manage',
  'team:view',
  'team:manage',
  'role:view',
  'role:manage',
  'settings:view',
  'settings:manage',
  'report:view',
  'audit:view',
  'notification:view',
  'project:view',
  'project:manage',
  'project:archive',
  'property:view',
  'property:manage',
  'property:archive',
  'property:price',
  'sitevisit:view',
  'sitevisit:manage',
  'booking:view',
  'booking:create',
  'booking:confirm',
  'booking:cancel',
  'booking:approve',
  'payment:view',
  'payment:record',
  'payment:approve',
  'communication:view',
  'communication:send',
  'template:manage',
  'campaign:view',
  'campaign:manage',
  'integration:manage',
  'adspend:manage',
  'automation:view',
  'automation:manage',
  'file:view_sensitive',
  'audit:export',
];

export const ADMIN_PERMISSIONS = ['*'];

/**
 * Roles carry the version of the permission catalogue they were last brought up to. The permission splits below are
 * applied to a role ONCE (when its version is older than this); after that the role belongs to the administrator, and
 * a permission they remove stays removed. Raise this number when adding a new entry to PERMISSION_SPLITS.
 */
export const PERMISSIONS_VERSION = 6;

/**
 * Finer permissions split out of a broader one. A role that already held `from` receives `add`, so
 * splitting a permission never takes access away from an existing role. Used by backfillPermissions.
 */
export const PERMISSION_SPLITS = [
  { from: ['lead:update'], add: ['lead:archive', 'lead:delete'] },
  { from: ['lead:assign'], add: ['lead:reassign'] },
  { from: ['lead:update', 'lead:assign'], add: ['lead:merge'] }, // merging used to need both
  { from: ['project:manage'], add: ['project:archive'] },
  { from: ['property:manage'], add: ['property:archive'] },
  // `since`: the catalogue version that introduced the split. Roles already at or above it are left alone.
  { from: ['property:manage'], add: ['property:price'], since: 2 },
  // Campaigns went to whoever already managed message templates.
  { from: ['template:manage'], add: ['campaign:view', 'campaign:manage'], since: 3 },
  // Recording ad spend went to whoever already ran campaigns.
  { from: ['template:manage'], add: ['adspend:manage'], since: 4 },
  // Automation rules went to whoever already administers company settings.
  { from: ['settings:manage'], add: ['automation:view', 'automation:manage'], since: 5 },
  // ID proofs and agreements went to whoever could already approve bookings; exporting the audit trail to whoever could view it.
  { from: ['booking:approve'], add: ['file:view_sensitive'], since: 6 },
  { from: ['audit:view'], add: ['audit:export'], since: 6 },
];

/** Grouped for the roles editor UI. Every key must also appear in PERMISSIONS. */
export const PERMISSION_GROUPS = [
  { id: 'dashboard', label: 'Dashboard', keys: ['dashboard:view'] },
  {
    id: 'leads',
    label: 'Leads',
    keys: [
      'lead:view',
      'lead:create',
      'lead:update',
      'lead:archive',
      'lead:delete',
      'lead:assign',
      'lead:reassign',
      'lead:merge',
      'lead:export',
      'lead:import',
    ],
  },
  { id: 'followups', label: 'Follow-ups', keys: ['followup:view', 'followup:manage'] },
  { id: 'users', label: 'Users', keys: ['user:view', 'user:manage'] },
  { id: 'teams', label: 'Teams', keys: ['team:view', 'team:manage'] },
  { id: 'roles', label: 'Roles', keys: ['role:view', 'role:manage'] },
  { id: 'settings', label: 'Settings', keys: ['settings:view', 'settings:manage'] },
  { id: 'reports', label: 'Reports & audit', keys: ['report:view', 'audit:view', 'audit:export', 'adspend:manage'] },
  { id: 'notifications', label: 'Notifications', keys: ['notification:view'] },
  { id: 'projects', label: 'Projects', keys: ['project:view', 'project:manage', 'project:archive'] },
  { id: 'properties', label: 'Properties', keys: ['property:view', 'property:manage', 'property:archive', 'property:price'] },
  { id: 'sitevisits', label: 'Site visits', keys: ['sitevisit:view', 'sitevisit:manage'] },
  {
    id: 'bookings',
    label: 'Bookings',
    keys: ['booking:view', 'booking:create', 'booking:confirm', 'booking:cancel', 'booking:approve'],
  },
  { id: 'payments', label: 'Payments', keys: ['payment:view', 'payment:record', 'payment:approve'] },
  { id: 'communications', label: 'Communications', keys: ['communication:view', 'communication:send', 'template:manage', 'campaign:view', 'campaign:manage'] },
  { id: 'integrations', label: 'Integrations', keys: ['integration:manage'] },
  { id: 'automation', label: 'Automation', keys: ['automation:view', 'automation:manage'] },
  { id: 'files', label: 'Sensitive files', keys: ['file:view_sensitive'] },
];

export function isAssignablePermission(key) {
  return PERMISSIONS.includes(key);
}
