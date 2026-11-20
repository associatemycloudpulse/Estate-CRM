import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { documentsApi, mediaApi } from '@/features/media/api/media.api';

export const mediaKeys = {
  list: (kind, id) => ['media', kind, id],
};

export function usePhotos(kind, id) {
  return useQuery({ queryKey: mediaKeys.list(kind, id), queryFn: () => mediaApi.list(kind, id), enabled: Boolean(id) });
}

function useGalleryAction(fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (_data, vars) => qc.invalidateQueries({ queryKey: mediaKeys.list(vars.kind, vars.id) }),
  });
}

export const useUploadPhoto = () => useGalleryAction(({ kind, id, file }) => mediaApi.upload(kind, id, file));
export const useSetCover = () => useGalleryAction(({ kind, id, mediaId }) => mediaApi.setCover(kind, id, mediaId));
export const useRemovePhoto = () => useGalleryAction(({ kind, id, mediaId }) => mediaApi.remove(kind, id, mediaId));

/** Project documents (brochure, floor plans) and booking documents. `owner` is only given for bookings. */
const withOwner = (args, owner) => (owner ? [...args, owner] : args);
export const documentKeys = { list: (id, kind) => ['media', 'documents', id, kind] };

export function useDocuments(id, kind, owner) {
  return useQuery({ queryKey: documentKeys.list(id, kind), queryFn: () => documentsApi.list(...withOwner([id, kind], owner)), enabled: Boolean(id) });
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, kind, file, owner }) => documentsApi.upload(...withOwner([id, kind, file], owner)),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: documentKeys.list(v.id, v.kind) }),
  });
}

export function useRemoveDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, mediaId, owner }) => documentsApi.remove(...withOwner([id, mediaId], owner)),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: documentKeys.list(v.id, v.kind) }),
  });
}
