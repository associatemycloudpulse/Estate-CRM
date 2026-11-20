/** Columns of the permission matrix. Each permission key (`lead:update`) lands in the column of its action. */
export const MATRIX_COLUMNS = [
  { id: 'view', label: 'View', hint: 'See records and screens' },
  { id: 'create', label: 'Create', hint: 'Add new records' },
  { id: 'edit', label: 'Edit', hint: 'Change records. For modules with a single "manage" permission it also covers create and delete' },
  { id: 'delete', label: 'Delete', hint: 'Remove records permanently' },
];

const COLUMN_OF = {
  view: 'view',
  create: 'create',
  record: 'create',
  update: 'edit',
  manage: 'edit',
  delete: 'delete',
};

export const actionOf = (key) => key.split(':')[1] ?? key;

/** Which matrix column a key belongs to; everything else (assign, export, approve ...) goes to "More". */
export const columnOf = (key) => COLUMN_OF[actionOf(key)] ?? 'more';

/**
 * One row per permission group: its keys split by column. `more` keeps the specialised actions (assign, export,
 * approve ...) as a list, since they differ from module to module.
 */
export function buildRows(groups) {
  return groups.map((group) => {
    const cells = { view: [], create: [], edit: [], delete: [], more: [] };
    for (const key of group.keys) cells[columnOf(key)].push(key);
    return { id: group.id, label: group.label, keys: group.keys, cells };
  });
}

/** Human label for an action: `lead:reassign` -> "Reassign". */
export function actionLabel(key) {
  const text = actionOf(key).replace(/_/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
}

/** Count of granted permissions out of all, for the role summary. */
export function grantedCount(permissions, allKeys) {
  if (permissions.has('*')) return allKeys.length;
  return allKeys.filter((k) => permissions.has(k)).length;
}
