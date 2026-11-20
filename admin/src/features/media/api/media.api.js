import { apiRequest } from '@/lib/api/http';

/** `kind` is 'projects' or 'properties': both galleries share the same endpoints under their own prefix. */
export const mediaApi = {
  list: (kind, id) => apiRequest(`/${kind}/${id}/photos`),
  upload: (kind, id, file) => {
    const form = new FormData();
    form.append('file', file);
    return apiRequest(`/${kind}/${id}/photos`, { method: 'POST', body: form });
  },
  setCover: (kind, id, mediaId) => apiRequest(`/${kind}/${id}/photos/${mediaId}/cover`, { method: 'POST' }),
  remove: (kind, id, mediaId) => apiRequest(`/${kind}/${id}/photos/${mediaId}`, { method: 'DELETE' }),
  /** The image needs the access token, so it is fetched as a blob instead of being used as a plain <img src>. */
  fileBlob: async (kind, id, mediaId) => {
    const response = await apiRequest(`/${kind}/${id}/photos/${mediaId}/file`, { raw: true });
    return response.blob();
  },
};

/**
 * Project brochure and floor plans (`kind` 'brochure' | 'floor_plan') and booking documents (`kind` 'booking_document').
 * `owner` is the URL prefix and is only passed for bookings; it defaults to 'projects'.
 */
export const documentsApi = {
  list: (id, kind, owner = 'projects') => apiRequest(`/${owner}/${id}/documents?kind=${kind}`),
  upload: (id, kind, file, owner = 'projects') => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    return apiRequest(`/${owner}/${id}/documents`, { method: 'POST', body: form });
  },
  remove: (id, mediaId, owner = 'projects') => apiRequest(`/${owner}/${id}/documents/${mediaId}`, { method: 'DELETE' }),
  fileBlob: async (id, mediaId, owner = 'projects') => {
    const response = await apiRequest(`/${owner}/${id}/documents/${mediaId}/file`, { raw: true });
    return response.blob();
  },
};
