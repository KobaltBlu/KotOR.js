import { HostStage } from "@engine/multiplayer/session/HostStage";

/** Seconds a guest stays on the load screen once the host is in and nothing has arrived. */
const GIVE_UP_AFTER = 10;

export interface GuestWaitState {
  stage: HostStage;
  /** Their character is finished. */
  isDone: boolean;
  /** They look at the multiplayer screen. */
  isInLobby: boolean;
  /** The host's game is on its way here. */
  isReceiving: boolean;
}

/** What a guest without a game to play is shown: a box over their character, or the load screen. */
export type WaitView = 'none' | 'box' | 'load';

export class GuestWait {
  #loads = false;
  #hostInSince?: number;

  constructor(private now: () => number){}

  look({ stage, isDone, isInLobby, isReceiving }: GuestWaitState): WaitView {
    if(stage === HostStage.Loading){
      if(isDone || isInLobby) this.#loads = true;
      this.#hostInSince = undefined;
    }else if(stage !== HostStage.Playing){
      this.#loads = false;
    }else if(this.#loads){
      if(isReceiving || this.#hostInSince === undefined) this.#hostInSince = this.now();
      // A scene or a minigame may keep them out for long.
      if(this.now() - this.#hostInSince > GIVE_UP_AFTER) this.#loads = false;
    }
    return this.#loads ? 'load' : isDone ? 'box' : 'none';
  }

  reset(): void {
    this.#loads = false;
    this.#hostInSince = undefined;
  }
}

/** What the box tells a guest whose character is finished. */
export function guestWaitNotice(stage: HostStage, host: string): string {
  switch(stage){
    case HostStage.MakingHero: return `Waiting for ${host} to finish their character.`;
    case HostStage.Loading: return `Waiting for ${host} to load the area.`;
    case HostStage.Playing: return `Waiting to join ${host}'s game.`;
    default: return `Waiting for ${host} to start the game.`;
  }
}
