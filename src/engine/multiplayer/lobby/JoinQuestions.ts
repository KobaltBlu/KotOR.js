import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { JoinRequest } from "@engine/multiplayer/session/HostSession";
import { GameState } from "@engine/runtime/GameState";

const LOOK_AGAIN_MS = 500;

/** Asks the host about everyone who wants to join, one after the other, wherever they are in the game. */
export class JoinQuestions {
  #requests: JoinRequest[] = [];
  #asked?: JoinRequest;
  #yes?: () => void;
  #timer?: ReturnType<typeof setTimeout>;

  add(request: JoinRequest): void {
    this.#requests.push(request);
    this.#next();
  }

  /** They were answered, or gave up. */
  drop(id: number): void {
    this.#requests = this.#requests.filter((r) => r.id !== id);
    if(this.#asked?.id === id) this.#close();
    // The box that was just answered still has to close.
    this.#later(0);
  }

  clear(): void {
    clearTimeout(this.#timer);
    this.#requests = [];
    this.#close();
  }

  #later(ms: number): void {
    clearTimeout(this.#timer);
    if(this.#requests.length) this.#timer = setTimeout(() => this.#next(), ms);
  }

  /** Other questions use the same box, and may have taken it over. */
  #isShown(): boolean {
    const { InGameConfirm } = GameState.MenuManager;
    return !!this.#asked && InGameConfirm.isVisible() && InGameConfirm.onOk === this.#yes;
  }

  #close(): void {
    if(this.#isShown()) GameState.MenuManager.InGameConfirm.close();
    this.#asked = undefined;
  }

  /** Where a question would not be seen, or be in the way of another. */
  #mustWait(): boolean {
    const { InGameConfirm, MenuTextEntry, MenuAmount } = GameState.MenuManager;
    return GameState.loadingModule || GameState.VideoManager.isMoviePlaying() || GameState.Mode === EngineMode.MINIGAME
      || InGameConfirm.isVisible() || MenuTextEntry.isVisible() || !!MenuAmount?.isVisible();
  }

  #next(): void {
    // Whatever closes the box without an answer, the question comes back.
    this.#later(LOOK_AGAIN_MS);
    if(this.#isShown()) return;
    this.#asked = undefined;
    const request = this.#requests[0];
    if(!request || this.#mustWait()) return;
    this.#asked = request;
    const answered = (answer: () => void) => () => {
      this.#asked = undefined;
      answer();
    };
    this.#yes = answered(request.approve);
    // The game reads <...> in its text as a token to fill in.
    const name = request.name.replace(/[<>]/g, '');
    GameState.MenuManager.InGameConfirm.showYesNo(`${name} is trying to join your game.\n\nLet them in?`, this.#yes, answered(request.decline), { label: 'Block', act: answered(request.block) });
  }
}
