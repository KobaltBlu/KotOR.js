/**
 * Overlay animations started by SWMG_PlayAnimation on a minigame object.
 *
 * A minigame object owns several models (a swoop player has the bike, the
 * HUD camera and the distortion effect), and the scripts play one name on
 * all of them: the race's gear shift plays gearN / gearNl on the bike and
 * on the HUD camera, where they slide the gear chevrons into view. Each model
 * keeps its own overlay, so replaying a name only replaces that model's
 * copy. Names match without regard to case (the race heartbeat plays
 * "MinOne0" against the model's "minone0").
 *
 * @file mgOverlayAnimations.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import type { OdysseyModelAnimationManagerState } from "@core/enums/odyssey/OdysseyModelAnimationManagerState";
import { isOverlayRun, isQueuedRun } from "@engine/odyssey/AnimRun";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

export interface MGOverlayManager {
  model?: unknown;
  currentAnimation?: { name?: string } | null;
}

function sameName(a: string | undefined, b: string): boolean {
  return (a ?? '').toLowerCase().trim() === b;
}

/** Drop this model's overlay of `name`, if it has one. */
export function removeModelOverlay<T extends MGOverlayManager>(managers: T[], model: unknown, name: string): void {
  const key = name.toLowerCase().trim();
  const index = managers.findIndex((am) => am?.model === model && sameName(am?.currentAnimation?.name, key));
  if(index >= 0){
    managers.splice(index, 1);
  }
}

/** Take a clip off the model wherever it plays; returns how far it had got, unless it had played out. */
function takeClip(
  managers: OdysseyModelAnimationManager[],
  model: GpuOdysseyModel,
  key: string
): OdysseyModelAnimationManagerState | undefined {
  const overlay = managers.find((am) => am.model === model && sameName(am.currentAnimation?.name, key));
  let playing = overlay?.currentAnimationState;
  removeModelOverlay(managers, model, key);
  const base = model.animationManager;
  base.runs = base.runs.filter((run) => {
    if(isOverlayRun(run) || !sameName(run.animation?.name, key)) return true;
    if(!run.done && !run.fadingOut) playing = run.state;
    return false;
  });
  return playing;
}

/**
 * Play a clip on every model that has it.
 * - neither option: replaces the clip that is playing
 * - queue: starts once the playing clip has finished
 * - overlay: plays over the others, the newest on top
 * A clip that is already playing carries on from where it was. An empty name,
 * or "NULL", stops everything.
 */
export function playMiniGameAnimation(
  managers: OdysseyModelAnimationManager[],
  models: GpuOdysseyModel[],
  name: string,
  loop: boolean,
  queue: boolean,
  overlay: boolean
): void {
  const key = (name ?? '').toLowerCase().trim();
  if(!key || key === 'null'){
    managers.length = 0;
    for(const model of models) model?.stopAnimation?.();
    return;
  }

  for(const model of models){
    const clip: OdysseyModelAnimation | undefined = model?.odysseyAnimationMap?.get(key);
    if(!clip) continue;
    const playing = takeClip(managers, model, key);

    if(overlay){
      const manager = new OdysseyModelAnimationManager(model);
      const state = { ...(playing ?? manager.createAnimationState()), loop, elapsedCount: 0 };
      manager.setCurrentAnimation(clip, state);
      managers.push(manager);
      continue;
    }

    const base = model.animationManager;
    const flags = loop ? AuroraAnimationFlag.LOOPING : AuroraAnimationFlag.FIRE_FORGET;
    base.playAnimation(clip, queue ? flags | AuroraAnimationFlag.QUEUE : flags, { ...playing, loop, elapsedCount: 0 });
    // Clips already waiting stay behind the one that starts now.
    if(!queue) base.runs = [...base.runs.filter((run) => !isQueuedRun(run)), ...base.runs.filter(isQueuedRun)];
  }
}

/** Advance the overlays, oldest first, and drop the ones that have played out. */
export function updateOverlays(managers: OdysseyModelAnimationManager[], delta: number): void {
  for(let i = 0; i < managers.length; i++){
    const { currentAnimation, currentAnimationState: state } = managers[i];
    managers[i].updateAnimation(currentAnimation, state, delta);
    if(!state.loop && state.elapsedCount){
      managers.splice(i, 1);
      i--;
    }
  }
}

/** Drop every model's overlay of `name`. */
export function removeOverlays<T extends MGOverlayManager>(managers: T[], name: string): void {
  const key = name.toLowerCase().trim();
  for(let i = managers.length - 1; i >= 0; i--){
    if(sameName(managers[i]?.currentAnimation?.name, key)){
      managers.splice(i, 1);
    }
  }
}
