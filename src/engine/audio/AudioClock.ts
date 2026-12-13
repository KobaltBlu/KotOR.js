/**
 * The clock the audio code reads for fades, obstruction ages and voice ages.
 *
 * Normally it is the wall clock. While a machinima take renders its audio
 * frame by frame, the audio context runs on game time instead of wall time,
 * so the clock follows that context and timers wait in audio time. It never
 * goes backwards across a switch.
 *
 * @file AudioClock.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

interface PendingTimer { at: number; fn: () => void }

export class AudioClock {
  /** Seconds on the audio context driving the clock, or null for the wall clock. */
  private static source: (() => number) | null = null;
  /** Clock reading (ms) when the driving context was at zero. */
  private static base = 0;
  /** Added to the wall clock so it carries on from where an audio-driven stretch left it. */
  private static offset = 0;
  private static timers: PendingTimer[] = [];

  /** Milliseconds, comparable across the whole session. */
  static nowMs(): number {
    const source = AudioClock.source;
    if (source) return AudioClock.base + source() * 1000;
    return AudioClock.now() + AudioClock.offset;
  }

  /** True while the clock follows an audio context rather than the wall clock. */
  static get driven(): boolean {
    return !!AudioClock.source;
  }

  /** Follow an audio context's time (seconds) from now on. */
  static follow(seconds: () => number): void {
    const now = AudioClock.nowMs();
    AudioClock.base = now - seconds() * 1000;
    AudioClock.source = seconds;
  }

  /** Go back to the wall clock; timers still waiting run after what is left of their delay. */
  static release(): void {
    if (!AudioClock.source) return;
    const now = AudioClock.nowMs();
    AudioClock.source = null;
    AudioClock.offset = Math.max(AudioClock.offset, now - AudioClock.now());
    const pending = AudioClock.timers;
    AudioClock.timers = [];
    for (const timer of pending) globalThis.setTimeout(timer.fn, Math.max(0, timer.at - now));
  }

  /** Run `fn` after `ms` on this clock. */
  static setTimeout(fn: () => void, ms: number): void {
    if (!AudioClock.source) {
      globalThis.setTimeout(fn, ms);
      return;
    }
    AudioClock.timers.push({ at: AudioClock.nowMs() + Math.max(0, ms), fn });
  }

  /** Run the timers that are due (called each audio update). */
  static runDue(): void {
    if (!AudioClock.source || !AudioClock.timers.length) return;
    const now = AudioClock.nowMs();
    const due = AudioClock.timers.filter((timer) => timer.at <= now).sort((a, b) => a.at - b.at);
    if (!due.length) return;
    AudioClock.timers = AudioClock.timers.filter((timer) => timer.at > now);
    for (const timer of due) {
      try { timer.fn(); } catch (error) { console.error('AudioClock: timer failed', error); }
    }
  }

  private static now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }
}
