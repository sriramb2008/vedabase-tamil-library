/**
 * Pure, deterministic reading timer.
 *
 * Time is only accumulated while the timer is "active" (the reader page is visible and focused)
 * and only up to `idleTimeoutMs` after the reader's last interaction. Any gap beyond the idle
 * window is never counted. The clock is always supplied by the caller, which makes this class
 * fully testable without real timers.
 */
export class ReadingTimer {
  active = false;
  private lastTickAt: number | null = null;
  private lastActivityAt = 0;
  private accumulated = 0;

  constructor(private readonly idleTimeoutMs: number = 120_000) {}

  /** Total active milliseconds credited since construction (updated by tick/pause/activity). */
  get totalMs(): number {
    return this.accumulated;
  }

  /** Start (or resume) counting. Resets the idle window to `now`. */
  start(now: number): void {
    if (this.active) {
      this.activity(now);
      return;
    }
    this.active = true;
    this.lastTickAt = now;
    this.lastActivityAt = now;
  }

  private credit(now: number): number {
    if (!this.active || this.lastTickAt === null) return 0;
    const cutoff = this.lastActivityAt + this.idleTimeoutMs;
    const end = Math.min(now, cutoff);
    const delta = Math.max(0, end - this.lastTickAt);
    this.accumulated += delta;
    this.lastTickAt = Math.max(this.lastTickAt, end);
    return delta;
  }

  /**
   * Record user interaction. Restarts an idle-expired timer; the idle gap itself is not counted.
   * Returns any milliseconds credited up to the idle cutoff.
   */
  activity(now: number): number {
    if (!this.active) {
      this.start(now);
      return 0;
    }
    const delta = this.credit(now);
    this.lastActivityAt = now;
    this.lastTickAt = now;
    return delta;
  }

  /**
   * Advance the clock. Returns the newly credited milliseconds (>= 0).
   * Automatically deactivates once the idle window has fully elapsed without interaction.
   */
  tick(now: number): number {
    if (!this.active || this.lastTickAt === null) return 0;
    const delta = this.credit(now);
    if (now - this.lastActivityAt >= this.idleTimeoutMs) {
      this.active = false;
      this.lastTickAt = null;
    }
    return delta;
  }

  /** Pause counting (tab hidden, window blurred, page closing). Returns newly credited ms. */
  pause(now: number): number {
    const delta = this.credit(now);
    this.active = false;
    this.lastTickAt = null;
    return delta;
  }
}
