// Keep one model for the lifetime of the page, including route and size changes.
export const compactModel = new URLSearchParams(location.search).get('model') === 'light';

export function loadLightModel() {
  // A fresh document releases the in-flight downloads, decoded layers and GPU
  // resources before starting the smaller model. Preserve the current route.
  const url = new URL(location.href);
  url.searchParams.set('model', 'light');
  location.replace(url);
}

export function clearModelChoice() {
  if (!compactModel) return;
  const url = new URL(location.href);
  url.searchParams.delete('model');
  history.replaceState(history.state, '', url);
}
