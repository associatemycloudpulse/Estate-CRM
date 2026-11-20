import { apiRequest } from '@/lib/api/http';

/** Pulls the file name out of a Content-Disposition header (handles filename*=UTF-8''… and filename="…"). */
export function filenameFromDisposition(header, fallback = 'download') {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      return star[1];
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : fallback;
}

/**
 * Downloads a protected file with the user's access token (a plain link would not send it)
 * and saves it through a temporary anchor.
 */
export async function downloadFile(path, fallbackName = 'download') {
  const response = await apiRequest(path, { raw: true });
  const blob = await response.blob();
  const name = filenameFromDisposition(response.headers.get('Content-Disposition'), fallbackName);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
