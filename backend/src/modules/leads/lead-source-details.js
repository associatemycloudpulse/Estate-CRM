// What extra information each lead source asks for. The browser draws its source-detail fields from this (via the lookups)
// and the API enforces the same rules, so the two cannot drift apart.
import { LEAD_PLATFORMS } from '../../constants/lead.js';
import { invalid } from './lead.shared.js';

/** `detail`: label / placeholder of the free-text detail field (absent = the source has none). `platforms`: Meta Ads only. */
export const SOURCE_DETAIL_RULES = {
  website: { detail: { label: 'Landing page or website URL', placeholder: 'https://example.com/launch' } },
  qr_form: { detail: { label: 'QR code location', placeholder: 'Hoarding at Sector 54' } },
  meta_ads: { platforms: LEAD_PLATFORMS, detail: { label: 'Ad or form name', placeholder: 'Optional' } },
  google_ads: { detail: { label: 'Campaign or landing page', placeholder: 'Search - 3 BHK Gurugram' } },
  portal: { detail: { label: 'Portal name', placeholder: 'e.g. MagicBricks' } },
  referral: { detail: { label: 'Referrer name', placeholder: 'Who referred this customer?' } },
  whatsapp: { detail: { label: 'Entry details', placeholder: 'e.g. Click-to-WhatsApp ad' } },
  email: { detail: { label: 'Email subject or mailer', placeholder: 'e.g. Diwali offer mailer' } },
  walk_in: { detail: { label: 'Office or location', placeholder: 'e.g. Sector 54 sales office' } },
  other: { detail: { label: 'Details', placeholder: 'How did this lead arrive?' } },
};

/** The part of a source row the form needs: label of its detail field and its platform choices. */
export function sourceDetailConfig(key) {
  const rule = SOURCE_DETAIL_RULES[key];
  return { detail: rule?.detail ?? null, platforms: rule?.platforms ?? [] };
}

/**
 * Throws a field error when the platform / detail do not belong to the source. Legacy sources (facebook, instagram,
 * google, manual) keep their old free-text detail, so historical leads can still be edited.
 */
export function assertSourceDetails(source, { sourceDetail, sourcePlatform }) {
  const rule = SOURCE_DETAIL_RULES[source.key];
  if (sourcePlatform && !rule?.platforms?.includes(sourcePlatform)) {
    throw invalid('sourcePlatform', 'A platform applies to Meta Ads leads only');
  }
  if (sourceDetail && rule && !rule.detail) throw invalid('sourceDetail', `${source.name} has no source details`);
}
