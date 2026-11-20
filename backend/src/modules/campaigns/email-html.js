// Email HTML: cleaning what an editor produced, filling placeholders safely, and the plain-text twin.
import sanitizeHtml from 'sanitize-html';

const STYLE_PROPS = [
  'color', 'background', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-align', 'text-decoration',
  'line-height', 'letter-spacing', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right',
  'border-radius', 'border-collapse', 'width', 'max-width', 'height', 'display', 'vertical-align',
];
const SAFE_STYLE = /^[#\w\s.,%()+\-/!'"]*$/; // no url(), expression(), semicolons inside a value, or comments

/**
 * Removes everything an email must not carry: scripts, iframes, forms, event handlers, javascript: links, remote CSS.
 * Layout tags and the inline styles email clients understand stay. Images must be http(s), links http(s) or mailto/tel.
 */
export function sanitizeEmailHtml(html) {
  return sanitizeHtml(String(html ?? ''), {
    allowedTags: ['a', 'b', 'strong', 'i', 'em', 'u', 's', 'p', 'br', 'hr', 'div', 'span', 'center', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'img', 'small', 'sup', 'sub'],
    allowedAttributes: {
      '*': ['style', 'align', 'valign'],
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'title'],
      table: ['width', 'cellpadding', 'cellspacing', 'border', 'bgcolor', 'role'],
      td: ['colspan', 'rowspan', 'width', 'height', 'bgcolor'],
      th: ['colspan', 'rowspan', 'width', 'height', 'bgcolor'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    allowedStyles: { '*': Object.fromEntries(STYLE_PROPS.map((p) => [p, [SAFE_STYLE]])) },
    transformTags: {
      // Links open outside the mail client and cannot reach back into it.
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, rel: 'noopener noreferrer', ...(attribs.target ? { target: '_blank' } : {}) } }),
    },
    disallowedTagsMode: 'discard',
  });
}

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Fills {{placeholders}} in HTML. Values are escaped, so a lead named `<script>` cannot inject markup. */
export function renderHtml(html, vars) {
  return String(html ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => escapeHtml(vars[key] ?? ''));
}

/** A readable plain-text version of HTML (links keep their address). Used as the text part of the email. */
export function htmlToText(html) {
  const clean = sanitizeEmailHtml(html); // work on cleaned markup, never on raw input
  return clean
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const text = label.replace(/<[^>]+>/g, '').trim();
      return text && text !== href ? `${text} (${href})` : href;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-4]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
