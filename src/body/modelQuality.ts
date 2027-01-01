// Decide before the progress meter and the first model request. Screen size
// never determines detail, and rotating a device never replaces the model.
type Device = Pick<Navigator, 'userAgent' | 'maxTouchPoints' | 'hardwareConcurrency'> & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
  userAgentData?: { mobile?: boolean };
};

export function preferLight(device: Device, coarsePointer: boolean) {
  const { userAgent, maxTouchPoints, hardwareConcurrency, deviceMemory } = device;
  // iPadOS can report a desktop Macintosh user agent.
  const mobile = device.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)
    || (maxTouchPoints > 1 && /Macintosh/i.test(userAgent)) || coarsePointer;
  if (mobile || device.connection?.saveData) return true;
  if (deviceMemory !== undefined && deviceMemory <= 4) return true;
  // Be conservative when the browser withholds memory information.
  return !hardwareConcurrency || hardwareConcurrency <= (deviceMemory === undefined ? 6 : 4);
}

// A killed WebGL page may never get a chance to report an error. Leave a
// per-tab marker until the first rendered frames have had time to settle.
const key = 'radiation-sim:full-model';
function interrupted() {
  try { return sessionStorage.getItem(key) !== null; }
  catch { return false; }
}

const requested = new URLSearchParams(location.search).get('model');
export const compactModel = interrupted() || requested === 'light' ||
  (requested !== 'full' && preferLight(navigator, matchMedia('(pointer: coarse)').matches));

// Consume a manual Full request before allocating graphics memory. Even if
// Safari kills the page and loses session storage, its retry uses Auto.
if (requested === 'full') clearModelChoice();

export function beginModelLoad() {
  if (compactModel) return;
  try { sessionStorage.setItem(key, 'starting'); } catch { /* Storage is optional. */ }
}

function clearPending() {
  try {
    if (sessionStorage.getItem(key) === 'starting') sessionStorage.removeItem(key);
  } catch { /* Storage is optional. */ }
}

if (!compactModel) window.addEventListener('pagehide', clearPending);

export function modelReady() {
  if (!compactModel) window.setTimeout(clearPending, 4000);
}

export function graphicsFailed() {
  if (compactModel) return;
  try { sessionStorage.setItem(key, 'light'); } catch { /* The URL also selects Light. */ }
  if (document.getElementById('root')?.inert) loadModel('light');
}

export function loadModel(detail: 'light' | 'full') {
  if (detail === 'full') {
    // Explicitly allow one new attempt after a previous graphics failure.
    try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
  }
  const url = new URL(location.href);
  url.searchParams.set('model', detail);
  location.replace(url);
}

export function clearModelChoice() {
  if (requested !== 'light' && requested !== 'full') return;
  const url = new URL(location.href);
  url.searchParams.delete('model');
  history.replaceState(history.state, '', url);
}
