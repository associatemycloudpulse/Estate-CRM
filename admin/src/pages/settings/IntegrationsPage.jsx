import { useState } from 'react';
import { ErrorState, LoadingSkeleton, PageHeader, Tabs } from '@/components/ui';
import { IntegrationCard } from '@/features/integrations/components/IntegrationCard';
import { DeliveryLogsPanel, UsagePanel, WebhookEventsPanel } from '@/features/integrations/components/LogPanels';
import {
  useDisconnectIntegration,
  useIntegrations,
  useSendTestMessage,
  useTestIntegration,
  useUpdateIntegration,
} from '@/features/integrations/hooks/useIntegrations';

/** Provider connections (WhatsApp, email, Meta and Google lead forms). Admin-only: it handles credentials. */
function ProvidersTab() {
  const integrations = useIntegrations();
  const update = useUpdateIntegration();
  const test = useTestIntegration();
  const sendTest = useSendTestMessage();
  const disconnect = useDisconnectIntegration();
  const [busy, setBusy] = useState({}); // provider -> 'save' | 'test' | 'send-test' | 'disconnect'

  /** Tracks which button of which card is working, so only that button shows its spinner. */
  const track = (provider, action, fn) => async () => {
    setBusy((b) => ({ ...b, [provider]: action }));
    try {
      return await fn();
    } finally {
      setBusy((b) => ({ ...b, [provider]: undefined }));
    }
  };

  if (integrations.isLoading) return <LoadingSkeleton count={4} label="Loading integrations" />;
  if (integrations.isError) return <ErrorState kind={integrations.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => integrations.refetch()} retrying={integrations.isFetching} />;
  return (
    <div className="crm-grid crm-grid--lg">
      {integrations.data.data.map((i) => (
        <div key={i.provider} className="crm-col-xl-6">
          <IntegrationCard
            integration={i}
            busy={busy[i.provider]}
            onSave={(values) => track(i.provider, 'save', () => update.mutateAsync({ provider: i.provider, body: values }))()}
            onTest={track(i.provider, 'test', () => test.mutateAsync(i.provider))}
            onSendTest={(to) => track(i.provider, 'send-test', async () => (await sendTest.mutateAsync({ provider: i.provider, to })).data)()}
            onDisconnect={track(i.provider, 'disconnect', () => disconnect.mutateAsync(i.provider))}
          />
        </div>
      ))}
    </div>
  );
}

/** The provider cards plus delivery log, webhook events and usage: shared by the Integrations page and Company settings. */
export function IntegrationsPanel() {
  const [tab, setTab] = useState('providers');
  const only = (key, element) => (tab === key ? element : null); // only the open tab loads its data

  return (
    <Tabs
      ariaLabel="Integrations"
      activeKey={tab}
      onChange={setTab}
      items={[
        { key: 'providers', label: 'Providers', content: only('providers', <ProvidersTab />) },
        { key: 'failures', label: 'Delivery log', content: only('failures', <DeliveryLogsPanel />) },
        { key: 'webhooks', label: 'Webhook events', content: only('webhooks', <WebhookEventsPanel />) },
        { key: 'usage', label: 'Usage', content: only('usage', <UsagePanel />) },
      ]}
    />
  );
}

export function IntegrationsPage() {
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Integrations"
        subtitle="Connect WhatsApp, email and lead-form providers, and see what they delivered or refused. Credentials are stored encrypted and never shown again."
      />
      <IntegrationsPanel />
    </div>
  );
}
