import { useState } from 'react';
import { fillSample } from '@/features/communications/placeholders';

const UNSUBSCRIBE_FOOTER =
  '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">You are receiving this because you are in our contact list. <a href="#" style="color:#6b7280">Unsubscribe</a></p>';

/**
 * The email as a customer would see it, on a wide screen or a phone, with example values filled in. It runs inside a
 * sandboxed frame with no scripts, so even unsafe HTML typed into the editor cannot act on this page.
 */
export function EmailPreview({ html, subject, footer = false, defaultDevice = 'desktop' }) {
  const [device, setDevice] = useState(defaultDevice);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"></head><body style="margin:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif">${fillSample(html) || '<p style="padding:24px;color:#6b7280">Nothing to preview yet.</p>'}${footer ? UNSUBSCRIBE_FOOTER : ''}</body></html>`;

  return (
    <div className="crm-email-preview">
      <div className="crm-cluster crm-cluster--between">
        <div className="crm-email-preview__toggle" role="group" aria-label="Preview size">
          {[
            ['desktop', 'Desktop'],
            ['mobile', 'Mobile'],
          ].map(([key, label]) => (
            <button key={key} type="button" className={device === key ? 'is-active' : ''} aria-pressed={device === key} onClick={() => setDevice(key)}>
              {label}
            </button>
          ))}
        </div>
        {subject ? <span className="crm-small crm-muted crm-truncate">Subject: {fillSample(subject)}</span> : null}
      </div>
      <div className={`crm-email-preview__stage crm-email-preview__stage--${device}`}>
        <iframe title={`Email preview, ${device}`} sandbox="" srcDoc={doc} />
      </div>
    </div>
  );
}
