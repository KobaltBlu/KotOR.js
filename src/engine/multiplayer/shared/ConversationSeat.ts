import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";

export type DialogBody = SharedBody<SharedEvent.Dialog>;

/** What a player can do in a conversation. */
export enum TalkMove {
  Reply = 1,
  Skip = 2,
  Leave = 3,
}

/** How the conversation should look to this player. */
export interface ConversationLook {
  /** Shown over the conversation; empty when there is nothing to say. */
  notice: string;
  canPick: boolean;
  /** The reply this player picked, or -1. */
  marked: number;
  /** Replies that are not for this player to pick. */
  barred: readonly number[];
}

interface Table {
  self(): number;
  /** The character this player has, or the player's own name while they have none. */
  nameOf(playerId: number): string;
  now(): number;
}

export const listNames = (names: string[]): string => names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** One player's place in the conversation: what they may do in it and what they are told about it. */
export class ConversationSeat {
  #body?: DialogBody;
  #takenAt = 0;
  #pick = -1;

  constructor(private table: Table){}

  take(body: DialogBody): void {
    const before = this.#body;
    if(!before || !body.open || before.conversation !== body.conversation || before.line !== body.line) this.#pick = -1;
    this.#body = body;
    this.#takenAt = this.table.now();
  }

  /** Everyone picks once; after that there are only the others to wait for. */
  get canPick(): boolean {
    const body = this.#body;
    if(this.#isWatching(body)) return false;
    if(!body?.voting) return true;
    const self = this.table.self();
    return this.#pick < 0 && body.voters.some((v) => v.player === self && !v.picked);
  }

  canPickReply(reply: number): boolean {
    return this.canPick && !this.#barred().includes(reply);
  }

  /** What only the one who pays can pick. */
  #barred(): readonly number[] {
    const body = this.#body;
    return body?.voting && body.payer !== this.table.self() ? body.costly : [];
  }

  /** This conversation is another player's alone. */
  #isWatching(body?: DialogBody): boolean {
    return !!body?.speaker && !body.voters.some((v) => v.player === this.table.self());
  }

  picked(reply: number): void {
    if(this.#body?.voting) this.#pick = reply;
  }

  look(): ConversationLook | undefined {
    const body = this.#body;
    if(!body?.open) return undefined;
    return { notice: this.#notice(body), canPick: this.canPick, marked: this.#pick, barred: this.#barred() };
  }

  #notice(body: DialogBody): string {
    if(this.#isWatching(body)) return body.voters.length ? `Only ${this.table.nameOf(body.voters[0].player)} can answer here.` : '';
    const self = this.table.self();
    return this.#wishNotice(body, body.leaves, self, 'end this conversation')
      || (body.waiting ? this.#choiceNotice(body, self) : this.#wishNotice(body, body.skips, self, 'skip this line'));
  }

  #choiceNotice(body: DialogBody, self: number): string {
    const { nameOf } = this.table;
    if(!body.voting) return '';
    const missing = body.voters.filter((v) => !v.picked && !(v.player === self && this.#pick >= 0));
    const left = Math.max(0, Math.ceil(body.seconds - (this.table.now() - this.#takenAt)));
    const time = body.seconds > 0 ? ` ${left} ${left === 1 ? 'second' : 'seconds'} left.` : '';
    if(missing.some((v) => v.player === self)) {
      const rule = this.#barred().length && body.payer >= 0 ? ` Only ${nameOf(body.payer)} can pick what costs credits.` : '';
      return `Pick a reply.${rule}${time}`;
    }
    return missing.length ? `Waiting for ${listNames(missing.map((v) => nameOf(v.player)))}.${time}` : '';
  }

  /** What only happens once everyone wants it. */
  #wishNotice(body: DialogBody, wishers: readonly number[], self: number, what: string): string {
    if(!wishers.length) return '';
    const { nameOf } = this.table;
    if(!wishers.includes(self)) return `${listNames(wishers.map(nameOf))} ${wishers.length > 1 ? 'want' : 'wants'} to ${what}.`;
    return `Waiting for ${listNames(body.voters.filter((v) => !wishers.includes(v.player)).map((v) => nameOf(v.player)))} to ${what}.`;
  }
}
