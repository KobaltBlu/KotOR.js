import { Color, Vector3 } from "@math";

/**
 * Set a colour from an ARE colour word. ARE colours (ambient, diffuse and
 * fog alike) are 0x00BBGGRR: red is the low byte.
 */
export function setColorFromAreWord(color: Color, word: number): Color {
  const c = (Number(word) || 0) >>> 0;
  return color.setRGB((c & 0xff) / 255, ((c >> 8) & 0xff) / 255, ((c >> 16) & 0xff) / 255);
}

/** An RGB colour (0–1 channels) packed into an ARE colour word, red in the low byte. */
export function areWordFromRgb(r: number, g: number, b: number, round: boolean): number {
  const byte = (v: number) => (round ? Math.round(v * 255) : Math.trunc(v * 255)) & 0xff;
  return ((byte(b) << 16) | (byte(g) << 8) | byte(r)) >>> 0;
}

/** Distance fog, as the area's ARE / day-night state describes it. */
export class AreaFogSettings {
  enabled = false;
  readonly color = new Color(0, 0, 0);
  near = 0;
  far = 0;

  /** `colorWord` is the ARE's 0x00BBGGRR fog colour. */
  set(enabled: boolean, colorWord: number, near: number, far: number): void {
    this.enabled = enabled;
    setColorFromAreWord(this.color, colorWord);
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
