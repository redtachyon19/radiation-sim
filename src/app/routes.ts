export const TABS = [
  { id: 'ct', name: 'CT scanner', pages: [['scan', 'Simulation'], ['methods', 'Methods']] },
  { id: 'therapy', name: 'Radiation therapy', pages: [['plan', 'Simulation'], ['methods', 'Methods']] },
  { id: 'body', name: 'Anatomy', pages: [] },
] as const;
export type TabId = (typeof TABS)[number]['id'];

/** The CT scanner is the home screen, so every unknown address leads there. */
export function parseRoute(hash: string): { tab: TabId; page: string } {
  const [id, page] = hash.replace(/^#\/?/, '').split('/');
  const tab = TABS.find((t) => t.id === id) ?? TABS[0];
  const pages: readonly (readonly [string, string])[] = tab.pages;
  return { tab: tab.id, page: pages.some(([p]) => p === page) ? page : pages[0]?.[0] ?? '' };
}
