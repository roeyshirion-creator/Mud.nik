import { createRoot } from 'react-dom/client';
import '@fontsource-variable/heebo';
import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/app.css';
import App from './App';
if (new URLSearchParams(location.search).has('ref')) document.documentElement.dataset.ref = '1'; // reference-grid capture mode (iPhone safe areas)
createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
