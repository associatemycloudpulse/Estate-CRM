// Reading what customers send us: the full body of a received email (Resend), and the files on a WhatsApp or email message.
// Every function either returns what it found or throws an Error whose message is safe to log; callers decide whether a
// failure means "keep the message without the file" (it always does: a message is never dropped because a file failed).
import { GRAPH } from './senders.js';

const TIMEOUT_MS = 15_000;
export const MAX_INBOUND_FILE_BYTES = 10 * 1024 * 1024;

async function getJson(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

async function getBuffer(url, headers, maxBytes) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The file download answered ${response.status}`);
  const length = Number(response.headers?.get?.('content-length'));
  if (length > maxBytes) throw new Error('The file is larger than the allowed size');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error('The file is larger than the allowed size');
  return buffer;
}

/** The text, HTML, headers and attachment list of an email Resend received for us. */
export const fetchReceivedEmail = (apiKey, emailId) => getJson(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, { Authorization: `Bearer ${apiKey}` });

/** One attachment of a received email, as { buffer }. Resend gives a short-lived download address for it. */
export async function fetchEmailAttachment(apiKey, emailId, attachmentId, maxBytes = MAX_INBOUND_FILE_BYTES) {
  const meta = await getJson(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachmentId)}`, { Authorization: `Bearer ${apiKey}` });
  const url = meta.download_url ?? meta.url;
  if (!url) throw new Error('Resend gave no download address for the attachment');
  return { buffer: await getBuffer(url, {}, maxBytes) };
}

/** A photo, document or other file a customer sent on WhatsApp: its address is looked up first, then it is downloaded with our token. */
export async function downloadWhatsappMedia({ mediaId, accessToken, maxBytes = MAX_INBOUND_FILE_BYTES }) {
  const auth = { Authorization: `Bearer ${accessToken}` };
  const meta = await getJson(`${GRAPH}/${encodeURIComponent(mediaId)}`, auth);
  if (!meta.url) throw new Error('WhatsApp gave no download address for the file');
  if (Number(meta.file_size) > maxBytes) throw new Error('The file is larger than the allowed size');
  return { buffer: await getBuffer(meta.url, auth, maxBytes), mime: meta.mime_type };
}
