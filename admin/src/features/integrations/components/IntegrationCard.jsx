import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Button, FormField, StatusBadge } from '@/components/ui';
import { SenderDetails, WebhookHealth } from '@/features/integrations/components/ProviderDetails';
import { formatDate } from '@/lib/utils/format';

/** Webhook addresses are relative to the API; this shows the full URL the provider must be given. */
function webhookUrl(path) {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (base && /^https?:\/\//.test(base)) return `${base.replace(/\/api\/v1\/?$/, '')}${path}`;
  return `${window.location.origin}${path}`;
}

/** A setting or credential that is only relevant while another setting has a given value (e.g. SMTP fields for SMTP). */
const isShown = (rule, config) => !rule?.showWhen || Object.entries(rule.showWhen).every(([key, value]) => config[key] === value);

const TEST_HINT = {
  whatsapp: 'Sends the sample "hello_world" template to this number.',
  email: 'Sends a short test email to this address.',
};

/** One real test message to an address of the admin's choice. Says plainly when nothing was sent. */
function SendTest({ integration, onSendTest, busy }) {
  const [to, setTo] = useState('');
  const [result, setResult] = useState(null);
  const label = integration.provider === 'whatsapp' ? 'Phone number (with country code)' : 'Email address';

  async function handleSend() {
    setResult(null);
    try {
      const out = await onSendTest(to.trim());
      setResult({ variant: out.status === 'sent' ? 'success' : 'warning', text: out.message });
    } catch (error) {
      setResult({ variant: 'danger', text: error.message });
    }
  }

  return (
    <div className="crm-stack crm-stack--sm">
      <FormField label={`Send a test message: ${label}`} className="crm-form-field--flush" help={TEST_HINT[integration.provider]}>
        {(fieldProps) => (
          <div className="crm-cluster crm-cluster--nowrap">
            <Form.Control {...fieldProps} className="crm-grow" value={to} maxLength={120} onChange={(e) => setTo(e.target.value)} />
            <Button onClick={handleSend} loading={busy === 'send-test'} disabled={!to.trim()}>
              Send test
            </Button>
          </div>
        )}
      </FormField>
      {result ? (
        <div className={`alert alert-${result.variant} mb-0 py-2`} role={result.variant === 'danger' ? 'alert' : 'status'}>
          {result.text}
        </div>
      ) : null}
    </div>
  );
}

/**
 * One provider: mode, settings, credentials, connection test and the webhook address to paste into the provider.
 * Saved credentials are never shown. A blank field keeps what is saved; "Remove" clears it. A credential that the
 * server environment supplies is shown as managed there and cannot be edited.
 */
export function IntegrationCard({ integration, onSave, onTest, onSendTest, onDisconnect, busy }) {
  const [mode, setMode] = useState(integration.mode);
  const [config, setConfig] = useState(integration.config);
  const [secrets, setSecrets] = useState({});
  const [cleared, setCleared] = useState(() => new Set());
  const [message, setMessage] = useState(null);

  const rules = integration.fields ?? {};
  const secretKeys = Object.keys(integration.credentials).filter((key) => isShown(rules[key], config));
  const configKeys = Object.keys(integration.configLabels).filter((key) => isShown(rules[key], config));
  const canSendTest = onSendTest && integration.status === 'connected' && (integration.provider === 'whatsapp' || integration.provider === 'email');

  // Live mode: every required setting / credential must be filled (or already saved) before Save is allowed.
  const requiredLive = integration.liveRequired?.[config.provider === 'smtp' ? 'smtp' : 'default'] ?? [];
  const isEmpty = (key) => {
    if (key in integration.credentials) {
      const { set, source } = integration.credentials[key];
      return !(secrets[key]?.trim() || (set && !cleared.has(key)) || source === 'environment');
    }
    return !String(config[key] ?? '').trim();
  };
  const emptyRequired = mode === 'live' ? requiredLive.filter(isEmpty) : [];
  const labelOf = (key) => integration.credentials[key]?.label ?? integration.configLabels[key] ?? key;
  const unchanged = mode === integration.mode && JSON.stringify(config) === JSON.stringify(integration.config) && !Object.values(secrets).some(Boolean) && cleared.size === 0;
  const saveBlocked = emptyRequired.length > 0 || unchanged;

  async function run(action, success) {
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ variant: 'success', text: success });
    } catch (error) {
      const fields = Array.isArray(error.details) ? error.details.map((d) => d.message).filter(Boolean) : [];
      setMessage({ variant: 'danger', text: fields.length ? `${error.message}: ${fields.join(', ')}.` : error.message });
    }
  }

  function toggleClear(key) {
    setCleared((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleSave() {
    const credentials = {};
    for (const key of Object.keys(integration.credentials)) {
      if (integration.credentials[key].source === 'environment') continue;
      if (cleared.has(key)) credentials[key] = null;
      else if (secrets[key]) credentials[key] = secrets[key];
    }
    return run(async () => {
      await onSave({ mode, config, credentials });
      setSecrets({});
      setCleared(new Set());
    }, 'Saved. Test the connection to switch it on.');
  }

  return (
    <Card body className="crm-stack crm-integration h-100" data-testid={`integration-${integration.provider}`}>
      <div className="crm-cluster crm-cluster--between">
        <h2 className="crm-card-title">{integration.label}</h2>
        {integration.status === 'connected' && integration.mode === 'simulated' ? (
          <StatusBadge tone="warning">Simulated, not connected</StatusBadge>
        ) : (
          <StatusBadge domain="integration" value={integration.status} />
        )}
      </div>

      {integration.status === 'error' && integration.lastError ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {integration.lastError}
        </div>
      ) : null}
      {integration.status === 'connected' && integration.connectedAt ? (
        <div className="crm-small crm-muted">Connected since {formatDate(integration.connectedAt)}</div>
      ) : null}
      {integration.status === 'connected' && integration.mode === 'simulated' ? (
        <div className="alert alert-warning crm-alert-tight crm-flush" role="status">
          Simulated mode: no provider is connected and nothing is sent to customers. Switch Mode to Live and add credentials to connect for real.
        </div>
      ) : null}

      {integration.sender || integration.webhook || integration.dailyLimit ? (
        <div className="crm-surface-muted crm-pad-sm crm-stack crm-stack--sm" data-testid="provider-summary">
          <SenderDetails integration={integration} />
          <WebhookHealth integration={integration} />
          {integration.dailyLimit ? <div className="crm-small crm-muted">Daily limit: {integration.dailyLimit} messages</div> : null}
        </div>
      ) : null}

      {/* Mode, settings and credentials share one two-column grid (one column on phones), so the card stays short. */}
      <div className="crm-grid crm-grid--sm">
        {integration.modes.length > 1 ? (
          <div className="crm-col-sm-6">
            <FormField label="Mode" className="crm-form-field--flush">
              <Form.Select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="simulated">Simulated (no provider needed)</option>
                <option value="live">Live</option>
              </Form.Select>
            </FormField>
          </div>
        ) : null}
        {configKeys.map((key) => (
          <div key={key} className="crm-col-sm-6">
            <FormField label={integration.configLabels[key]} className="crm-form-field--flush">
              {rules[key]?.options ? (
                <Form.Select value={config[key] ?? ''} onChange={(e) => setConfig((c) => ({ ...c, [key]: e.target.value }))}>
                  {rules[key].options.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Form.Select>
              ) : (
                // autoComplete off: otherwise the browser fills a saved email into the box above a password field.
                <Form.Control
                  value={config[key] ?? ''}
                  maxLength={200}
                  autoComplete="off"
                  placeholder={rules[key]?.help ? 'Server default' : undefined}
                  inputMode={key === 'dailyLimit' || key === 'campaignRate' || key === 'smtpPort' ? 'numeric' : undefined}
                  onChange={(e) => setConfig((c) => ({ ...c, [key]: e.target.value }))}
                />
              )}
            </FormField>
          </div>
        ))}
        {secretKeys.map((key) => {
          const { label, set, source } = integration.credentials[key];
          const fromEnvironment = source === 'environment';
          const willClear = cleared.has(key);
          return (
            <div key={key} className="crm-col-sm-6">
              <FormField
                label={label}
                className="crm-form-field--flush"
                help={fromEnvironment ? 'Managed by the server environment. It cannot be changed here.' : willClear ? 'Will be removed when you save.' : set ? 'Saved. Leave blank to keep it.' : undefined}
              >
                {/* Function child: the field wiring (id, aria) must land on the input, not on the wrapper around it. */}
                {(fieldProps) => (
                  <div className="crm-cluster crm-cluster--nowrap">
                    <PasswordInput
                      {...fieldProps}
                      autoComplete="new-password"
                      wrapperClassName="crm-grow"
                      value={secrets[key] ?? ''}
                      placeholder={set && !willClear ? '••••••••' : ''}
                      disabled={willClear || fromEnvironment}
                      onChange={(e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))}
                    />
                    {set && !fromEnvironment ? (
                      <Button size="sm" onClick={() => toggleClear(key)} aria-label={`${willClear ? 'Keep' : 'Remove'} ${label}`}>
                        {willClear ? 'Keep' : 'Remove'}
                      </Button>
                    ) : null}
                  </div>
                )}
              </FormField>
            </div>
          );
        })}
      </div>

      {integration.missing.length ? <div className="crm-small crm-warning-text">Still needed for live use: {integration.missing.join(', ')}</div> : null}

      {integration.webhookPath ? (
        <div className="crm-small crm-surface-muted crm-pad-sm crm-wrap-any">
          <div className="crm-muted">Webhook URL (paste into the provider)</div>
          <code className="crm-prewrap">{webhookUrl(integration.webhookPath)}</code>
          {integration.verifyToken ? (
            <div className="crm-mt-1">
              <span className="crm-muted">Verify token: </span>
              <code>{integration.verifyToken}</code>
            </div>
          ) : null}
        </div>
      ) : null}

      {emptyRequired.length ? (
        <div className="crm-small crm-warning-text" role="status">
          Fill in to save: {emptyRequired.map(labelOf).join(', ')}
        </div>
      ) : null}

      {message ? (
        <div className={`alert alert-${message.variant} mb-0 py-2`} role={message.variant === 'danger' ? 'alert' : 'status'}>
          {message.text}
        </div>
      ) : null}

      <div className="crm-form-actions crm-integration__actions">
        {integration.status !== 'disconnected' || secretKeys.some((k) => integration.credentials[k].set) ? (
          <Button className="me-auto" variant="danger-outline" onClick={() => run(onDisconnect, 'Disconnected and credentials removed.')} loading={busy === 'disconnect'}>
            Disconnect
          </Button>
        ) : null}
        <Button onClick={() => run(onTest)} loading={busy === 'test'} disabled={emptyRequired.length > 0 || !unchanged}>
          Test connection
        </Button>
        <Button variant="primary" onClick={handleSave} loading={busy === 'save'} disabled={saveBlocked}>
          Save
        </Button>
      </div>

      {canSendTest ? <SendTest integration={integration} onSendTest={onSendTest} busy={busy} /> : null}
    </Card>
  );
}
