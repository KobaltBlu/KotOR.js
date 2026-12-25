/** Seconds the others have once someone has picked. */
export const VOTE_SECONDS = 20;
/** Seconds the rolls stay up before the conversation goes on. */
export const RESULT_SECONDS = 3;
const HIGHEST_ROLL = 100;

export interface Ballot {
  reply: number;
  /** 0 until everyone's dice are thrown. */
  roll: number;
}

const throwDie = (): number => 1 + Math.floor(Math.random() * HIGHEST_ROLL);

/** One choice made by the whole group: everyone picks, everyone who picked rolls, the highest roll decides. */
export class ReplyVote {
  readonly ballots = new Map<number, Ballot>();
  /** Counts down from the first pick; undefined before it. */
  secondsLeft?: number;
  winner?: number;
  #shown = RESULT_SECONDS;

  constructor(private roll: () => number = throwDie){}

  /** False when this player has picked already, or it is too late. */
  pick(player: number, reply: number): boolean {
    if(this.winner !== undefined || this.ballots.has(player)) return false;
    this.ballots.set(player, { reply, roll: 0 });
    this.secondsLeft ??= VOTE_SECONDS;
    return true;
  }

  /** Call every frame with everyone who may pick. Returns the group's reply once its rolls have been up for a while. */
  update(delta: number, voters: readonly number[]): number | undefined {
    if(this.winner !== undefined){
      this.#shown -= delta;
      return this.#shown <= 0 ? this.ballots.get(this.winner)?.reply : undefined;
    }
    for(const player of [...this.ballots.keys()]) if(!voters.includes(player)) this.ballots.delete(player);
    if(!this.ballots.size){
      this.secondsLeft = undefined;
      return undefined;
    }
    this.secondsLeft = Math.max(0, (this.secondsLeft ?? VOTE_SECONDS) - delta);
    if(this.secondsLeft === 0 || voters.every((player) => this.ballots.has(player))) this.#decide();
    return undefined;
  }

  #decide(): void {
    let tied = [...this.ballots.keys()];
    while(tied.length){
      for(const player of tied) this.ballots.get(player)!.roll = this.roll();
      const best = Math.max(...[...this.ballots.values()].map((b) => b.roll));
      const leaders = [...this.ballots].filter(([, b]) => b.roll === best).map(([player]) => player);
      if(leaders.length === 1){
        this.winner = leaders[0];
        return;
      }
      tied = leaders;
    }
  }
}
