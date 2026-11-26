import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FormField } from '@/components/ui';
import { AsyncSelect } from '@/components/forms/AsyncSelect';
import { assigneesQuery, useAssignees } from '@/features/follow-ups/hooks/useFollowUps';

const details = (person) => [person.roleName, person.teamName, 'Active'].filter(Boolean).join(' · ');
const matches = (person, text) => [person.name, person.roleName, person.teamName].some((v) => v?.toLowerCase().includes(text));

/** "Rahul Sharma · Telecaller": the closed field names the person and their role. */
const toOption = (person) => ({
  value: person.id,
  label: person.roleName ? `${person.name} · ${person.roleName}` : person.name,
  description: details(person),
});

/**
 * "Assigned to": a searchable list of the people the signed-in user may give a task to (the server decides who).
 * `value` is a user id, or '' for the default: the lead's owner (else me) for a new task, the current person when editing.
 * `current` is `{ id, name }` of the task being edited.
 */
export function AssigneeSelect({ value, onChange, leadId, current, error }) {
  const queryClient = useQueryClient();
  const assignees = useAssignees(leadId);
  const people = assignees.data?.data;
  const auto = assignees.data?.auto;

  const defaultOption = useMemo(() => {
    if (current) return { value: '', label: 'Keep current assignee', description: current.name ?? undefined };
    const description = auto?.problem ?? (auto?.name ? `Goes to ${auto.name}` : undefined);
    return { value: '', label: 'Auto: Lead Owner (if none, assign to me)', description };
  }, [auto, current]);

  const known = useMemo(() => {
    const list = (people ?? []).map(toOption);
    // The person a task already belongs to may no longer be selectable (inactive, or outside your team).
    if (current?.id && people && !people.some((p) => p.id === current.id)) {
      list.push({ value: current.id, label: `${current.name ?? 'Current assignee'} (not available for new tasks)` });
    }
    return [defaultOption, ...list];
  }, [people, current, defaultOption]);

  async function loadOptions(search) {
    const result = await queryClient.fetchQuery(assigneesQuery(leadId));
    const text = search.trim().toLowerCase();
    const found = result.data.filter((p) => !text || matches(p, text)).map(toOption);
    return text ? found : [defaultOption, ...found];
  }

  // With no explicit choice, a new task cannot be saved while the lead owner is unable to take it: say so at once.
  const problem = !current && !value ? auto?.problem : null;

  return (
    <FormField label="Assigned to" error={error ?? problem ?? undefined} className="crm-form-field--flush">
      {(control) => (
        <AsyncSelect
          key={leadId ?? 'general'}
          inputProps={control}
          value={value}
          onChange={(next) => onChange(next ?? '')}
          loadOptions={loadOptions}
          knownOptions={known}
          clearable={Boolean(value)}
          debounceMs={150}
          placeholder={assignees.isLoading ? 'Loading people…' : 'Search by name, role or team'}
          noResultsText="No one matches that name, role or team"
        />
      )}
    </FormField>
  );
}
