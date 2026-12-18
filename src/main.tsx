import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';
import { autoSnapshot, ensurePersistent } from './lib/backup';
import { applyTheme, savedTheme } from './lib/settings';
import { haptic } from './lib/fx';

applyTheme(savedTheme());

registerSW({ immediate: true });

// A light tap on every button and tab press.
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest?.('button:not(:disabled), .tabbar a')) haptic(8);
});

// Ask the browser not to evict our data, and keep a daily in-app snapshot.
void ensurePersistent();
void autoSnapshot().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
