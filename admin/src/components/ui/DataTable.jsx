import Table from 'react-bootstrap/Table';
import { ArrowDown, ArrowUp } from 'react-bootstrap-icons';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { LoadingSkeleton } from './LoadingSkeleton';

/**
 * Reusable table with its loading, empty and error states built in.
 *
 * columns: [{ key, header, render?(row), align?: 'start'|'end'|'center', sortable?: boolean, className? }]
 * sort / onSortChange: server-side sorting in the API's form ("name" ascending, "-name" descending). Only
 * columns marked `sortable` get a clickable header; the table never reorders rows itself.
 * Pagination stays with the page (use the Pagination component under the table).
 * maxHeight (e.g. '28rem'): when set, the table scrolls inside that height and its header row stays in view, so a long
 * list does not stretch the page. Leave it unset for the normal, page-length table.
 */
export function DataTable({
  columns,
  rows,
  rowKey = (row) => row.id,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'Nothing to show',
  emptyDescription,
  emptyAction,
  sort,
  onSortChange,
  onRowClick,
  caption,
  loadingLabel = 'Loading',
  maxHeight,
}) {
  if (loading) return <LoadingSkeleton count={5} label={loadingLabel} />;
  if (error) return <ErrorState kind={error.status === 403 ? 'forbidden' : 'error'} onRetry={onRetry} />;
  if (!rows?.length) return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;

  const direction = (key) => (sort === key ? 'ascending' : sort === `-${key}` ? 'descending' : 'none');
  const nextSort = (key) => (sort === key ? `-${key}` : key); // ascending first, then descending

  return (
    <div
      className={`table-responsive${maxHeight ? ' crm-table-scroll' : ''}`}
      style={maxHeight ? { maxHeight } : undefined}
      // A box that scrolls must be reachable by keyboard.
      tabIndex={maxHeight ? 0 : undefined}
      role={maxHeight ? 'region' : undefined}
      aria-label={maxHeight ? (caption ?? 'Table') : undefined}
    >
      <Table hover={Boolean(onRowClick)} className="crm-table">
        {caption ? <caption className="visually-hidden">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`${col.align === 'end' ? 'crm-end' : col.align === 'center' ? 'crm-center' : ''} ${col.className ?? ''}`.trim()}
                aria-sort={col.sortable ? direction(col.key) : undefined}
              >
                {col.sortable && onSortChange ? (
                  <button type="button" className="btn btn-link crm-sort-btn" onClick={() => onSortChange(nextSort(col.key))}>
                    {col.header}
                    {direction(col.key) === 'ascending' ? <ArrowUp aria-hidden="true" className="crm-ms-1" /> : null}
                    {direction(col.key) === 'descending' ? <ArrowDown aria-hidden="true" className="crm-ms-1" /> : null}
                  </button>
                ) : (
                  col.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => (e.key === 'Enter' ? onRowClick(row) : undefined) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              className={onRowClick ? 'crm-row-clickable' : undefined}
            >
              {columns.map((col) => (
                <td key={col.key} className={`${col.align === 'end' ? 'crm-end' : col.align === 'center' ? 'crm-center' : ''} ${col.className ?? ''}`.trim()}>
                  {col.render ? col.render(row) : (row[col.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
