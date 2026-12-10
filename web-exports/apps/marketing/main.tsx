import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <>
    <aside className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-black px-4 py-2 text-xs text-amber-200">
      <span>Product preview · metrics and terminal output are illustrative</span>
      <a className="underline" href="/terminal/">Open terminal demo</a>
    </aside>
    <App />
  </>,
);
