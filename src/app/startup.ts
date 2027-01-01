import { clearModelChoice, compactModel, loadLightModel } from '../body/modelQuality.ts';
import { parseRoute } from './routes.ts';
import { observeDownloads } from '../body/download.ts';

// The progress meter is optional. A stale dev page must still start the app.
function modelSizes(): Record<string, number> {
  const data = document.getElementById('model-sizes')?.textContent;
  if (!data) return {};
  try {
    const sizes = JSON.parse(data);
    const assemble = parseRoute(location.hash).tab === 'home' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const profile = compactModel ? sizes.mobile : sizes;
    return (assemble ? profile?.assembly : profile?.standard) ?? {};
  }
  catch { return {}; }
}

const files = import.meta.glob<string>('../body/data/{female/*.bin,female/textures/*.webp,organ-textures/*.jpg}', {
  eager: true, query: '?url', import: 'default',
});

const screen = document.getElementById('startup')!;
const root = document.getElementById('root')!;
const status = screen.querySelector('p')!;
const retry = screen.querySelector<HTMLButtonElement>('#retry')!;
const light = screen.querySelector<HTMLButtonElement>('#load-light')!;
const offerLight = () => { if (!compactModel && root.inert) light.hidden = false; };
const slowLoad = compactModel ? undefined : window.setTimeout(offerLight, Math.max(0, 5000 - performance.now()));
light.onclick = () => {
  light.disabled = true;
  loadLightModel();
};
retry.onclick = () => location.reload();
const bar = screen.querySelector('progress')!;
const label = screen.querySelector('output')!;

function percent(value: number) {
  if (bar.value === value || !retry.hidden) return;
  bar.value = value;
  label.value = value + '%';
}

const assets = new Map<string, { size: number; received: number }>();
let total = 0;
let loaded = 0;
for (const [path, size] of Object.entries(modelSizes())) {
  const url = files['../body/data/' + path];
  if (!url || assets.has(url) || !Number.isFinite(size) || size <= 0) continue;
  assets.set(url, { size, received: 0 });
  total += size;
}
if (!total) {
  bar.removeAttribute('value');
  label.hidden = true;
} else observeDownloads((url, bytes) => {
  const asset = assets.get(url);
  if (!asset || bytes <= asset.received) return;
  const received = Math.min(bytes, asset.size);
  loaded += received - asset.received;
  asset.received = received;
  percent(Math.floor(100 * loaded / total));
});

export function startupFailed(message: string) {
  if (!root.inert) return;
  status.textContent = message;
  status.hidden = false;
  retry.hidden = false;
  clearTimeout(slowLoad);
  offerLight();
  observeDownloads();
}

let revealing = false;
export const starting = () => !revealing;
export async function revealApp(begin?: () => void) {
  if (revealing || !retry.hidden) return;
  revealing = true;
  observeDownloads();
  percent(100);
  try {
    const images = Array.from(root.querySelectorAll<HTMLImageElement>('.simulations img'));
    await Promise.all([document.fonts.ready, ...images.map((image) => image.decode())]);
  } catch {
    startupFailed('The home images could not load. Check your connection and try again.');
    return;
  }
  requestAnimationFrame(() => {
    if (!retry.hidden) return;
    clearTimeout(slowLoad);
    light.hidden = true;
    clearModelChoice();
    begin?.();
    root.inert = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) screen.remove();
    else screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-out' }).onfinish = () => screen.remove();
  });
}
