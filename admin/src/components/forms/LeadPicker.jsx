import { useState } from 'react';
import ListGroup from 'react-bootstrap/ListGroup';
import { Button, SearchBar } from '@/components/ui';
import { useLeads } from '@/features/leads/hooks/useLeads';

/** Search-and-pick a lead. `value` is `{ id, name, leadCode }` or null. */
export function LeadPicker({ value, onChange, error }) {
  const [search, setSearch] = useState('');
  const results = useLeads({ search, limit: 5, page: 1, archived: 'exclude' });

  if (value) {
    return (
      <div className="crm-cluster crm-cluster--between crm-item">
        <span>
          <strong>{value.name}</strong> <span className="crm-muted">{value.leadCode}</span>
        </span>
        <Button size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--sm">
      <SearchBar ariaLabel="Search leads" placeholder="Search a lead by name, code or phone" onSearch={setSearch} minLength={2} />
      {search ? (
        results.isLoading ? (
          <p className="crm-muted crm-flush">Searching…</p>
        ) : results.data?.data.length ? (
          <ListGroup>
            {results.data.data.map((l) => (
              <ListGroup.Item key={l.id} action onClick={() => onChange({ id: l.id, name: l.name, leadCode: l.leadCode })}>
                {l.name} <span className="crm-muted">· {l.leadCode}</span>
              </ListGroup.Item>
            ))}
          </ListGroup>
        ) : (
          <p className="crm-muted crm-flush">No leads found.</p>
        )
      ) : null}
      {error ? (
        <div className="crm-small crm-danger" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
