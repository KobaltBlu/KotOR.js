import type { ClientCombatModeCreature } from "@engine/combat/combatEngagement";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { PlayerNews, RequestLook } from "@engine/multiplayer/player-actions/playerRequest";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { clipText } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

/** Seconds until a question that nobody answers is taken back. */
const ANSWER_TIME = 60;

type Fighter = ClientCombatModeCreature & { isDead(): boolean; combatData?: { combatState?: boolean } };

export interface RequestDesk {
  nameOf(player: number): string;
  /** Everyone this player plays. Empty while they are not in the game. */
  charactersOf(player: number): Fighter[];
  isPlayingPazaak(): boolean;
  isTrading(player: number): boolean;
  tell(player: number, news: PlayerNews): void;
}

/** Something one player wants to do with another, who has to agree to it. */
export interface Proposal {
  /** What they would do, as in "You can't trade right now". */
  what: string;
  /** Tells the one who asks what they did, unless they know. */
  asked?: string;
  question: string;
  /** Tells the one who asked about a no. */
  refused: string;
  /** Can be done while someone fights or is down. */
  isAnytime?: boolean;
  /** Why it can't go on for a reason of its own; empty when it can. */
  obstacle?(): string;
  agreed(): void;
}

interface Request extends Proposal {
  from: number;
  to: number;
  serial: number;
  module: unknown;
  until: number;
}

/** An enemy on the way to someone fights before they do. */
const isAttacked = (characters: readonly unknown[]): boolean => !!GameState.module?.area?.creatures.some((enemy: Fighter) => {
  const { combatData, combatRound } = enemy;
  return combatData?.combatState && !enemy.isDead() && !characters.includes(enemy)
    && [combatRound?.attackTarget, combatData.lastAttemptedAttackTarget, combatData.lastAttackTarget].some((target) => target && characters.includes(target));
});

/**
 * On the host: what players ask of each other, such as to trade. The other
 * gets a yes or no question, and nothing comes of it unless they say yes. A
 * player is in one request at a time.
 */
export class HostRequests {
  #requests: Request[] = [];
  #count = 0;
  /** What scripts asked for while something else went on. */
  #waiting: { from: number; to: number; what: string; module: unknown; begin: () => void }[] = [];

  constructor(private desk: RequestDesk, private now: () => number){}

  #of(player: number): Request | undefined {
    return this.#requests.find(({ from, to }) => from === player || to === player);
  }

  /** Why these two can't do something together while things are as they are; empty when they can. */
  hindrance(from: number, to: number, what: string, isAnytime = false): string {
    const both = [from, to].map((player) => this.desk.charactersOf(player));
    if(GameState.Mode === EngineMode.DIALOG || GameState.CutsceneManager.active) return 'Wait until the conversation is over';
    if(GameState.loadingModule || (GameState.Mode !== EngineMode.INGAME && GameState.Mode !== EngineMode.GUI)) return `You can't ${what} right now`;
    if(both.some((characters) => !characters.length)) return 'That player isn\'t here';
    if(this.desk.isPlayingPazaak()) return 'Wait until the game of Pazaak is over';
    if(isAnytime) return '';
    if(both.flat().some((c) => c.combatData?.combatState) || isAttacked(both.flat())) return `You can't ${what} during a fight`;
    if(both.flat().some((c) => c.isDead())) return `You can't ${what} while someone is down`;
    return '';
  }

  /** `from` was asked the same by `to`. */
  isAskedBack(from: number, to: number, what: string): boolean {
    const request = this.#of(from);
    return request?.from === to && request.to === from && request.what === what;
  }

  /** Why `from` can't ask `to` now; empty when they can. */
  obstacle(from: number, to: number, what: string, isAnytime = false): string {
    const hindrance = this.hindrance(from, to, what, isAnytime);
    if(hindrance) return hindrance;
    if(this.desk.isTrading(from)) return 'You are already trading';
    const name = this.desk.nameOf(to);
    if(this.desk.isTrading(to)) return `${name} is trading with someone else`;
    const own = this.#of(from);
    if(own) return own.from === from ? `Waiting for ${this.desk.nameOf(own.to)} to answer` : `${this.desk.nameOf(own.from)} waits for your answer`;
    return this.#of(to) ? `${name} is busy with someone else` : '';
  }

  ask(from: number, to: number, proposal: Proposal): void {
    const why = this.obstacle(from, to, proposal.what, proposal.isAnytime) || proposal.obstacle?.();
    if(why) throw new OrderRefused(why);
    this.#requests.push({ ...proposal, from, to, serial: ++this.#count, module: GameState.module, until: this.now() + ANSWER_TIME });
    if(proposal.asked) this.#tell(from, proposal.asked);
  }

  /** For a script: `begin` is called at once, or at the end of a conversation. */
  later(from: number, to: number, what: string, begin: () => void): void {
    if(!this.#waiting.some((w) => w.from === from && w.to === to && w.what === what)) this.#waiting.push({ from, to, what, module: GameState.module, begin });
  }

  #tell(player: number, words: string): void {
    this.desk.tell(player, { words, received: false });
  }

  #drop(request: Request): void {
    this.#requests.splice(this.#requests.indexOf(request), 1);
  }

  /** Why the request can't go on; empty when it can. */
  #whyNot({ from, to, what, module, isAnytime, obstacle }: Request): string {
    if(module !== GameState.module || GameState.loadingModule) return 'You are leaving the area';
    return this.hindrance(from, to, what, isAnytime) || obstacle?.() || '';
  }

  answer(player: number, serial: number, isYes: boolean): void {
    const request = this.#of(player);
    // It was taken back while this was on its way.
    if(!request || request.to !== player || request.serial !== serial) return;
    const why = isYes ? this.#whyNot(request) : '';
    this.#drop(request);
    if(why) for(const id of [request.from, request.to]) this.#tell(id, `${why}.`);
    else if(isYes) request.agreed();
    else this.#tell(request.from, request.refused);
  }

  /** Asking someone who has asked the same is as good as a yes. */
  agree(from: number, to: number, what: string): void {
    const request = this.#of(from);
    if(request && this.isAskedBack(from, to, what)) this.answer(from, request.serial, true);
  }

  /** Call every frame, also while an area loads. */
  update(): void {
    for(const request of [...this.#requests]){
      const why = this.#whyNot(request);
      if(!why && this.now() < request.until) continue;
      this.#drop(request);
      if(why) for(const id of [request.from, request.to]) this.#tell(id, `${why}.`);
      else this.#tell(request.from, `${this.desk.nameOf(request.to)} didn't answer.`);
    }
    if(!this.#waiting.length || GameState.CutsceneManager.active || GameState.Mode === EngineMode.DIALOG) return;
    for(const { from, to, what, module, begin } of this.#waiting.splice(0)){
      if(module !== GameState.module) continue;
      const why = this.obstacle(from, to, what);
      if(why) this.#tell(from, `${why}.`);
      else begin();
    }
  }

  /** Someone lost the connection or was removed. */
  left(player: number): void {
    const request = this.#of(player);
    if(!request) return;
    this.#drop(request);
    if(request.to === player) this.#tell(request.from, `${this.desk.nameOf(player)} has left.`);
  }

  /** The question this player has to answer. */
  lookFor(player: number): RequestLook {
    const request = this.#of(player);
    return request?.to === player ? { serial: request.serial, question: clipText(request.question, 256) } : { serial: 0, question: '' };
  }

  topicFor(player: number): SharedTopic {
    const look = this.lookFor(player);
    return { key: 'request', kind: SharedEvent.Request, mark: String(look.serial), encode: () => encodeShared(SharedEvent.Request, look) };
  }
}
