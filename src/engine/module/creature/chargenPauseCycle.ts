import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

/** The idles a character generation preview breaks into now and then. */
export const CHARGEN_FIDGETS = ["greeting", "hturnl", "hturnr", "pausebrd", "pausesh", "pause3"] as const;

interface PauseCycleState {
  /** Milliseconds since the last fidget. */
  elapsedMs: number;
  /** Milliseconds until the next fidget. */
  nextMs: number;
}

const cycles = new WeakMap<object, PauseCycleState>();

const randInt = (rng: () => number, n: number) => Math.min(n - 1, Math.floor(rng() * n));

/** Ten to thirty seconds, in tenths of a second. */
const fidgetInterval = (rng: () => number) => (randInt(rng, 201) + 100) * 100;

const pickPause = (rng: () => number) => (randInt(rng, 2) === 1 ? "pause2" : "pause1");

/**
 * Character generation previews idle on pause1 or pause2. `start` begins that
 * loop at a random point (class selection); otherwise each call advances the
 * fidget timer by `delta` seconds and, when it runs out, lets the current
 * loop finish, plays a random fidget and goes back to a random pause.
 * The creature's own animation state stops replacing these clips while
 * it is shown in a menu.
 */
export function chargenPauseCycle(
  creature: { model?: GpuOdysseyModel | null; animationDrivenByMenu?: boolean },
  delta: number,
  start = false,
  rng: () => number = Math.random,
): void {
  const model = creature?.model;
  if(!model?.animationManager) return;
  creature.animationDrivenByMenu = true;

  let cycle = cycles.get(creature);
  if(!cycle){
    cycle = { elapsedMs: 0, nextMs: fidgetInterval(rng) };
    cycles.set(creature, cycle);
  }

  if(start){
    const pause = pickPause(rng);
    cycle.nextMs = fidgetInterval(rng);
    const phase = randInt(rng, 100);
    const clip = model.playAnimation(pause, true);
    if(clip) model.animationManager.currentAnimationState.elapsed = phase * clip.length * 0.01;
    return;
  }

  cycle.elapsedMs += Math.trunc(delta * 1000);
  if(cycle.elapsedMs < cycle.nextMs) return;

  const pause = pickPause(rng);
  const fidget = CHARGEN_FIDGETS[randInt(rng, CHARGEN_FIDGETS.length)];
  const manager = model.animationManager;
  const fidgetClip = model.resolveAnimation(fidget);
  if(fidgetClip){
    manager.addAnimationFlag(AuroraAnimationFlag.FIRE_FORGET);
    manager.playAnimation(fidgetClip, AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.FIRE_FORGET, manager.createAnimationState());
    const pauseClip = model.resolveAnimation(pause);
    if(pauseClip){
      const state = manager.createAnimationState();
      state.loop = true;
      manager.playAnimation(pauseClip, AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.REUSE | AuroraAnimationFlag.LOOPING, state);
    }
  }
  cycle.elapsedMs = 0;
  cycle.nextMs = fidgetInterval(rng);
}

const portraits = new WeakMap<object, { model: GpuOdysseyModel; waitSeconds: number }>();

/** One to four seconds. */
const portraitWait = (rng: () => number) => randInt(rng, 300) / 100 + 1;

/**
 * The character on the portrait screen stands on pause1 and every few seconds
 * looks about once. `start` begins the wait afresh when the screen opens.
 */
export function portraitPauseCycle(
  creature: { model?: GpuOdysseyModel | null; animationDrivenByMenu?: boolean },
  delta: number,
  start = false,
  rng: () => number = Math.random,
): void {
  const model = creature?.model;
  if(!model?.animationManager) return;
  creature.animationDrivenByMenu = true;

  let state = portraits.get(creature);
  // Another head is another model, with nothing playing yet.
  if(start || !state || state.model !== model){
    if(state && state.model !== model) model.playAnimation('pause1', true);
    state = { model, waitSeconds: portraitWait(rng) };
    portraits.set(creature, state);
    return;
  }

  state.waitSeconds -= delta;
  if(state.waitSeconds > 0) return;
  state.waitSeconds = portraitWait(rng);

  const manager = model.animationManager;
  const fidget = model.resolveAnimation(randInt(rng, 2) === 1 ? 'pause2' : 'listen');
  if(!fidget) return;
  manager.addAnimationFlag(AuroraAnimationFlag.FIRE_FORGET);
  manager.playAnimation(fidget, AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.FIRE_FORGET, manager.createAnimationState());
  const pause = model.resolveAnimation('pause1');
  if(!pause) return;
  const loop = manager.createAnimationState();
  loop.loop = true;
  manager.playAnimation(pause, AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.REUSE | AuroraAnimationFlag.LOOPING, loop);
}
