import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist/wght.css';
import 'uplot/dist/uPlot.min.css';
import '../shared/styles.css';
import { startupFailed } from './startup.ts';
import { App } from './App.tsx';

const failed = () => startupFailed('Radiation Sim could not start. Check your connection and try again.');
window.addEventListener('vite:preloadError', failed);
createRoot(document.getElementById('root')!, {
  onUncaughtError(error) { console.error(error); failed(); },
}).render(<StrictMode><App /></StrictMode>);
