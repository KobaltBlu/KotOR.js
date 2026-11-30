/**
 * A frame clock: call `update()` once per step, then read `getDelta()` /
 * `getElapsed()` (seconds) as often as needed. API-compatible with three.js
 * `Timer`, including the optional Page Visibility hookup.
 */
export class Timer {
  private previousTime = 0;
  private currentTime = 0;
  private readonly startTime = now();
  private delta = 0;
  private elapsed = 0;
  private timescale = 1;
  private document: Document | null = null;
  private visibilityHandler: (() => void) | null = null;

  /** Ignore time spent with the page hidden (the first step after it shows again is zero). */
  connect(document: Document): void {
    this.document = document;
    if (document.hidden !== undefined) {
      this.visibilityHandler = () => { if (document.hidden === false) this.reset(); };
      document.addEventListener('visibilitychange', this.visibilityHandler, false);
    }
  }

  disconnect(): void {
    if (this.visibilityHandler) this.document?.removeEventListener('visibilitychange', this.visibilityHandler);
    this.visibilityHandler = null;
    this.document = null;
  }

  /** Seconds between the last two updates, scaled. */
  getDelta(): number {
    return this.delta / 1000;
  }

  /** Seconds accumulated over every update, scaled. */
  getElapsed(): number {
    return this.elapsed / 1000;
  }

  getTimescale(): number {
    return this.timescale;
  }

  setTimescale(timescale: number): this {
    this.timescale = timescale;
    return this;
  }

  /** Restart the step timing from now (the next delta covers only time after this). */
  reset(): this {
    this.currentTime = now() - this.startTime;
    return this;
  }

  dispose(): void {
    this.disconnect();
  }

  /** Advance to `timestamp` (milliseconds, e.g. from requestAnimationFrame) or now. */
  update(timestamp?: number): this {
    if (this.visibilityHandler && this.document?.hidden === true) {
      this.delta = 0;
    } else {
      this.previousTime = this.currentTime;
      this.currentTime = (timestamp !== undefined ? timestamp : now()) - this.startTime;
      this.delta = (this.currentTime - this.previousTime) * this.timescale;
      this.elapsed += this.delta;
    }
    return this;
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
