import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './App';
import { registerServiceWorker } from './utils/registerSW';

const PRELOAD_RELOAD_STORAGE_PREFIX = 'redes-moviles-preload-reload:';

window.addEventListener('vite:preloadError', (event) => {
  const reloadKey = `${PRELOAD_RELOAD_STORAGE_PREFIX}${window.location.href}`;
  let alreadyReloaded = false;
  let canTrackGuard = false;
  try {
    alreadyReloaded = window.sessionStorage.getItem(reloadKey) === '1';
    if (!alreadyReloaded) {
      window.sessionStorage.setItem(reloadKey, '1');
      canTrackGuard = true;
    }
  } catch {
    canTrackGuard = false;
  }
  if (!alreadyReloaded && canTrackGuard) {
    event.preventDefault();
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerServiceWorker();
