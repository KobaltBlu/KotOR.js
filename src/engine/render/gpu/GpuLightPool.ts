import { Vector3 } from "@math";
import {
  compareOdysseyLights,
  odysseyDynamicRank,
  odysseyEffectivePriority,
  odysseyFadeInit,
  odysseyFadeStep,
  odysseyIlluminationScore,
  odysseyModelLightSlots,
  odysseySelectDynamicOnlyLights,
  odysseySelectIlluminationBump,
  type IOdysseyLightSortKey,
} from "@engine/render/odysseyLighting";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";

/** What the pool reads from a scene light (GpuOdysseyLight). */
export interface PoolLight {
  readonly color: { r: number; g: number; b: number };
  readonly radius: number;
  readonly priority: number;
  readonly isAmbient: boolean;
  readonly dynamicType: number;
  readonly isFading: boolean;
  getWorldPosition(out: Vector3): Vector3;
}

/** A light in one of the scene-wide sets, with the colour it shades with (authored colour times its fade). */
export interface PooledLight {
  light: PoolLight;
  position: Vector3;
  r: number;
  g: number;
  b: number;
  ambient: boolean;
}

/** Per-light pool state, kept across frames. */
interface LightState {
  /** First-seen ordinal: the sort's last tie-break. */
  order: number;
  position: Vector3;
  /** Horizontal distance to the focus over the radius (<= 1 is in reach). */
  score: number;
  /** Fade in the room pool (0–1). */
  fade: number;
  /** Fade in the static-geometry pool of dynamic-only lights (0–1). */
  dynamicFade: number;
  key: IOdysseyLightSortKey;
}

const enum FadeChannel { Primary, Secondary }

function isBlack(light: PoolLight): boolean {
  return light.color.r === 0 && light.color.g === 0 && light.color.b === 0;
}

/**
 * The scene's prioritized lights around a focus (the player, or the camera
 * in dialog), as the game picks them for surfaces that don't take an
 * object's nearest lights:
 *
 * - every light within reach of the focus (horizontal distance over radius
 *   <= 1, not black) is sorted by priority, dynamic type, score and age;
 * - the first `maxDynamicLights` fade in (and the rest fade out) at one unit
 *   per second; a fading light starts from 0, others at full;
 * - the dynamic-only lights (dynamic type 1) fade the same way in their own
 *   pool, for lightmapped surfaces;
 * - the first non-ambient dynamic light among the top three is the bump light.
 *
 * Each frame it yields three sets of at most three lights: `room` (lit room
 * surfaces), `lightmap` (lightmapped surfaces, over the bake) and `bump`
 * (height-bumped surfaces).
 */
export class GpuLightPool {
  /** Room/global pool: the faded top lights, sorted. */
  bound: PoolLight[] = [];
  /** Static-geometry pool: the faded dynamic-only lights, sorted. */
  exclusive: PoolLight[] = [];
  /** The bump light pick (zero or one light). */
  bumpPick: PoolLight[] = [];

  readonly room: PooledLight[] = [];
  readonly lightmap: PooledLight[] = [];
  readonly bump: PooledLight[] = [];

  readonly focus = new Vector3();
  private readonly states = new WeakMap<PoolLight, LightState>();
  private nextOrder = 0;
  private readonly registered = new Set<PoolLight>();
  private readonly candidates: PoolLight[] = [];
  private readonly dynamicOnly: PoolLight[] = [];
  private readonly sortLights = (a: PoolLight, b: PoolLight): number => compareOdysseyLights(this.state(a).key, this.state(b).key);

  /** Forget every light (area change). */
  clear(): void {
    this.bound = [];
    this.exclusive = [];
    this.bumpPick = [];
    this.room.length = 0;
    this.lightmap.length = 0;
    this.bump.length = 0;
    this.registered.clear();
    this.nextOrder = 0;
  }

  /** The pool's fade (room pool) of a light; 0 when it isn't bound. */
  fadeOf(light: PoolLight): number {
    return this.states.get(light)?.fade ?? 0;
  }

  /** Whether a light is in the room pool this frame. */
  isBound(light: PoolLight): boolean {
    return this.bound.includes(light);
  }

  /** Re-score, re-pick and fade the lights around `focus` over `delta` seconds. */
  update(lights: Iterable<PoolLight>, focus: { x: number; y: number; z: number }, delta: number): void {
    this.focus.set(focus.x, focus.y, focus.z);
    const registered = this.registered;
    registered.clear();
    const candidates = this.candidates;
    candidates.length = 0;
    for (const light of lights) {
      if (registered.has(light)) continue;
      registered.add(light);
      const state = this.state(light);
      light.getWorldPosition(state.position);
      state.score = odysseyIlluminationScore(state.position.x, state.position.y, this.focus.x, this.focus.y, light.radius);
      const key = state.key;
      key.priority = odysseyEffectivePriority(light.priority, light.priority);
      key.dynamicRank = odysseyDynamicRank(light.dynamicType);
      key.illuminationScore = state.score;
      key.colorIsBlack = isBlack(light);
      key.registrationOrder = state.order;
      if (light.radius > 0 && !key.colorIsBlack && state.score <= 1) candidates.push(light);
    }
    candidates.sort(this.sortLights);
    const max = OdysseyLightSettings.poolLimit(candidates.length);
    this.bumpPick = odysseySelectIlluminationBump(candidates);
    this.bound = this.fade(this.bound, candidates.slice(0, max), delta, FadeChannel.Primary, max);
    this.exclusive = this.fade(this.exclusive, odysseySelectDynamicOnlyLights(candidates, this.dynamicOnly), delta, FadeChannel.Secondary, max);
    this.fill(this.room, this.bound, FadeChannel.Primary);
    this.fill(this.lightmap, this.exclusive, FadeChannel.Secondary);
    this.fill(this.bump, this.bumpPick.filter((light) => this.bound.includes(light)), FadeChannel.Primary);
  }

  private state(light: PoolLight): LightState {
    let state = this.states.get(light);
    if (!state) {
      state = {
        order: this.nextOrder++, position: new Vector3(), score: Number.POSITIVE_INFINITY, fade: 1, dynamicFade: 0,
        key: { priority: 0, dynamicRank: 0, illuminationScore: Number.POSITIVE_INFINITY, colorIsBlack: false, registrationOrder: 0 },
      };
      this.states.set(light, state);
    }
    return state;
  }

  private read(light: PoolLight, channel: FadeChannel): number {
    const state = this.state(light);
    return channel === FadeChannel.Secondary ? state.dynamicFade : state.fade;
  }

  private write(light: PoolLight, channel: FadeChannel, value: number): void {
    const state = this.state(light);
    if (channel === FadeChannel.Secondary) state.dynamicFade = value;
    else state.fade = value;
  }

  /**
   * The fade pass over one pool: bound lights still wanted (within the
   * cap) fade in, the rest fade out and leave at 0, lights gone from the
   * scene leave at once; then wanted lights not yet bound join (from 0 when
   * they're fading lights) until the pool is full. Sorted on return.
   */
  private fade(bound: PoolLight[], desired: readonly PoolLight[], delta: number, channel: FadeChannel, max: number): PoolLight[] {
    const wanted = new Map<PoolLight, number>();
    desired.forEach((light, index) => wanted.set(light, index));
    const next: PoolLight[] = [];
    for (const light of bound) {
      const index = wanted.get(light);
      if (index === undefined && !this.registered.has(light)) continue;
      const target = index !== undefined && index < max ? 1 : 0;
      this.write(light, channel, odysseyFadeStep(this.read(light, channel), target, delta));
      if (target === 1 || this.read(light, channel) > 0) next.push(light);
    }
    const shown = new Set(next);
    for (let i = 0; i < desired.length && i < max; i++) {
      if (next.length >= max) break;
      const light = desired[i];
      if (shown.has(light)) continue;
      this.write(light, channel, odysseyFadeInit(!!light.isFading));
      this.write(light, channel, odysseyFadeStep(this.read(light, channel), 1, delta));
      next.push(light);
      shown.add(light);
    }
    next.sort(this.sortLights);
    return next;
  }

  /** The top lights a surface shades with (three per model, or the Light Count option's limit), colour times the pool's fade. */
  private fill(out: PooledLight[], lights: readonly PoolLight[], channel: FadeChannel): void {
    out.length = 0;
    const perObject = OdysseyLightSettings.maxLightsPerObject;
    const slots = Number.isFinite(perObject) ? odysseyModelLightSlots(perObject, false) : lights.length;
    const count = Math.min(lights.length, slots);
    for (let i = 0; i < count; i++) {
      const light = lights[i];
      const state = this.state(light);
      const fade = channel === FadeChannel.Secondary ? state.dynamicFade : state.fade;
      out.push({ light, position: state.position, r: light.color.r * fade, g: light.color.g * fade, b: light.color.b * fade, ambient: light.isAmbient });
    }
  }
}
