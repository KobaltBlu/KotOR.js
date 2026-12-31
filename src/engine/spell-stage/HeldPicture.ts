import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GameLoop } from "@engine/runtime/GameLoop";

/** Keeps the game's picture up as it is while something is drawn that is not meant to be seen. */
export class HeldPicture {
  #cover: HTMLCanvasElement | null = null;
  #holders = 0;

  /** Returns what lets go of it. Held twice, it stays until both have let go. */
  hold(): () => void {
    if (this.#holders++ === 0) this.#cover = coverGame();
    let isHeld = true;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      if (--this.#holders > 0) return;
      this.#cover?.remove();
      this.#cover = null;
    };
  }
}

/** Lays a copy of what the game shows over it. */
function coverGame(): HTMLCanvasElement | null {
  const game = GpuAreaView.instance?.canvas;
  if (!game?.width || !game.height) return null;
  const cover = document.createElement('canvas');
  cover.width = game.width;
  cover.height = game.height;
  cover.className = game.className;
  cover.style.cssText = game.style.cssText;
  cover.style.pointerEvents = 'none';
  // A canvas can only be copied for sure in the same task it was drawn in.
  GameLoop.present();
  cover.getContext('2d')?.drawImage(game, 0, 0);
  game.after(cover);
  return cover;
}
