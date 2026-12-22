import type { Area } from "@engine/module/area/Area";

/**
 * Render-side work an {@link Area} needs each frame, supplied by the active
 * render backend (installed by GameRuntimeBootstrap). Without one (headless
 * tools, tests) areas simulate without presenting.
 */
export interface IAreaPresentation {
  /**
   * Start of an area frame, before room VIS and object culling: move the
   * chase camera, rebuild the view frustum and flush dirty world matrices.
   */
  beginFrame(area: Area, delta: number): void;

  /** Push `area.renderSettings` (fog, clear color, beaming alpha) to the renderer. */
  applyRenderSettings(area: Area): void;
}
