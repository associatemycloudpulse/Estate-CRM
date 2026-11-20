// WhatsApp only lets a business start a conversation with a template that Meta has approved. This asks Meta what
// state a template is in, and translates Meta's words into ours. Network calls use the global fetch with a timeout.
const GRAPH = 'https://graph.facebook.com/v21.0';
const TIMEOUT_MS = 8000;

export const APPROVAL_STATUSES = ['unverified', 'pending', 'approved', 'rejected', 'paused'];

/** Meta's template status (from the API or from a webhook event) as one of ours. */
export function mapMetaStatus(value) {
  switch (String(value ?? '').toUpperCase()) {
    case 'APPROVED':
      return 'approved';
    case 'REJECTED':
      return 'rejected';
    case 'PAUSED':
    case 'DISABLED':
    case 'FLAGGED':
      return 'paused';
    default:
      return 'pending'; // PENDING, IN_APPEAL, PENDING_DELETION... not usable yet
  }
}

/** Asks Meta for one template (by name and language). Resolves `{ status, reason }`, or throws an Error with a short reason. */
export async function fetchTemplateStatus({ config, secrets, name, language }) {
  const url = `${GRAPH}/${encodeURIComponent(config.businessAccountId)}/message_templates?name=${encodeURIComponent(name)}&fields=name,status,language,rejected_reason&limit=50`;
  let response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${secrets.accessToken}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'WhatsApp did not answer in time' : `Could not reach WhatsApp (${error.message})`);
  }
  let body = {};
  try {
    body = await response.json();
  } catch {
    // no JSON body: the status code is enough
  }
  if (!response.ok) throw new Error(body?.error?.message ?? `WhatsApp refused the request (${response.status})`);
  const found = (body.data ?? []).find((t) => t.name === name && t.language === language);
  if (!found) throw new Error(`WhatsApp has no template named "${name}" in language "${language}". Check the name and language.`);
  const reason = found.rejected_reason && found.rejected_reason !== 'NONE' ? String(found.rejected_reason) : undefined;
  return { status: mapMetaStatus(found.status), reason };
}
