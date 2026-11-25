import {
  Building,
  Envelope,
  Facebook,
  Globe,
  Google,
  Instagram,
  Megaphone,
  Meta,
  PencilSquare,
  People,
  PersonWalking,
  QrCode,
  ThreeDots,
  Whatsapp,
} from 'react-bootstrap-icons';

/** Logo + brand colour for each lead source key; the channel is the fallback for custom sources. */
const BY_KEY = {
  facebook: { Icon: Facebook, color: '#1877F2' },
  instagram: { Icon: Instagram, color: '#E4405F' },
  google: { Icon: Google, color: '#EA4335' },
  whatsapp: { Icon: Whatsapp, color: '#25D366' },
  email: { Icon: Envelope, color: '#0d6efd' },
  meta_ads: { Icon: Meta, color: '#0866FF' },
  google_ads: { Icon: Google, color: '#EA4335' },
  other: { Icon: ThreeDots, color: '#6c757d' },
  website: { Icon: Globe, color: '#0d6efd' },
  portal: { Icon: Building, color: '#6f42c1' },
  referral: { Icon: People, color: '#fd7e14' },
  walk_in: { Icon: PersonWalking, color: '#198754' },
  qr_form: { Icon: QrCode, color: '#212529' },
  manual: { Icon: PencilSquare, color: '#6c757d' },
};
const BY_CHANNEL = {
  web_form: BY_KEY.website,
  paid_social: BY_KEY.facebook,
  paid_search: BY_KEY.google,
  messaging: BY_KEY.whatsapp,
  portal: BY_KEY.portal,
  offline: BY_KEY.referral,
  manual: BY_KEY.manual,
};

/** Shows which channel a lead came from, with its logo, so it can be told apart at a glance. */
export function SourceBadge({ lead, showName = true }) {
  if (!lead.sourceName) return <span className="crm-muted">—</span>;
  const { Icon, color } = BY_KEY[lead.sourceKey] ?? BY_CHANNEL[lead.sourceChannel] ?? { Icon: Megaphone, color: '#6c757d' };
  return (
    <span className="d-inline-flex align-items-center gap-2" title={lead.sourceName}>
      <Icon aria-hidden color={color} size={16} />
      {showName ? <span>{lead.sourceName}</span> : <span className="visually-hidden">{lead.sourceName}</span>}
    </span>
  );
}
