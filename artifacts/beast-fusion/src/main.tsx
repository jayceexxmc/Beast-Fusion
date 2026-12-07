import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { initializeTheme, ThemeProvider } from '@/components/theme-provider';
import { installAssetLoadRecovery } from '@/lib/asset-load-recovery';
import { initializeCardEffectsPreference } from '@/lib/card-effects-preference';
import { CardEffectsProvider } from '@/components/card-effects-toggle';

import './index.css';
import './dark-theme.css';
import './components/mythical-footer-foil-trial.css';
import './components/card-rarity-frames.css';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};
declare global {
  interface Window { beastFusionInstallPrompt?: InstallPromptEvent }
}

initializeTheme();
initializeCardEffectsPreference();
const removeAssetRecovery = installAssetLoadRecovery();
if (import.meta.hot) import.meta.hot.dispose(removeAssetRecovery);

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.beastFusionInstallPrompt = event as InstallPromptEvent;
  window.dispatchEvent(new Event('beastfusion:installprompt'));
});
window.addEventListener('appinstalled', () => {
  window.beastFusionInstallPrompt = undefined;
  window.dispatchEvent(new Event('beastfusion:appinstalled'));
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    const worker = import.meta.env.PROD ? 'sw.js' : 'push-sw.js';
    navigator.serviceWorker.register(`${base}${worker}`, { scope: base }).catch((error) => {
      console.warn('Offline app shell could not be registered:', error);
    });
  });
}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <ThemeProvider><CardEffectsProvider><App /></CardEffectsProvider></ThemeProvider>
  </ErrorBoundary>,
);
