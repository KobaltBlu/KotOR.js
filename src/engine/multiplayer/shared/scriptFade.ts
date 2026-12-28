import { FadeOverlayState } from "@engine/enums/engine/FadeOverlayState";
import type { Module } from "@engine/module/Module";
import { isGuestsOwn } from "@engine/multiplayer/multiplayerRole";
import { privateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";
import { encodeShared, FadeKind, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

type Fade = SharedBody<SharedEvent.Fade>;

const CLEAR: Fade = { kind: FadeKind.Clear, wait: 0, seconds: 0, r: 0, g: 0, b: 0, holds: false };

/**
 * On the host: once a script fades the screen, guests are told how it looks
 * until it is clear again, whatever clears it. So no guest is left in the dark.
 */
export class HostFade {
  #module?: Module;
  #isFollowing = false;
  #mark = '';
  #look = CLEAR;

  /** Call after a script changed the fade. */
  follow(): void {
    const speaker = privateSpeaker();
    // The host's private talk is theirs alone to see.
    if(speaker && !isGuestsOwn(speaker)) return;
    this.#module = GameState.module;
    this.#isFollowing = true;
  }

  topic(): SharedTopic {
    if(this.#module !== GameState.module){
      this.#module = GameState.module;
      this.#isFollowing = false;
      this.#mark = '';
    }
    this.#look = CLEAR;
    if(this.#isFollowing) this.#update();
    const look = this.#look;
    return { key: 'fade', kind: SharedEvent.Fade, mark: this.#mark, encode: () => encodeShared(SharedEvent.Fade, look) };
  }

  #update(): void {
    const { changes, state, holdForScript: holds, dialogFade, wait, duration, elapsed, material } = GameState.FadeOverlayManager;
    this.#mark = `${changes}/${holds}`;
    // Guests see the fades of a conversation's lines by themselves. Until theirs starts, or if it never does, the script's one lifts.
    const isDialogs = dialogFade && !holds;
    const isDone = state === FadeOverlayState.FADED_OUT || state === FadeOverlayState.FADED_IN;
    const isOut = state === FadeOverlayState.FADED_OUT || state === FadeOverlayState.FADING_OUT;
    const { r, g, b } = material.color;
    if(isDialogs) this.#look = { kind: FadeKind.FromColor, wait: 0, seconds: GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH, r, g, b, holds };
    else if(state === FadeOverlayState.NONE) this.#look = { ...CLEAR, holds };
    else this.#look = {
      kind: isOut ? FadeKind.ToColor : FadeKind.FromColor,
      wait: isDone ? 0 : Math.max(0, wait - elapsed),
      seconds: isDone ? 0 : Math.max(0, Math.min(duration, wait + duration - elapsed)),
      r, g, b, holds,
    };
    if(!holds && (isDialogs || state === FadeOverlayState.NONE || state === FadeOverlayState.FADED_IN)) this.#isFollowing = false;
  }
}

/** On a guest: shows the host's script fades. */
export class FadeFollower {
  /** Which change of the overlay was the host's. */
  #shown = -1;

  show({ kind, wait, seconds, r, g, b, holds }: Fade): void {
    const fades = GameState.FadeOverlayManager;
    fades.holdForScript = false;
    if(kind === FadeKind.Clear){
      if(this.#shown === fades.changes) fades.Stop();
    }else{
      if(kind === FadeKind.ToColor) fades.FadeOut(seconds, r, g, b, wait);
      else fades.FadeIn(seconds, r, g, b, wait);
      this.#shown = fades.changes;
    }
    fades.holdForScript = holds;
  }

  /** The area goes away, and its own loading clears the screen. */
  end(): void {
    GameState.FadeOverlayManager.holdForScript = false;
  }
}
