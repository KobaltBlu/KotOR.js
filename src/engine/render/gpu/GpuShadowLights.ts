import { MathUtils, Matrix4, Vector3, WebGPUCoordinateSystem } from "@math";
import type { ShadowMaps } from "@gpu";
import type { PoolLight } from "@engine/render/gpu/GpuLightPool";
import type { IOdysseyLightingDebugValues } from "@engine/render/odysseyLightingDebug";
import { odysseyShadowDistantFactor, odysseySoftShadowLightElevationOk, odysseyStencilShadowDisk } from "@engine/render/odysseyLighting";

/** Objects farther than this from the focus cast no shadow. */
export const SHADOW_CASTER_REACH = 35;
/** The second game looks no farther than this. */
export const SHADOW_CASTER_REACH_TSL = Math.sqrt(1100);
/** How fast a shadow fades in or out, per second. */
export const SHADOW_FADE_RATE = 3;
/** Radius the shadow map covers around the focus: the casters' reach and their own size. */
const MAP_REACH = SHADOW_CASTER_REACH + 3;
/** Widest slope of a map looking straight down. */
const MAX_MAP_SLOPE = 10;

const _eye = new Vector3();
const _target = new Vector3();
const _up = new Vector3();
const _rotation = new Matrix4();
const _view = new Matrix4();
const _projection = new Matrix4();
const _position = new Vector3();
const _matrix = new Matrix4();

/** The one light casting shadows and how far it has faded in (0-1). */
export interface ShadowLightPick {
  light: PoolLight;
  fade: number;
}

/** How far a light throws shadows: its shadow radius when it has one, else its radius. */
export function shadowReach(light: PoolLight): number {
  return light.shadowRadius ? light.shadowRadius : light.radius;
}

/** Where a light's shadows fall from. */
export function shadowLightPosition(light: PoolLight, out: Vector3): Vector3 {
  light.getWorldPosition(out);
  out.z += light.verticalDisplacement ?? 0;
  return out;
}

/**
 * The shadow map's camera, at the light. A far one looks at the focus with a
 * cone just wide enough for every caster; a near one looks straight down, wide
 * enough for the ground it shadows and the foot of the walls around.
 */
export function fitShadowCamera(lightPosition: Vector3, reach: number, focus: Vector3, out: Matrix4): Matrix4 {
  _eye.copy(lightPosition);
  const distance = _eye.distanceTo(focus);
  let near = 0.1, far: number, slope: number;
  if (distance > MAP_REACH * 1.25) {
    _target.copy(focus);
    near = distance - MAP_REACH;
    far = distance + 2 * MAP_REACH;
    slope = Math.tan(Math.asin(MAP_REACH / distance));
  } else {
    _target.copy(_eye);
    _target.z -= 1;
    const drop = Math.max(_eye.z - focus.z, 0.1);
    const aside = Math.hypot(_eye.x - focus.x, _eye.y - focus.y);
    const ground = Math.min(Math.sqrt(Math.max(reach * reach - drop * drop, 1)), aside + MAP_REACH);
    far = drop + MAP_REACH;
    slope = MathUtils.clamp(ground / (drop * 0.45), 1, MAX_MAP_SLOPE);
  }
  const top = near * slope;
  lookFrom(_eye, _target);
  _projection.makePerspective(-top, top, top, -top, near, far, WebGPUCoordinateSystem);
  return out.multiplyMatrices(_projection, _view);
}

function lookFrom(eye: Vector3, target: Vector3): void {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  const vertical = Math.abs(dz) / Math.max(Math.hypot(dx, dy, dz), 1e-6) > 0.99;
  _up.set(0, vertical ? 1 : 0, vertical ? 0 : 1);
  _rotation.lookAt(eye, target, _up);
  _rotation.setPosition(eye);
  _view.copy(_rotation).invert();
}

/** What a view tunes its shadows from each frame: the lighting knobs and the graphics options. */
export interface ShadowTuning {
  knobs: Readonly<IOdysseyLightingDebugValues>;
  /** The Soft Shadows graphics option. */
  soft: boolean;
}

/** Apply the tuning to the shadow maps and selector. */
export function applyShadowTuning(maps: ShadowMaps, selector: GpuShadowSelector, tuning: ShadowTuning): void {
  const { knobs, soft } = tuning;
  selector.fadeRate = knobs.shadowFadeRate;
  maps.soft = soft;
  maps.bias = knobs.shadowBias;
  maps.tapSpacing = knobs.softTapSpread / 512;
}

/**
 * Holds the one light that casts shadows: the first of the scene's
 * prioritized lights that is marked for it. A new pick waits until the light
 * before it has faded out.
 */
export class GpuShadowSelector {
  fadeRate = SHADOW_FADE_RATE;
  private light: PoolLight | null = null;
  private fade = 0;

  /** Advance the fade; `ranked` is every light around the focus, best first. */
  update(ranked: readonly PoolLight[], dt: number): ShadowLightPick | null {
    const wanted = ranked.find((light) => light.castsShadow) ?? null;
    const step = dt * this.fadeRate;
    if (this.light && this.light !== wanted) {
      this.fade -= step;
      if (this.fade <= 0) { this.fade = 0; this.light = null; }
    } else if (wanted) {
      this.light = wanted;
      this.fade = Math.min(1, this.fade + step);
    }
    return this.light && this.fade > 0 ? { light: this.light, fade: this.fade } : null;
  }

  /** Forget the light (area change). */
  clear(): void {
    this.light = null;
    this.fade = 0;
  }
}

/** Fill the renderer's shadow map for this frame. A light too low over the focus casts nothing. */
export function stageShadows(maps: ShadowMaps, pick: ShadowLightPick | null, focus: Vector3, strengthScale = 1): void {
  maps.begin();
  if (!pick || pick.fade <= 0) return;
  const { light, fade } = pick;
  shadowLightPosition(light, _position);
  if (!odysseySoftShadowLightElevationOk(_position.z, focus.z)) return;
  const disc = odysseyStencilShadowDisk(_position.x, _position.y, _position.z, light.radius, light.shadowRadius ?? 0, focus.x, focus.y, focus.z);
  if (disc.radius <= 0) return;
  maps.add({
    viewProjection: fitShadowCamera(_position, shadowReach(light), focus, _matrix),
    position: _position,
    influence: light.radius,
    strength: fade * strengthScale,
    distant: odysseyShadowDistantFactor(light.radius),
    disc,
  });
}

/** Whether an object standing at `position` is near enough to the focus and to the light to cast a shadow. */
export function castsShadowAt(position: Vector3, focus: Vector3, light: PoolLight, reach = SHADOW_CASTER_REACH): boolean {
  if (position.distanceToSquared(focus) > reach * reach) return false;
  return light.getWorldPosition(_position).distanceTo(position) < shadowReach(light);
}
