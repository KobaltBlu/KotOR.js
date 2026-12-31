import { GameLoop } from "@engine/runtime/GameLoop";
import { GameState } from "@engine/runtime/GameState";
import { TextureLoader } from "@engine/loaders/TextureLoader";

/** How long a still picture goes on being drawn after something may have changed it, in milliseconds. */
const AWAKE_MS = 1000;

/** Anywhere on the page: a button or a key can change what a paused game shows. */
const PAGE_EVENTS = ['pointerdown', 'keydown', 'resize'] as const;
const HOST_EVENTS = ['pointermove', 'wheel'] as const;

const hasGamepad = () => !!navigator.getGamepads?.().some(Boolean);

/**
 * Keeps a game shown in a page from working for nothing: it never draws
 * faster than the screen, and stops while it can't be seen or is paused with
 * nothing changing.
 */
export class LoopRest {
  #awakeUntil = 0;
  #isShown = true;
  #host: HTMLElement | null = null;
  #resizes: ResizeObserver | null = null;

  /** @param doing `loading` is never held up, `still` is a paused game. */
  constructor(private readonly doing: () => 'loading' | 'moving' | 'still'){}

  begin(host: HTMLElement): void {
    this.#host = host;
    this.wake();
    for (const type of PAGE_EVENTS) window.addEventListener(type, this.wake, { capture: true, passive: true });
    for (const type of HOST_EVENTS) host.addEventListener(type, this.wake, { capture: true, passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.#resizes = new ResizeObserver(this.wake);
      this.#resizes.observe(host);
    }
    GameLoop.holdTick = this.#holds;
    GameLoop.followDisplay = true;
    if (GameState.OnReadyCalled) GameLoop.applyVSyncOption();
  }

  end(): void {
    for (const type of PAGE_EVENTS) window.removeEventListener(type, this.wake, { capture: true });
    for (const type of HOST_EVENTS) this.#host?.removeEventListener(type, this.wake, { capture: true });
    this.#resizes?.disconnect();
    this.#resizes = null;
    this.#host = null;
    if (GameLoop.holdTick === this.#holds) GameLoop.holdTick = null;
    GameLoop.followDisplay = false;
    if (GameState.OnReadyCalled) GameLoop.applyVSyncOption();
  }

  setShown(shown: boolean): void {
    this.#isShown = shown;
    this.wake();
  }

  readonly wake = (): void => {
    this.#awakeUntil = performance.now() + AWAKE_MS;
  };

  readonly #holds = (): boolean => {
    const doing = this.doing();
    if (doing === 'loading') return false;
    if (!this.#isShown) return true;
    if (doing === 'moving' || GameState.loadingTextures || TextureLoader.queue.length) this.wake();
    return performance.now() >= this.#awakeUntil && !hasGamepad();
  };
}
