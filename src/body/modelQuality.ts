// Pick once per page load so rotating a device never replaces the shared model.
export const compactModel = matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1366px)').matches;
