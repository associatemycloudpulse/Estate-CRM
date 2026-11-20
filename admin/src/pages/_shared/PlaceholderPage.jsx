import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';

/** Temporary screen shell until the feature is fully wired to the API. */
export function PlaceholderPage({ title, subtitle, description }) {
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title={title} subtitle={subtitle} />
      <EmptyState title={`${title} is ready for data`} description={description || 'This screen is scaffolded. Connect the API next.'} />
    </div>
  );
}
