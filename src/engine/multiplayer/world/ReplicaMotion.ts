/** How far behind the newest update a guest shows the world, so there is always one to move towards. */
export const DISPLAY_DELAY = 0.15;
/** A jump longer than this is a teleport, not a walk. */
const TELEPORT_DISTANCE = 4;
const MAX_SAMPLES = 16;

export interface MotionSample {
  time: number;
  x: number;
  y: number;
  z: number;
  facing: number;
}

function turnBetween(from: number, to: number, part: number): number {
  let turn = (to - from) % (Math.PI * 2);
  if(turn > Math.PI) turn -= Math.PI * 2;
  if(turn < -Math.PI) turn += Math.PI * 2;
  return from + turn * part;
}

/** Smooths the host's updates of one object into steady motion. */
export class ReplicaMotion {
  #samples: MotionSample[] = [];

  push(sample: MotionSample): void {
    const last = this.#samples[this.#samples.length - 1];
    if(last){
      if(sample.time <= last.time){
        this.#samples.pop();
      }else if(Math.hypot(sample.x - last.x, sample.y - last.y) > TELEPORT_DISTANCE){
        this.#samples.length = 0;
      }else if(sample.time - last.time > DISPLAY_DELAY * 2){
        // It stood still until now; without this it would creep over the whole gap.
        this.#samples.push({ ...last, time: sample.time - DISPLAY_DELAY });
      }
    }
    this.#samples.push({ ...sample });
    if(this.#samples.length > MAX_SAMPLES) this.#samples.shift();
  }

  /** Where the object is at `time` on the host's clock. */
  at(time: number): MotionSample | undefined {
    const samples = this.#samples;
    while(samples.length > 1 && samples[1].time <= time) samples.shift();
    const from = samples[0];
    const to = samples[1];
    if(!from || !to || time <= from.time) return from;
    const part = (time - from.time) / (to.time - from.time);
    return {
      time,
      x: from.x + (to.x - from.x) * part,
      y: from.y + (to.y - from.y) * part,
      z: from.z + (to.z - from.z) * part,
      facing: turnBetween(from.facing, to.facing, part),
    };
  }
}
