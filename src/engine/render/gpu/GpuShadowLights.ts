import { MathUtils, Matrix4, Vector3, WebGPUCoordinateSystem } from "@math";
import { MAX_SHADOW_MAPS, type ShadowMaps } from "@gpu";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import type { IOdysseyLightingDebugValues } from "@engine/render/odysseyLightingDebug";

/** Lights at or past this radius are distant (sun-like): orthographic maps, sharp sampling. */
export const DISTANT_SHADOW_RADIUS = 100;
/** A shadow light must sit this far above the focus. */
const OVERHEAD_MIN_DZ = 1.75;

const _eye = new Vector3();
const _up = new Vector3();
const _rotation = new Matrix4();
const _view = new Matrix4();
const _projection = new Matrix4();
const _position = new Vector3();

export interface FittedShadowCamera {
  viewProjection: Matrix4;
  distant: boolean;
}

/**
 * The shadow camera for a light around a focus point (the player). Local
 * lights get a perspective map aimed at the focus whose cone covers the
 * light's reach (clamped to 5–40 m); distant lights an orthographic box of
 * ±16 m placed along the light's direction.
 */
export function fitShadowCamera(lightPosition: Vector3, radius: number, focus: Vector3, out: Matrix4): FittedShadowCamera {
  const influence = Math.max(radius, 0);
  const distant = influence >= DISTANT_SHADOW_RADIUS;
  if (distant) {
    const half = Math.min(Math.max(influence, 5), 16);
    const offset = Math.max(2 * half, 10);
    const near = Math.max(0.1, offset - half);
    const far = Math.max(offset + half, near + 1);
    _eye.subVectors(lightPosition, focus);
    if (_eye.lengthSq() < 1e-8) _eye.set(0, 0, 1);
    _eye.normalize().multiplyScalar(offset).add(focus);
    lookFrom(_eye, focus);
    _projection.makeOrthographic(-half, half, half, -half, near, far, WebGPUCoordinateSystem);
  } else {
    _eye.copy(lightPosition);
    if (Math.abs(_eye.z - focus.z) <= 0.25) _eye.z = focus.z + Math.max(influence, 5);
    const coverage = Math.min(Math.max(influence, 5), 40);
    const dist = Math.max(_eye.distanceTo(focus), 0.1);
    const near = Math.max(0.1, dist - 0.7 * coverage);
    const far = Math.max(dist + coverage, near + 1);
    const fov = MathUtils.clamp(2 * Math.atan(coverage / dist), MathUtils.degToRad(30), MathUtils.degToRad(120));
    const top = near * Math.tan(fov / 2);
    lookFrom(_eye, focus);
    _projection.makePerspective(-top, top, top, -top, near, far, WebGPUCoordinateSystem);
  }
  out.multiplyMatrices(_projection, _view);
  return { viewProjection: out, distant };
}

function lookFrom(eye: Vector3, target: Vector3): void {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  const vertical = Math.abs(dz) / Math.max(Math.hypot(dx, dy, dz), 1e-6) > 0.99;
  _up.set(0, vertical ? 1 : 0, vertical ? 0 : 1);
  _rotation.lookAt(eye, target, _up);
  _rotation.setPosition(eye);
  _view.copy(_rotation).invert();
}

/**
 * Shadow strength from the area's shadow opacity, the light's fade and how
 * distant it is, scaled between the local and distant strength multipliers.
 */
export function shadowStrength(shadowAlpha: number, fade: number, radius: number, localScale = 0.5, distantScale = 1.35): number {
  const distant = MathUtils.smoothstep(radius, 20, DISTANT_SHADOW_RADIUS);
  const base = MathUtils.clamp(shadowAlpha * 0.5, 0, 1);
  return MathUtils.clamp(base * fade * MathUtils.lerp(localScale, distantScale, distant), 0, 1);
}

/** What a view tunes its shadows from each frame: the lighting knobs and the graphics options. */
export interface ShadowTuning {
  knobs: Readonly<IOdysseyLightingDebugValues>;
  /** The Soft Shadows graphics option. */
  soft: boolean;
  /** NumShadowCastingLights from the video quality row. */
  maxShadowLights: number;
}

/**
 * Apply the tuning to the shadow maps and selector: Soft Shadows keeps one
 * steady shadow light with soft PCF, otherwise NumShadowCastingLights hard
 * ones, a map left free for a caster fading out. Returns the strength scales
 * for stageShadows.
 */
export function applyShadowTuning(maps: ShadowMaps, selector: GpuShadowSelector, tuning: ShadowTuning): { local: number; distant: number } {
  const { knobs, soft } = tuning;
  selector.maxLights = soft ? 1 : MathUtils.clamp(Math.floor(tuning.maxShadowLights), 1, MAX_SHADOW_MAPS - 1);
  selector.fadeSeconds = knobs.shadowFadeSec;
  selector.stickiness = knobs.softStickyScoreMargin;
  maps.soft = soft;
  maps.radialFadeStart = soft ? knobs.influenceFadeStartSoft : knobs.influenceFadeStart;
  maps.edgeFade = soft ? knobs.mapEdgeFadeSoft : knobs.mapEdgeFade;
  maps.depthWidthLocal = knobs.softDepthWidthLocal;
  maps.depthWidthDistant = knobs.softDepthWidthDistant;
  maps.constantBias = knobs.constantBias;
  maps.slopeBias = knobs.slopeBias;
  maps.floorBiasScale = knobs.floorBiasScale;
  maps.contactNormalZ = knobs.contactNormalZ;
  maps.texelSpreadLocal = knobs.softTexelSpreadLocal;
  maps.texelSpreadDistant = knobs.softTexelSpreadDistant;
  maps.minDarkness = knobs.minVertexColor;
  return { local: knobs.strengthScaleLocal, distant: knobs.strengthScaleDistant };
}

/**
 * Picks the lights that cast shadows around a focus point and fades them in
 * and out: visible, non-ambient lights above the focus whose reach covers
 * it, the most overhead first. A light keeps its shadow until another ranks
 * clearly better.
 */
export class GpuShadowSelector {
  /** Steady number of shadow lights (up to MAX_SHADOW_MAPS, including ones fading out). */
  maxLights = 2;
  /** How long a shadow takes to fade in; fading out is twice as fast. */
  fadeSeconds = 0.3;
  /** A light keeps its shadow until a challenger ranks better by this much. */
  stickiness = 0.08;
  private readonly fades = new Map<GpuOdysseyLight, number>();
  private readonly ranked: { light: GpuOdysseyLight; score: number }[] = [];

  /** Advance fades and return the lights to draw shadows for, strongest first. */
  update(lights: Iterable<GpuOdysseyLight>, focus: Vector3, dt: number): { light: GpuOdysseyLight; fade: number }[] {
    const ranked = this.ranked;
    ranked.length = 0;
    for (const light of lights) {
      const score = this.score(light, focus);
      if (score === null) continue;
      ranked.push({ light, score: (this.fades.get(light) ?? 0) > 0 ? score - this.stickiness : score });
    }
    ranked.sort((a, b) => a.score - b.score);
    const chosen = new Set<GpuOdysseyLight>();
    for (let i = 0; i < Math.min(this.maxLights, ranked.length); i++) chosen.add(ranked[i].light);

    const fadeIn = dt / Math.max(this.fadeSeconds, 1e-3);
    for (const light of chosen) if (!this.fades.has(light)) this.fades.set(light, 0);
    const out: { light: GpuOdysseyLight; fade: number }[] = [];
    for (const [light, fade] of this.fades) {
      const next = chosen.has(light) ? Math.min(1, fade + fadeIn) : fade - 2 * fadeIn;
      if (next <= 0) { this.fades.delete(light); continue; }
      this.fades.set(light, next);
      out.push({ light, fade: next });
    }
    out.sort((a, b) => b.fade - a.fade);
    if (out.length > MAX_SHADOW_MAPS) out.length = MAX_SHADOW_MAPS;
    return out;
  }

  /** Forget every light (area change). */
  clear(): void {
    this.fades.clear();
  }

  /** Lower is better; null when the light cannot cast here. */
  private score(light: GpuOdysseyLight, focus: Vector3): number | null {
    if (light.isAmbient || light.radius <= 0) return null;
    const c = light.color;
    if (Math.max(c.r, c.g, c.b) <= 0.1) return null;
    light.getWorldPosition(_position);
    _position.z += light.verticalDisplacement;
    const dz = _position.z - focus.z;
    if (dz <= OVERHEAD_MIN_DZ) return null;
    const d2 = _position.distanceToSquared(focus);
    if (light.radius < DISTANT_SHADOW_RADIUS && d2 > light.radius * light.radius) return null;
    return 1 - (dz * dz) / Math.max(d2, 1e-6);
  }
}

const _matrix = new Matrix4();

/**
 * Fill the renderer's shadow maps for this frame. `shadowAlpha` is the
 * area's shadow opacity (0 disables shadows).
 */
export function stageShadows(
  maps: ShadowMaps,
  selected: readonly { light: GpuOdysseyLight; fade: number }[],
  focus: Vector3,
  shadowAlpha: number,
  strengthScale: { local: number; distant: number } = { local: 0.5, distant: 1.35 },
): void {
  maps.begin();
  if (shadowAlpha <= 0) return;
  for (const { light, fade } of selected) {
    const strength = shadowStrength(shadowAlpha, fade, light.radius, strengthScale.local, strengthScale.distant);
    if (strength <= 0) continue;
    light.getWorldPosition(_position);
    _position.z += light.verticalDisplacement;
    const fitted = fitShadowCamera(_position, light.radius, focus, _matrix);
    maps.add({
      viewProjection: fitted.viewProjection,
      position: _position,
      influence: light.radius,
      strength,
      distant: MathUtils.smoothstep(light.radius, 20, DISTANT_SHADOW_RADIUS),
    });
  }
}
