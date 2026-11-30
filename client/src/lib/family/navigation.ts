/**
 * Prefix the encoded ID so '.' and '..' can never become URL dot segments.
 * Encoding dots alone is insufficient: browsers normalize %2E segments too.
 */
export function reportPath(id: string): string {
  return `/report/p-${encodeURIComponent(id)}`;
}

/** Read the raw pathname, remove the transport prefix, then decode exactly once. */
export function reportPersonId(location: string): string | undefined {
  const match = /^\/report\/p-([^/]+)$/.exec(location);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

/** 180px readable column + 20px connector, with consistent 16px canvas padding. */
export function fittedColumnCount(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 4;
  return Math.max(1, Math.min(6, Math.floor((width - 12) / 200)));
}
