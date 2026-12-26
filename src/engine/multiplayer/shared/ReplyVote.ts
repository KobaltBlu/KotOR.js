/** Seconds the others have once someone has picked. */
export const VOTE_SECONDS = 20;
const HIGHEST_ROLL = 100;

export const throwDie = (): number => 1 + Math.floor(Math.random() * HIGHEST_ROLL);

/** One choice made by the whole group: everyone picks, everyone who picked rolls, the highest roll decides. */
export class ReplyVote {
  /** What each player picked. */
  readonly picks = new Map<number, number>();
  /** Counts down from the first pick; undefined before it. */
  secondsLeft?: number;

  constructor(private roll: () => number = throwDie){}

  /** False when this player has picked already. */
  pick(player: number, reply: number): boolean {
    if(this.picks.has(player)) return false;
    this.picks.set(player, reply);
    this.secondsLeft ??= VOTE_SECONDS;
    return true;
  }

  /**
   * Call every frame with everyone who may pick. Returns the group's reply once
   * there is one: that of `decider`, who is waited for, when it is up to them.
   */
  update(delta: number, voters: readonly number[], decider?: number): number | undefined {
    for(const player of [...this.picks.keys()]) if(!voters.includes(player)) this.picks.delete(player);
    if(!this.picks.size){
      this.secondsLeft = undefined;
      return undefined;
    }
    this.secondsLeft = Math.max(0, (this.secondsLeft ?? VOTE_SECONDS) - delta);
    if(this.secondsLeft > 0 && !voters.every((player) => this.picks.has(player))) return undefined;
    return decider === undefined ? this.#decide() : this.picks.get(decider);
  }

  #decide(): number {
    let leaders = [...this.picks.values()];
    do{
      const rolls = leaders.map(() => this.roll());
      const best = Math.max(...rolls);
      leaders = leaders.filter((_, i) => rolls[i] === best);
    }while(leaders.length > 1);
    return leaders[0];
  }
}
