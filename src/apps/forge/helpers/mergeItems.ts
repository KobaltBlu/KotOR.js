/** The later lists win where they hold an item of the same name, and come first. */
export function mergeItems<T extends { resref: string }>(...lists: T[][]): T[] {
  const merged = new Map<string, T>();
  for (const list of [...lists].reverse()) {
    for (const item of list) {
      const key = item.resref.toLowerCase();
      if (!merged.has(key)) merged.set(key, item);
    }
  }
  return [...merged.values()];
}
