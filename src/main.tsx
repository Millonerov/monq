import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

try {
  registerSW({immediate: true});
} catch {
  // Ignore registration errors in restricted webviews
}

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(<App />);
  } catch (err) {
    rootEl.innerHTML =
      '<div style="min-height:100vh;background:#0a0a0a;color:#e4e4e7;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;text-align:center;"><div><h2 style="margin:0 0 8px;">Monq</h2><p style="margin:0;color:#a1a1aa;font-size:14px;">Обновите страницу или откройте <a href="/tariffs" style="color:#7dd3fc;">тарифы</a> / <a href="/privacy" style="color:#7dd3fc;">политику</a>.</p></div></div>';
    console.error('Monq mount error:', err);
  }
}
