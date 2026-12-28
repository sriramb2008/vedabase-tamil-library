/**
 * Ensures an automatic scroll happens once per intentional navigation key,
 * never on unrelated re-renders or background state updates.
 */
export function createScrollKeyGuard() {
  let lastKey: string | null = null;
  return {
    shouldScroll(key: string): boolean {
      if (lastKey === key) return false;
      lastKey = key;
      return true;
    },
    reset(): void {
      lastKey = null;
    },
  };
}
