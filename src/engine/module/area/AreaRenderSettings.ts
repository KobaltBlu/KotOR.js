import { Color, Vector3 } from "@math";

/** Distance fog, as the area's ARE / day-night state describes it. */
export class AreaFogSettings {
  enabled = false;
  /** 0xBBGGRR-free RGB; set with `color.setHex(rgb)` from ARE values. */
  readonly color = new Color(0, 0, 0);
  near = 0;
  far = 0;

  set(enabled: boolean, colorHex: number, near: number, far: number): void {
    this.enabled = enabled;
    this.color.setHex(colorHex);
    this.near = near;
    this.far = far;
  }

  /** True when fog is on and `distance` is at or past its far plane. */
  isBeyondFar(distance: number): boolean {
    return this.enabled && this.far > 0 && distance >= this.far;
  }
}

/** Scene lighting for dynamic (non-lightmapped) geometry. */
export class AreaLightingSettings {
  /** Light-model ambient (DynAmbientColor). */
  readonly ambient = new Color(0, 0, 0);
  /** Sun / moon ambient channel (no N·L). */
  readonly sunAmbient = new Color(0, 0, 0);
  /** Sun / moon diffuse colour. */
  readonly sunColor = new Color(0, 0, 0);
  /** World-space direction towards the sun / moon. */
  readonly sunDirection = new Vector3(0, 0, 1);
}

/**
 * What an area asks the renderer to draw with: fog, clear color, scene
 * lighting and the beaming projection alpha. Game logic fills it in (ARE load, day/night,
 * scripts); the presentation layer applies it to the active backend.
 *
 * Bump `revision` after changing fields so the presentation reapplies.
 */
export class AreaRenderSettings {
  readonly fog = new AreaFogSettings();
  readonly clearColor = new Color(0, 0, 0);
  readonly lighting = new AreaLightingSettings();
  beamingAlpha = 1;
  revision = 0;

  markChanged(): void {
    this.revision++;
  }
}
