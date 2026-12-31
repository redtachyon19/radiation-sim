/** The same values as at the top of styles.css, for what is drawn on a canvas. */
export const INK = '#EDEDEB';
export const INK_2 = '#A6A6A3';
export const LINE = '#2E2E2D';
export const LINE_2 = '#4A4A48';
export const PAGE = '#171717';
/** Mint is the main color. Yellow is the second one, for whatever is compared with it. */
export const MINT = [83, 221, 189] as const;
export const YELLOW = [242, 207, 75] as const;
export const ACCENT = `rgb(${MINT.join()})`;
export const SECOND = `rgb(${YELLOW.join()})`;
export const faded = (opacity: number) => `rgba(${MINT.join()}, ${opacity})`;
/** Only a graph with more than two lines goes past mint and yellow. */
export const SERIES = [ACCENT, SECOND, '#7FA6F2', '#C49BEB', '#EE9B62'] as const;
export const SANS = "'Geist Variable', system-ui, sans-serif";
