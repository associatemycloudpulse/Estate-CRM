import { useEffect } from 'react';
import { ToastHost } from '@/components/ui/ToastHost';
import { QueryClientProvider } from '@tanstack/react-query';
import { applyThemeToDocument } from '@/theme/tokens';
import { resolveTheme } from '@/theme/customTheme';
import { bootstrapSession } from '@/lib/auth/session';
import { queryClient } from '@/lib/query/queryClient';
import { useUiStore } from '@/store/ui.store';

export function AppProviders({ children }) {
  const themeId = useUiStore((s) => s.themeId);
  const customColors = useUiStore((s) => s.customColors);

  useEffect(() => {
    applyThemeToDocument(resolveTheme(themeId, customColors));
  }, [themeId, customColors]);

  useEffect(() => {
    bootstrapSession();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <ToastHost />
    </QueryClientProvider>
  );
}
