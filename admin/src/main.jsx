import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import '@/theme/bootstrap-theme.css';
import '@/styles/index.css';
import App from '@/App';
import { applyThemeToDocument, themes, DEFAULT_THEME_ID } from '@/theme/tokens';

applyThemeToDocument(themes[DEFAULT_THEME_ID]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
