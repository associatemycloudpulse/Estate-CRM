import { useEffect, useRef } from 'react';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { MATRIX_COLUMNS, actionLabel, buildRows } from '@/features/roles/permissionMatrix';
import './PermissionMatrix.css';

/** A checkbox that can show the "some selected" state. */
function TriCheck({ checked, indeterminate, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate) && !checked;
  }, [indeterminate, checked]);
  return <Form.Check.Input ref={ref} type="checkbox" checked={checked} {...props} />;
}

/**
 * Modules down the side, View / Create / Edit / Delete across the top, plus a "More" column for specialised
 * actions (assign, export, approve ...). Column headers and the "All" column tick a whole column or row at once.
 * `canSet(key)` says whether the current user may change that permission; the rest are shown but disabled.
 */
export function PermissionMatrix({
  roleId,
  groups,
  permissions,
  isAll,
  readOnly,
  canSet,
  onSetMany,
  ariaLabel = 'Permission matrix',
}) {
  const rows = buildRows(groups);
  const has = (key) => isAll || permissions.has(key);
  const editable = (keys) => (readOnly ? [] : keys.filter(canSet));

  function summary(keys) {
    const usable = editable(keys);
    const on = keys.filter(has).length;
    return {
      usable,
      checked: keys.length > 0 && on === keys.length,
      indeterminate: on > 0 && on < keys.length,
    };
  }

  function toggleKeys(keys, nextChecked) {
    onSetMany(editable(keys), nextChecked);
  }

  return (
    <div className="table-responsive crm-matrix">
      <Table className="crm-table crm-table--scroll" aria-label={ariaLabel}>
        <thead>
          <tr>
            <th scope="col">Module</th>
            {MATRIX_COLUMNS.map((col) => {
              const keys = rows.flatMap((r) => r.cells[col.id]);
              const s = summary(keys);
              return (
                <th key={col.id} scope="col" className="crm-matrix__col" title={col.hint}>
                  <label className="crm-matrix__head">
                    {keys.length ? (
                      <TriCheck
                        checked={s.checked}
                        indeterminate={s.indeterminate}
                        disabled={!s.usable.length}
                        aria-label={`Select every module for ${col.label}`}
                        onChange={(e) => toggleKeys(keys, e.target.checked)}
                      />
                    ) : null}
                    <span>{col.label}</span>
                  </label>
                </th>
              );
            })}
            <th scope="col">More actions</th>
            <th scope="col" className="crm-matrix__col">
              All
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const all = summary(row.keys);
            return (
              <tr key={row.id}>
                <th scope="row" className="crm-matrix__module">
                  {row.label}
                </th>
                {MATRIX_COLUMNS.map((col) => {
                  const key = row.cells[col.id][0];
                  return (
                    <td key={col.id} className="crm-matrix__cell">
                      {key ? (
                        <Form.Check.Input
                          type="checkbox"
                          id={`${roleId}-${key}`}
                          aria-label={`${row.label}: ${actionLabel(key)}`}
                          checked={has(key)}
                          disabled={readOnly || !canSet(key)}
                          onChange={(e) => toggleKeys([key], e.target.checked)}
                        />
                      ) : (
                        <span className="crm-matrix__none" aria-hidden="true">
                          –
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="crm-matrix__more">
                  {row.cells.more.length ? (
                    <div className="crm-matrix__chips">
                      {row.cells.more.map((key) => (
                        <label key={key} className={`crm-matrix__chip ${has(key) ? 'is-on' : ''}`}>
                          <Form.Check.Input
                            type="checkbox"
                            id={`${roleId}-${key}`}
                            aria-label={`${row.label}: ${actionLabel(key)}`}
                            checked={has(key)}
                            disabled={readOnly || !canSet(key)}
                            onChange={(e) => toggleKeys([key], e.target.checked)}
                          />
                          {actionLabel(key)}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <span className="crm-matrix__none" aria-hidden="true">
                      –
                    </span>
                  )}
                </td>
                <td className="crm-matrix__cell">
                  <TriCheck
                    checked={all.checked}
                    indeterminate={all.indeterminate}
                    disabled={!all.usable.length}
                    aria-label={`${row.label}: all permissions`}
                    onChange={(e) => toggleKeys(row.keys, e.target.checked)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
