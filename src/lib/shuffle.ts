/**
 * A stable random order per shopper: the same seed always gives the same order (so a reload
 * doesn't reshuffle), different shoppers get different orders, so no design always comes first
 * and collects the answers people give before they tire. Pure, no app imports.
 */
function hash(s: string) {
  // FNV-1a, 32-bit.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function seededOrder<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  if (!seed) return [...items];
  return [...items].sort((a, b) => hash(`${seed}:${a.id}`) - hash(`${seed}:${b.id}`) || a.id.localeCompare(b.id));
}
