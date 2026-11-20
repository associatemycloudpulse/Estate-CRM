// The block editor's design (a list of blocks) and the email HTML made from it. Pure functions, so the same design
// always gives the same HTML. The HTML uses inline styles and a centred table, which is what mail apps render reliably.
// The server cleans whatever HTML it receives again, so this output is a convenience, never trusted.

export const BLOCK_TYPES = [
  ['heading', 'Heading'],
  ['text', 'Text'],
  ['image', 'Image'],
  ['button', 'Button'],
  ['divider', 'Divider'],
  ['spacer', 'Spacer'],
];

export const labelOfBlock = (type) => BLOCK_TYPES.find(([t]) => t === type)?.[1] ?? type;

let counter = 0;
const nextId = () => `b${Date.now().toString(36)}${(counter += 1)}`;

const DEFAULTS = {
  heading: () => ({ text: 'Your heading', align: 'left' }),
  text: () => ({ text: 'Write your message here. Use {{firstName}} to greet the customer by name.', align: 'left' }),
  image: () => ({ src: '', alt: '', href: '' }),
  button: () => ({ label: 'View details', url: 'https://', color: '#1d4ed8', align: 'left' }),
  divider: () => ({}),
  spacer: () => ({ height: 24 }),
};

export const newBlock = (type) => ({ id: nextId(), type, ...DEFAULTS[type]() });

export const defaultDesign = () => ({
  background: '#f3f4f6',
  width: 600,
  blocks: [newBlock('heading'), newBlock('text'), newBlock('button')],
});

/** A design read back from the server, with anything missing filled in (older or hand-made data never breaks the editor). */
export function normalizeDesign(raw) {
  const base = defaultDesign();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.blocks)) return base;
  return {
    background: isColor(raw.background) ? raw.background : base.background,
    width: Math.min(Math.max(Number(raw.width) || base.width, 320), 720),
    blocks: raw.blocks.filter((b) => b && BLOCK_TYPES.some(([t]) => t === b.type)).map((b) => ({ ...DEFAULTS[b.type](), ...b, id: b.id ?? nextId() })),
  };
}

export function moveBlock(blocks, from, to) {
  if (from === to || from < 0 || to < 0 || from >= blocks.length || to >= blocks.length) return blocks;
  const next = [...blocks];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v);
const color = (v, fallback) => (isColor(v) ? v : fallback);
const align = (v) => (['left', 'center', 'right'].includes(v) ? v : 'left');

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A link or image address that is safe to put in an email: http(s) for both, plus mailto/tel for links. Anything else is dropped. */
export function safeUrl(value, { image = false } = {}) {
  const url = String(value ?? '').trim();
  if (image ? /^https?:\/\/[^\s"'<>]+$/i.test(url) : /^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(url)) return url;
  return '';
}

const withBreaks = (text) => escapeHtml(text).replace(/\n/g, '<br>');

const RENDER = {
  heading: (b) => `<h2 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:#111827;text-align:${align(b.align)}">${withBreaks(b.text)}</h2>`,
  text: (b) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151;text-align:${align(b.align)}">${withBreaks(b.text)}</p>`,
  image: (b) => {
    const src = safeUrl(b.src, { image: true });
    if (!src) return '';
    const img = `<img src="${escapeHtml(src)}" alt="${escapeHtml(b.alt)}" style="display:block;max-width:100%;height:auto;margin:0 auto 14px">`;
    const href = safeUrl(b.href);
    return href ? `<a href="${escapeHtml(href)}">${img}</a>` : img;
  },
  button: (b) => {
    const href = safeUrl(b.url);
    if (!href || !String(b.label ?? '').trim()) return '';
    return `<div style="text-align:${align(b.align)};margin:0 0 14px"><a href="${escapeHtml(href)}" style="display:inline-block;background:${color(b.color, '#1d4ed8')};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:700;font-size:15px">${escapeHtml(b.label)}</a></div>`;
  },
  divider: () => '<hr style="border:0;border-top:1px solid #e5e7eb;margin:18px 0">',
  spacer: (b) => {
    const h = Math.min(Math.max(Number(b.height) || 24, 4), 120);
    return `<div style="height:${h}px;line-height:${h}px;font-size:1px">&nbsp;</div>`;
  },
};

/** The whole email body for a design. */
export function designToHtml(design) {
  const d = normalizeDesign(design);
  const inner = d.blocks.map((b) => RENDER[b.type](b)).join('');
  return `<div style="background:${d.background};padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${d.width}px;margin:0 auto;background:#ffffff;border-radius:8px"><tbody><tr><td style="padding:28px">${inner}</td></tr></tbody></table></div>`;
}

/** A readable plain-text twin of a design, for the text part of the email. */
export function designToText(design) {
  return normalizeDesign(design)
    .blocks.map((b) => {
      if (b.type === 'heading' || b.type === 'text') return String(b.text ?? '').trim();
      if (b.type === 'button') return safeUrl(b.url) ? `${b.label}: ${b.url}` : '';
      if (b.type === 'image') return b.alt?.trim() ?? '';
      return '';
    })
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 3800);
}
