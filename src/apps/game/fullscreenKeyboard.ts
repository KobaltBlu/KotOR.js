/**
 * Fullscreen for the browser game.
 *
 * Alt+Enter toggles fullscreen, as in the original games. While the page is
 * fullscreen the keyboard is locked to the game, so keys the browser would
 * otherwise take (Esc, Tab with Alt, Ctrl+W and others) reach the game. The
 * browser still lets the player leave by holding Esc.
 *
 * The desktop app has its own window handling and does not use this.
 */

interface KeyboardLock {
  lock(keyCodes?: string[]): Promise<void>;
  unlock(): void;
}

const keyboard = (): KeyboardLock | undefined => (navigator as any).keyboard;

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch (e) {
    console.warn('Fullscreen toggle failed', e);
  }
}

function onFullscreenChange(): void {
  const lock = keyboard();
  if (!lock) return;
  if (document.fullscreenElement) {
    lock.lock().catch((e) => console.warn('Keyboard lock unavailable', e));
  } else {
    lock.unlock();
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  toggleFullscreen();
}

let installed = false;

export function installFullscreenKeyboard(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // Capture phase, so the game's own key handling never sees the toggle.
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('fullscreenchange', onFullscreenChange);
}
