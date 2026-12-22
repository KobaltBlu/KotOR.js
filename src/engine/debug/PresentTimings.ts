import type { RenderCpuTimes } from "@gpu";
import type { AreaViewCpuTimes } from "@engine/render/gpu/GpuAreaView";

/**
 * The stages of drawing a frame (GameLoop.present), in the order they run.
 *  - poses: animated models pose for the frame (deferred from the ticks)
 *  - matrices: the game's dirty scene roots and GUI settle their matrices
 *  - sync, objects, animators, lights, grass, textures, gui, ripples,
 *    planar, probes: the area view's stages
 *  - walk, prepare, upload, encode, submit: the renderer's stages
 *  - other: whatever the stages above leave out
 */
export const PRESENT_STAGES = [
  'poses', 'matrices', 'sync', 'objects', 'animators', 'lights', 'grass', 'textures', 'gui', 'ripples', 'planar',
  'walk', 'prepare', 'upload', 'encode', 'submit', 'probes', 'other',
] as const;
export type PresentStage = typeof PRESENT_STAGES[number];

/** Averages over the frames since the last {@link PresentTimings.take}, in ms. */
export interface PresentTimingSummary {
  frames: number;
  /** Average whole present(). */
  avg: number;
  /** Slowest present(). */
  max: number;
  stages: Record<PresentStage, number>;
}

const STAGE_INDEX = Object.fromEntries(PRESENT_STAGES.map((stage, i) => [stage, i])) as Record<PresentStage, number>;

/** CPU time of each drawn frame by stage, summed until read. */
export class PresentTimings {
  private static frames = 0;
  private static total = 0;
  private static max = 0;
  private static readonly sums = new Float64Array(PRESENT_STAGES.length);

  /**
   * Add one frame. `view` and `render` are the area view's and renderer's
   * stage times for this frame, or null when the frame drew without them
   * (a movie, a menu with no area).
   */
  static record(total: number, poses: number, matrices: number, view: AreaViewCpuTimes | null, render: RenderCpuTimes | null): void {
    const sums = PresentTimings.sums;
    let known = poses + matrices;
    sums[STAGE_INDEX.poses] += poses;
    sums[STAGE_INDEX.matrices] += matrices;
    if (view && view.render > 0) {
      sums[STAGE_INDEX.sync] += view.sync;
      sums[STAGE_INDEX.objects] += view.objects;
      sums[STAGE_INDEX.animators] += view.animators;
      sums[STAGE_INDEX.lights] += view.lights;
      sums[STAGE_INDEX.grass] += view.grass;
      sums[STAGE_INDEX.textures] += view.textures;
      sums[STAGE_INDEX.gui] += view.gui;
      sums[STAGE_INDEX.ripples] += view.ripples;
      sums[STAGE_INDEX.planar] += view.planar;
      sums[STAGE_INDEX.probes] += view.probes;
      known += view.sync + view.objects + view.animators + view.lights + view.grass + view.textures
        + view.gui + view.ripples + view.planar + view.probes;
      if (render) {
        sums[STAGE_INDEX.walk] += render.walk;
        sums[STAGE_INDEX.prepare] += render.prepare;
        sums[STAGE_INDEX.upload] += render.upload;
        sums[STAGE_INDEX.encode] += render.encode;
        sums[STAGE_INDEX.submit] += render.submit;
        known += render.walk + render.prepare + render.upload + render.encode + render.submit;
      }
    }
    sums[STAGE_INDEX.other] += Math.max(0, total - known);
    PresentTimings.frames++;
    PresentTimings.total += total;
    if (total > PresentTimings.max) PresentTimings.max = total;
  }

  /** The averages since the last call, then start again. */
  static take(): PresentTimingSummary {
    const frames = PresentTimings.frames;
    const stages = {} as Record<PresentStage, number>;
    for (const stage of PRESENT_STAGES) stages[stage] = frames ? PresentTimings.sums[STAGE_INDEX[stage]] / frames : 0;
    const summary = { frames, avg: frames ? PresentTimings.total / frames : 0, max: PresentTimings.max, stages };
    PresentTimings.reset();
    return summary;
  }

  static reset(): void {
    PresentTimings.frames = 0;
    PresentTimings.total = 0;
    PresentTimings.max = 0;
    PresentTimings.sums.fill(0);
  }
}
