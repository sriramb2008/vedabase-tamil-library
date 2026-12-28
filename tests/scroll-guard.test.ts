import { describe, it, expect } from 'vitest';
import { createScrollKeyGuard } from '../src/client/lib/scrollGuard';

describe('Reader automatic scroll guard', () => {
  it('scrolls once per intentional navigation key and never on repeated state updates', () => {
    const guard = createScrollKeyGuard();
    expect(guard.shouldScroll('adv:page_6.html--u1:')).toBe(true);
    // Repeated renders / progress saves / settings updates for the same target must not scroll again.
    for (let i = 0; i < 20; i++) {
      expect(guard.shouldScroll('adv:page_6.html--u1:')).toBe(false);
    }
    // A different intentional navigation triggers one scroll.
    expect(guard.shouldScroll('adv:page_7.html:')).toBe(true);
    expect(guard.shouldScroll('adv:page_7.html:')).toBe(false);
    // Switching back to a previous target also triggers exactly one scroll.
    expect(guard.shouldScroll('adv:page_6.html--u1:')).toBe(true);
    expect(guard.shouldScroll('adv:page_6.html--u1:')).toBe(false);
    guard.reset();
    expect(guard.shouldScroll('adv:page_6.html--u1:')).toBe(true);
  });
});
