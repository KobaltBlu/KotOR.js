/** Numbers that look random and are the same for the same two seeds. */
export function seededRandom(seed: number, step: number): () => number {
  let state = Math.imul(seed ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(step + 1, 0xC2B2AE35);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs steps of the game with chance and the clock taken from the step instead
 * of the page: each step has random numbers of its own, and no time goes by
 * within one, so a busy computer changes nothing. Both are back in between.
 */
export class SteadySteps {
  #step: number;
  readonly #startedAt = performance.now();
  readonly #startedOn = Date.now();

  /** `first` is the number of the step it begins with, for going on from one. */
  constructor(private readonly seed: number, private readonly stepSeconds: number, private readonly first = 0){
    this.#step = first;
  }

  run(work: () => void): void {
    const ms = (this.#step - this.first) * this.stepSeconds * 1000;
    const real = { random: Math.random, now: performance.now, date: Date.now };
    Math.random = seededRandom(this.seed, this.#step++);
    performance.now = () => this.#startedAt + ms;
    Date.now = () => Math.round(this.#startedOn + ms);
    try {
      work();
    } finally {
      Math.random = real.random;
      performance.now = real.now;
      Date.now = real.date;
    }
  }
}
