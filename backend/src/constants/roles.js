export const SYSTEM_ROLES = {
  SUPER_ADMIN: 'super_admin',
  COMPANY_ADMIN: 'company_admin',
  SALES_MANAGER: 'sales_manager',
  SALES_AGENT: 'sales_agent',
  TELECALLER: 'telecaller',
  PROPERTY_MANAGER: 'property_manager',
};

const AGENT_BASE = [
  'dashboard:view',
  'lead:view',
  'lead:create',
  'lead:update',
  'followup:view',
  'followup:manage',
  'notification:view',
  'project:view',
  'property:view',
  'sitevisit:view',
  'sitevisit:manage',
  'booking:view',
  'booking:create',
  'payment:view',
  'communication:view',
  'communication:send',
];

/**
 * Roles every company starts with. super_admin is the owner: always `*`, never editable, and the only role that may
 * edit company_admin or its users. company_admin starts with `*` too, but the super admin can change it.
 */
export const isSuperAdminKey = (key) => key === SYSTEM_ROLES.SUPER_ADMIN;

export const DEFAULT_ROLES = [
  { key: SYSTEM_ROLES.SUPER_ADMIN, name: 'Super Admin', permissions: ['*'], dataScope: 'company' },
  { key: SYSTEM_ROLES.COMPANY_ADMIN, name: 'Admin', permissions: ['*'], dataScope: 'company' },
  {
    key: SYSTEM_ROLES.SALES_MANAGER,
    name: 'Sales Manager',
    permissions: [
      ...AGENT_BASE,
      'lead:archive',
      'lead:delete',
      'lead:assign',
      'lead:reassign',
      'lead:merge',
      'lead:export',
      'lead:import',
      'user:view',
      'team:view',
      'report:view',
      'booking:confirm',
      'booking:cancel',
      'booking:approve',
      'payment:record',
      'template:manage',
      'adspend:manage',
      'campaign:view',
      'campaign:manage',
    ],
    dataScope: 'team',
  },
  { key: SYSTEM_ROLES.SALES_AGENT, name: 'Sales Agent', permissions: AGENT_BASE, dataScope: 'own' },
  { key: SYSTEM_ROLES.TELECALLER, name: 'Telecaller', permissions: AGENT_BASE, dataScope: 'own' },
  {
    key: SYSTEM_ROLES.PROPERTY_MANAGER,
    name: 'Property Manager',
    permissions: [
      'dashboard:view',
      'notification:view',
      'report:view',
      'project:view',
      'project:manage',
      'project:archive',
      'property:view',
      'property:manage',
      'property:archive',
      'property:price',
      'sitevisit:view',
      'booking:view',
      'payment:view',
    ],
    dataScope: 'company',
  },
];
