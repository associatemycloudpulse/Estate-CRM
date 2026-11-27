import { useId, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { CheckCircleFill } from 'react-bootstrap-icons';
import { blockedLabel, workloadLabel } from '@/features/agents/agentFormat';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import './OwnerPicker.css';

const SEARCH_FROM = 7; // a short list needs no search box

/** Chooses one person from a list that shows each one's role, open leads and whether they can take more. */
export function OwnerPicker({ label, people, workload, value, onChange, error }) {
  const id = useId();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = term ? people.filter((p) => `${p.name} ${p.roleName ?? ''}`.toLowerCase().includes(term)) : people;

  return (
    <fieldset className="crm-owners" role="radiogroup" aria-labelledby={`${id}-label`} aria-required="true" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="form-label" id={`${id}-label`}>
        {label}
        <span className="crm-owners__required" aria-hidden="true">
          {' '}
          *
        </span>
      </legend>
      {people.length >= SEARCH_FROM ? (
        <Form.Control type="search" aria-label="Search people" placeholder="Search by name or role..." value={search} onChange={(e) => setSearch(e.target.value)} className="crm-owners__search" />
      ) : null}
      {shown.length ? (
        <div className={`crm-owners__list${error ? ' is-invalid' : ''}`}>
          {shown.map((p) => {
            const load = workload.get(p.id);
            return (
              <label key={p.id} className={`crm-owners__item${value === p.id ? ' is-selected' : ''}`}>
                <input type="radio" className="visually-hidden" name={id} value={p.id} checked={value === p.id} onChange={() => onChange(p.id)} />
                <UserAvatar user={{ name: p.name }} size="2.25rem" />
                <span className="crm-owners__who">
                  <span className="crm-owners__name">{p.name}</span>
                  {p.roleName && p.roleName !== p.name ? <span className="crm-owners__role">{p.roleName}</span> : null}
                </span>
                {load ? (
                  <span className="crm-owners__load">
                    <span className="crm-owners__pill">{workloadLabel(load)}</span>
                    {load.canTakeLeads ? null : <span className="crm-owners__pill is-blocked">{blockedLabel(load.blockedReason)}</span>}
                  </span>
                ) : null}
                <CheckCircleFill className="crm-owners__check" aria-hidden="true" />
              </label>
            );
          })}
        </div>
      ) : (
        <p className="crm-owners__empty">{people.length ? 'No one matches this search.' : 'There is no one else to assign.'}</p>
      )}
      {error ? (
        <div className="invalid-feedback d-block" id={`${id}-error`} role="alert">
          {error}
        </div>
      ) : null}
    </fieldset>
  );
}
