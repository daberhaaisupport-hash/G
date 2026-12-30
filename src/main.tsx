import { initBrowserCompatibility } from './utils/legacyPolyfills';

// Must execute before React/third-party modules run so older Chromium/Android TV WebViews never crash
initBrowserCompatibility();

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';

declare global {
  interface Window {
    __DABERHA_APP_MOUNTED__?: boolean;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary scope="app">
      <App />
    </AppErrorBoundary>
  );
  window.__DABERHA_APP_MOUNTED__ = true;
}
