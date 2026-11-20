// Can this channel carry a bulk campaign? What it will send per minute and per day, and (for Resend) whether the sending
// domain is verified, which a large send cannot work without. Resend's own limits are the provider's, not ours: this
// reports them honestly instead of promising anything.
import { getConnected } from '../integrations/integrations.service.js';
import { campaignRateOf, remainingToday } from '../communications/usage.service.js';

const DOMAIN_CACHE_MS = 5 * 60_000;
const cache = new Map();

/** For tests, and after a person changes the email settings. */
export const clearDomainCache = () => cache.clear();

/**
 * Looks the From address's domain up in the Resend account. Returns { checked, name, status, message }.
 * `checked: false` means we could not tell (a key that may only send, or Resend not answering): it never blocks a campaign.
 */
async function resendDomain(connection) {
  const fromEmail = connection.config.fromEmail ?? '';
  const name = fromEmail.split('@')[1]?.toLowerCase();
  if (!name) return { checked: false, name: null, status: null, message: 'No From email is set.' };
  const key = `${name}:${connection.secrets?.apiKey ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DOMAIN_CACHE_MS) return hit.result;

  let result;
  try {
    const response = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${connection.secrets.apiKey}` }, signal: AbortSignal.timeout(8000) });
    if (response.status === 401 || response.status === 403) {
      result = { checked: false, name, status: null, message: 'The API key may only send email, so the domain could not be checked. Make sure it is verified in Resend.' };
    } else if (!response.ok) {
      result = { checked: false, name, status: null, message: `Resend did not answer the domain check (${response.status}).` };
    } else {
      const domains = (await response.json())?.data ?? [];
      const found = domains.find((d) => d.name?.toLowerCase() === name) ?? domains.find((d) => name.endsWith(`.${d.name?.toLowerCase()}`));
      result = found
        ? { checked: true, name: found.name, status: found.status, message: found.status === 'verified' ? null : `The domain ${found.name} is "${found.status}" in Resend, not verified.` }
        : { checked: true, name, status: 'missing', message: `The domain ${name} is not added to your Resend account.` };
    }
  } catch (error) {
    result = { checked: false, name, status: null, message: `The domain check could not reach Resend (${error.message}).` };
  }
  cache.set(key, { at: Date.now(), result });
  return result;
}

export async function sendingCheck({ companyId, channel }) {
  const connection = await getConnected(companyId, channel);
  if (!connection) return { channel, connected: false, mode: null, ratePerMinute: null, dailyLimit: null, remainingToday: null, domain: null };
  const usage = await remainingToday(companyId, channel, connection.config);
  const live = connection.mode === 'live';
  const domain = live && channel === 'email' && connection.config.provider !== 'smtp' ? await resendDomain(connection) : null;
  return {
    channel,
    connected: true,
    mode: connection.mode,
    ratePerMinute: campaignRateOf(connection.config),
    // Simulated sending has no provider limits, so none are shown as a limit.
    dailyLimit: live ? usage.limit : null,
    remainingToday: live ? usage.remaining : null,
    domain,
  };
}
