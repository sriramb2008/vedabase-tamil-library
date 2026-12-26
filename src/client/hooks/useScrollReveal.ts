import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** Reveals elements with .reveal-on-scroll when they enter the viewport (once).
 *  Safe by default: cards remain visible unless JS explicitly activates reveal mode. */
export function useScrollReveal(dep?: unknown) {
  const location = useLocation();
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const showAll = () => {
      document.querySelectorAll<HTMLElement>('.reveal-on-scroll').forEach((el) => el.classList.add('is-revealed'));
    };
    if (reduce || typeof IntersectionObserver === 'undefined') {
      root.classList.remove('reveal-ready');
      showAll();
      return;
    }

    root.classList.add('reveal-ready');

    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).classList.add('is-revealed');
          io.unobserve(entry.target);
          seen.delete(entry.target);
        }
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -4% 0px' });

    const observeNew = () => {
      document.querySelectorAll<HTMLElement>('.reveal-on-scroll:not(.is-revealed)').forEach((el) => {
        if (seen.has(el)) return;
        // If already in viewport, reveal immediately.
        const r = el.getBoundingClientRect();
        const inView = r.top < window.innerHeight * 0.96 && r.bottom > 0;
        if (inView) {
          el.classList.add('is-revealed');
          return;
        }
        seen.add(el);
        io.observe(el);
      });
    };

    // Initial scan + delayed rescans for async-loaded content.
    observeNew();
    const t1 = window.setTimeout(observeNew, 60);
    const t2 = window.setTimeout(observeNew, 250);
    const t3 = window.setTimeout(observeNew, 800);

    // Watch for cards rendered after catalogue loads.
    const mo = new MutationObserver(() => observeNew());
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      mo.disconnect();
      io.disconnect();
    };
  }, [location.pathname, dep]);
}
