export const TABS = [
  { id: 'body', name: 'Body', pages: [] },
  { id: 'ct', name: 'CT scanner', pages: [['scan', 'Simulation'], ['methods', 'Methods']] },
  { id: 'therapy', name: 'Radiation therapy', pages: [['plan', 'Simulation'], ['methods', 'Methods']] },
] as const;
export type TabId = (typeof TABS)[number]['id'];

export function parseRoute(hash: string): { tab: TabId | null; page: string } {
  const [id, page] = hash.replace(/^#\/?/, '').split('/');
  const tab = TABS.find((t) => t.id === id);
  if (!tab) return { tab: null, page: '' };
  const pages: readonly (readonly [string, string])[] = tab.pages;
  return { tab: tab.id, page: pages.some(([p]) => p === page) ? page : pages[0]?.[0] ?? '' };
}
