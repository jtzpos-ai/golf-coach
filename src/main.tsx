import { render } from 'preact';
import { App } from './ui/App';
import './ui/style.css';

render(<App />, document.getElementById('app')!);

// Offline support (production only: in development it would cache stale modules).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
