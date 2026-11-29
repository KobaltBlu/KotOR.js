import { Vector3 } from "@math";
import { GizmoLines, ShadowGizmoRole, addLightGizmo, addShadowLightGizmo, type GizmoLight } from "@engine/debug/LightGizmos";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuLightPool } from "@engine/render/gpu/GpuLightPool";

/** Which light gizmos to draw (the LIGHT_HELPERS / LIGHT_HELPERS_BOUND_ONLY / SHADOW_LIGHTS debug toggles). */
export interface LightGizmoOptions {
  lights: boolean;
  boundOnly: boolean;
  shadows: boolean;
}

/** A scene light seen through the gizmo interface, with the pool's and shadow pass's fades. */
class GizmoView implements GizmoLight {
  readonly worldPosition = new Vector3();
  light!: GpuOdysseyLight;
  fadeFactor = 0;
  shadowFadeFactor = 0;
  castShadow = false;

  get color() { return this.light.color; }
  get isAmbient() { return this.light.isAmbient; }
  getRadius(): number { return this.light.radius; }
  getShadowRadius(): number { return this.light.shadowRadius > 0 ? this.light.shadowRadius : this.light.radius; }

  set(light: GpuOdysseyLight, fade: number, shadowFade: number): this {
    this.light = light;
    light.getWorldPosition(this.worldPosition);
    this.worldPosition.z += light.verticalDisplacement ?? 0;
    this.fadeFactor = fade;
    this.shadowFadeFactor = shadowFade;
    this.castShadow = shadowFade > 0;
    return this;
  }
}

/**
 * Light and shadow-light gizmos for a scene's lights: every light (or only
 * those in the pool's bound set) as its reach rings, bright when bound; the
 * shadow-casting lights as their shadow reach with a line to the focus.
 */
export class GpuLightGizmos {
  readonly lights = new GizmoLines();
  readonly shadows = new GizmoLines();
  private readonly view = new GizmoView();

  update(
    all: Iterable<GpuOdysseyLight>,
    pool: GpuLightPool,
    shadowLights: readonly { light: GpuOdysseyLight; fade: number }[],
    focus: Vector3,
    options: LightGizmoOptions,
  ): void {
    this.lights.reset();
    this.shadows.reset();
    if (options.lights) {
      for (const light of all) {
        const bound = pool.isBound(light);
        if (options.boundOnly && !bound) continue;
        addLightGizmo(this.lights, this.view.set(light, bound ? pool.fadeOf(light) : 0, 0), bound);
      }
    }
    if (options.shadows) {
      for (const { light, fade } of shadowLights) {
        addShadowLightGizmo(this.shadows, this.view.set(light, pool.fadeOf(light), fade), ShadowGizmoRole.Multi, focus);
      }
    }
  }

  /** The line sets to draw (white base colour, per-vertex tint). */
  lineSets(): { positions: Float32Array; colors: Float32Array; color: number }[] {
    const out: { positions: Float32Array; colors: Float32Array; color: number }[] = [];
    for (const lines of [this.lights, this.shadows]) if (lines.count) out.push({ ...lines.view(), color: 0xffffff });
    return out;
  }

  clear(): void {
    this.lights.reset();
    this.shadows.reset();
  }
}
