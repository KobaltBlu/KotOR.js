import { Vector3 } from "@math";
import {
  compareOdysseyLights,
  ODYSSEY_LIGHT_FADE_RATE,
  ODYSSEY_ROOM_LIGHT_FADE_RATE,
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
  /** Brightness factor; the first game applies it on room surfaces. */
  readonly multiplier?: number;
  /** Marked to cast shadows. */
  readonly castsShadow?: boolean;
  /** False for lights that only shade rooms. */
  readonly affectsDynamicObjects?: boolean;
  /** How far its shadows reach (0: its radius). */
  readonly shadowRadius?: number;
  /** Metres above its node that its shadows fall from. */
  readonly verticalDisplacement?: number;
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
  /** Horizontal distance to the focus over the radius: the nearer, the better. */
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
 * - every light near enough to be seen (not black) is sorted by priority,
 *   dynamic type, score (horizontal distance over radius) and age; the focus
 *   need not stand inside a light's radius;
 * - the first `maxDynamicLights` fade in and the rest fade out; a fading
 *   light starts from 0, others at full;
 * - the dynamic-only lights (dynamic type 1) fade over a second in their own
 *   pool, for room surfaces. The first game blends them there, times their
 *   multiplier; the second shows them at full until they leave the pool;
 * - the first non-ambient dynamic light among the top three is the bump light.
 *
 * Each frame it yields three sets: `room` (lit room surfaces), `lightmap`
 * (room surfaces, over the bake) and `bump` (bumped surfaces).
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
  /** Room surfaces show the pool's lights at full strength, three at most (the second game). */
  switchesRoomLights = false;
  /** Lights whose radius ends farther than this from the focus are out of view. */
  reach = Number.POSITIVE_INFINITY;
  private readonly states = new WeakMap<PoolLight, LightState>();
  private nextOrder = 0;
  private readonly registered = new Set<PoolLight>();
  private readonly candidates: PoolLight[] = [];
  private readonly dynamicOnly: PoolLight[] = [];
  private readonly sortLights = (a: PoolLight, b: PoolLight): number => compareOdysseyLights(this.state(a).key, this.state(b).key);

  /**
   * The light whose shadows the scene draws, as of the last update: the best
   * one marked for it among those an object at the focus is lit by (their
   * radius covers it, measured flat).
   */
  get shadowLight(): PoolLight | null {
    return this.candidates.find((light) => light.castsShadow && light.affectsDynamicObjects !== false && this.state(light).score <= 1) ?? null;
  }

  /** Forget every light (area change). */
  clear(): void {
    this.candidates.length = 0;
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
      const seen = this.reach === Number.POSITIVE_INFINITY || state.position.distanceTo(this.focus) - light.radius <= this.reach;
      if (light.radius > 0 && !key.colorIsBlack && seen) candidates.push(light);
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
    const rate = channel === FadeChannel.Secondary ? ODYSSEY_ROOM_LIGHT_FADE_RATE : ODYSSEY_LIGHT_FADE_RATE;
    for (const light of bound) {
      const index = wanted.get(light);
      if (index === undefined && !this.registered.has(light)) continue;
      const target = index !== undefined && index < max ? 1 : 0;
      this.write(light, channel, odysseyFadeStep(this.read(light, channel), target, delta, rate));
      if (target === 1 || this.read(light, channel) > 0) next.push(light);
    }
    const shown = new Set(next);
    // A steady light doesn't wait for one that is fading out: that one makes room.
    let steady = 0;
    for (let i = 0; i < desired.length && i < max; i++) if (!desired[i].isFading && !shown.has(desired[i])) steady++;
    for (let i = next.length - 1; i >= 0 && next.length + steady > max; i--) {
      if (wanted.has(next[i]) && wanted.get(next[i])! < max) continue;
      shown.delete(next[i]);
      next.splice(i, 1);
    }
    for (let i = 0; i < desired.length && i < max; i++) {
      if (next.length >= max) break;
      const light = desired[i];
      if (shown.has(light)) continue;
      this.write(light, channel, odysseyFadeInit(!!light.isFading));
      this.write(light, channel, odysseyFadeStep(this.read(light, channel), 1, delta, rate));
      next.push(light);
      shown.add(light);
    }
    next.sort(this.sortLights);
    return next;
  }

  /**
   * The top lights a surface shades with (three, or the Light Count option's
   * limit; the first game's room surfaces take the whole pool), in the colour they shade with.
   */
  private fill(out: PooledLight[], lights: readonly PoolLight[], channel: FadeChannel): void {
    out.length = 0;
    const perObject = OdysseyLightSettings.maxLightsPerObject;
    const slots = Number.isFinite(perObject) ? odysseyModelLightSlots(perObject, false) : lights.length;
    const room = channel === FadeChannel.Secondary;
    const count = room && !this.switchesRoomLights ? lights.length : Math.min(lights.length, slots);
    for (let i = 0; i < count; i++) {
      const light = lights[i];
      const state = this.state(light);
      const fade = !room ? state.fade : this.switchesRoomLights ? 1 : state.dynamicFade * (light.multiplier ?? 1);
      out.push({ light, position: state.position, r: light.color.r * fade, g: light.color.g * fade, b: light.color.b * fade, ambient: light.isAmbient });
    }
  }
}
