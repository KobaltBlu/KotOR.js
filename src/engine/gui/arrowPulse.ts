/** Time the scroll arrows take to fade one way, in seconds. */
const HALF_CYCLE = 0.75;
const DIM = 0.2;

let timeLeft = HALF_CYCLE;
let fadingIn = true;
let alpha = DIM;

/** Move the pulse all scroll arrows share on by one frame. Call once a frame, however many lists are open. */
export function advanceArrowPulse(delta: number): void {
  timeLeft -= delta;
  if(timeLeft <= 0){
    fadingIn = !fadingIn;
    timeLeft = HALF_CYCLE;
  }
  const done = (HALF_CYCLE - timeLeft) / HALF_CYCLE;
  alpha = fadingIn ? DIM + (1 - DIM) * done : 1 - (1 - DIM) * done;
}

export function arrowPulseAlpha(): number {
  return alpha;
}
