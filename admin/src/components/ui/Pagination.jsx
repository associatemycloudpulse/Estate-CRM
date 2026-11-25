import BootstrapPagination from 'react-bootstrap/Pagination';

function pageWindow(page, totalPages) {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(`gap-${p}`);
    out.push(p);
  });
  return out;
}

/**
 * Server-side pagination footer. Pass the API `meta` ({ page, limit, total, totalPages }).
 */
import './Pagination.css';

export function Pagination({ meta, onPageChange, className = '', noun }) {
  if (!meta || meta.total === 0) return null;
  const { page, limit, total, totalPages } = meta;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  // Optional plural noun ("notifications"): "Showing 1–6 of 6 notifications" (singular for a total of 1).
  const unit = noun ? ` ${total === 1 && noun.endsWith('s') ? noun.slice(0, -1) : noun}` : '';

  return (
    <div className={`crm-pagination ${className}`}>
      <p className="crm-pagination__summary" aria-live="polite">
        Showing {from}–{to} of {total}
        {unit}
      </p>
      {totalPages > 1 ? (
        <BootstrapPagination className="crm-pagination__pages" size="sm" aria-label="Pagination">
          <BootstrapPagination.Prev disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page" />
          {pageWindow(page, totalPages).map((p) =>
            typeof p === 'string' ? (
              <BootstrapPagination.Ellipsis key={p} disabled />
            ) : (
              <BootstrapPagination.Item key={p} active={p === page} onClick={() => onPageChange(p)} aria-label={`Page ${p}`}>
                {p}
              </BootstrapPagination.Item>
            ),
          )}
          <BootstrapPagination.Next disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page" />
        </BootstrapPagination>
      ) : null}
    </div>
  );
}
