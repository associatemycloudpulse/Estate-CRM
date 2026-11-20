import { formatDate } from '@/lib/utils/format';

const Row = ({ label, children }) => (
  <div className="crm-cluster crm-cluster--tight crm-cluster--nowrap">
    <span className="crm-muted">{label}:</span>
    <span className="crm-min-0 crm-wrap-any">{children}</span>
  </div>
);

/** Who the messages come from, as the provider reports it (WhatsApp) or as configured (email). Only shown with real values. */
export function SenderDetails({ integration }) {
  const s = integration.sender;
  if (!s) return null;
  const rows = [];
  if (integration.provider === 'whatsapp') {
    if (s.verifiedName) rows.push(['Business name', s.verifiedName]);
    if (s.displayPhoneNumber) rows.push(['Number', s.displayPhoneNumber]);
    if (s.qualityRating) rows.push(['Quality rating', s.qualityRating]);
  } else {
    rows.push(['Method', s.method === 'smtp' ? 'SMTP server' : 'Resend API']);
    if (s.fromEmail) rows.push(['From', s.fromName ? `${s.fromName} <${s.fromEmail}>` : s.fromEmail]);
    if (s.replyTo) rows.push(['Replies go to', s.replyTo]);
    if (s.domains?.length) rows.push(['Domains', s.domains.map((d) => `${d.name} (${d.status})`).join(', ')]);
  }
  if (!rows.length) return null;
  return (
    <div className="crm-small crm-stack crm-stack--tight" aria-label="Sender details">
      {rows.map(([label, value]) => (
        <Row key={label} label={label}>
          {value}
        </Row>
      ))}
    </div>
  );
}

/** Whether the provider is actually calling us: the last call received and how the last 24 hours went. */
export function WebhookHealth({ integration }) {
  const w = integration.webhook;
  if (!w) return null;
  return (
    <div className="crm-small crm-stack crm-stack--tight" aria-label="Webhook status">
      <Row label="Last webhook">{w.lastEventAt ? formatDate(w.lastEventAt) : 'None yet'}</Row>
      <Row label="Last 24 hours">
        {w.processed24h} processed
        {w.failed24h ? <span className="crm-danger">, {w.failed24h} failed</span> : ', 0 failed'}
        {w.rejected24h ? <span className="crm-danger">, {w.rejected24h} rejected</span> : ', 0 rejected'}
      </Row>
    </div>
  );
}
