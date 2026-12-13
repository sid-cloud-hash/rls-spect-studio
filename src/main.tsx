import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Self-hosted fonts: no third-party requests (matches the CSP in vite.config.ts).
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/landing.css';
import './styles/workspace.css';
import './styles/import.css';
import './styles/test-pack.css';
import './styles/evidence.css';
import './styles/print.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('RLSpect Studio needs a #root element to render into.');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
