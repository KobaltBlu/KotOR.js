import { Color, Matrix4, Quaternion, Vector3 } from "@math";
import type { LightBuffer } from "@gpu";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import type { PoolLight } from "@engine/render/gpu/GpuLightPool";
import { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import {
  compareOdysseyLights, isOdysseyLightColorBlack, odysseyDynamicRank, odysseyFadeInit, odysseyFadeStep, odysseyIlluminationScore, odysseyQuadraticAttenuation,
  type IOdysseyLightSortKey,
} from "@engine/render/odysseyLighting";

const _local = new Matrix4();
const _quaternion = new Quaternion();
const _one = new Vector3(1, 1, 1);
const _position = new Vector3();

/** A fixed world point, for lights on static geometry (area rooms). */
class FixedAnchor {
  readonly position = new Vector3();
  getWorldPosition(out: Vector3): Vector3 {
    return out.copy(this.position);
  }
}

/**
 * The lights on an MDL's nodes at their rest pose, placed under `origin`
 * (a room's position). `live` gives the running copy of a node the room
 * animates: that light keeps its current colour, radius and place.
 */
export function collectStaticModelLights(model: OdysseyModel, origin: Vector3, live?: (name: string) => GpuOdysseyLight | undefined): GpuOdysseyLight[] {
  const out: GpuOdysseyLight[] = [];
  const visit = (node: OdysseyModelNode, parent: Matrix4) => {
    _quaternion.set(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w);
    _position.set(node.position.x, node.position.y, node.position.z);
    const world = new Matrix4().multiplyMatrices(parent, _local.compose(_position, _quaternion, _one));
    const running = node.nodeType & OdysseyModelNodeType.Light ? live?.((node.name ?? '').toLowerCase()) : undefined;
    if (running) out.push(running);
    else if (node.nodeType & OdysseyModelNodeType.Light) {
      const anchor = new FixedAnchor();
      anchor.position.setFromMatrixPosition(world);
      out.push(new GpuOdysseyLight(anchor, node as OdysseyModelNodeLight));
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  if (model.rootNode) visit(model.rootNode, new Matrix4().makeTranslation(origin.x, origin.y, origin.z));
  return out;
}

/** Where the area sun stands, and how far its light carries. */
const SUN_POSITION = new Vector3(4000, 4500, 7000);
const SUN_RADIUS = 100000;

/**
 * One of the area's two sun lights (ambient and directional) as the scene's
 * light lists see it: first in priority and dynamic-only, so while it has a
 * colour it lights room surfaces and takes one of an object's three slots.
 */
export class AreaSunLight implements PoolLight {
  readonly color = new Color(0, 0, 0);
  readonly radius = SUN_RADIUS;
  readonly priority = 1;
  readonly dynamicType = 1;
  readonly isFading = true;
  /** The directional one casts shadows wherever an area gives the sun a colour. */
  readonly castsShadow: boolean;
  constructor(readonly isAmbient: boolean) {
    this.castsShadow = !isAmbient;
  }

  /** Whether it shines (areas without a sun leave it black). */
  get lit(): boolean {
    return !isOdysseyLightColorBlack(this.color.r, this.color.g, this.color.b);
  }

  getWorldPosition(out: Vector3): Vector3 {
    return out.copy(SUN_POSITION);
  }
}

/** A light staged in the frame's LightBuffer. */
export interface StagedLight {
  index: number;
  position: Vector3;
  radius: number;
  light: GpuOdysseyLight;
  key: IOdysseyLightSortKey;
}

/** Fades of the lights on one model, by light. */
export type ObjectLightFades = Map<GpuOdysseyLight, number>;

/**
 * Stage the lights that can reach dynamic objects into the renderer's light
 * buffer, in order, and return them for selection. Colour is the light's
 * current colour (black lights are left out); attenuation follows its radius.
 */
export function stageLights(buffer: LightBuffer, lights: Iterable<GpuOdysseyLight>, out: StagedLight[] = []): StagedLight[] {
  for (const light of lights) {
    if (!light.affectsDynamicObjects || isOdysseyLightColorBlack(light.color.r, light.color.g, light.color.b)) continue;
    const staged: StagedLight = {
      index: 0, position: new Vector3(), radius: 0, light,
      key: { priority: light.priority, dynamicRank: odysseyDynamicRank(light.dynamicType), illuminationScore: 0, colorIsBlack: false },
    };
    light.getWorldPosition(staged.position);
    staged.radius = light.radius;
    const p = staged.position;
    const c = light.color;
    staged.index = buffer.push(p.x, p.y, p.z, odysseyQuadraticAttenuation(light.radius), c.r, c.g, c.b, light.isAmbient);
    out.push(staged);
  }
  return out;
}

const _picked: StagedLight[] = [];

/** Best first: priority, dynamic type, nearness, then staging order. */
function compareStaged(a: StagedLight, b: StagedLight): number {
  return compareOdysseyLights(a.key, b.key) || a.index - b.index;
}

/**
 * The best `max` staged lights for an object (three in the original; the
 * Light Count option allows more): those whose radius covers its position
 * (measured flat, height aside), by priority, dynamic type and nearness.
 */
export function selectObjectLights(staged: Iterable<StagedLight>, position: Vector3, out: number[] = [], max = 3): number[] {
  out.length = 0;
  for (const light of pickObjectLights(staged, position, max)) out.push(light.index);
  return out;
}

function pickObjectLights(staged: Iterable<StagedLight>, position: Vector3, max: number): StagedLight[] {
  _picked.length = 0;
  for (const light of staged) {
    const score = odysseyIlluminationScore(light.position.x, light.position.y, position.x, position.y, light.radius);
    if (!(score <= 1)) continue;
    light.key.illuminationScore = score;
    _picked.push(light);
  }
  _picked.sort(compareStaged);
  if (_picked.length > max) _picked.length = max;
  return _picked;
}

/**
 * The lights an object shades with this frame. Fading lights ease in and out
 * over a third of a second and hold their slot until they are out; the others
 * switch. `fades` keeps the object's lights between frames.
 */
export function fadeObjectLights(
  buffer: LightBuffer, staged: Iterable<StagedLight>, position: Vector3, fades: ObjectLightFades, delta: number, out: number[] = [], max = 3,
): number[] {
  out.length = 0;
  const wanted = pickObjectLights(staged, position, max);
  for (const [light, fade] of fades) {
    const keep = wanted.some((pick) => pick.light === light);
    const next = light.isFading ? odysseyFadeStep(fade, keep ? 1 : 0, delta) : keep ? 1 : 0;
    if (next > 0 || keep) fades.set(light, next);
    else fades.delete(light);
  }
  for (const { light } of wanted) {
    if (fades.size >= max) break;
    if (!fades.has(light)) fades.set(light, odysseyFadeInit(light.isFading));
  }
  for (const [light, fade] of fades) {
    if (!(fade > 0)) continue;
    const pick = fade === 1 ? wanted.find((w) => w.light === light) : undefined;
    if (pick) { out.push(pick.index); continue; }
    const p = light.getWorldPosition(_position), c = light.color;
    out.push(buffer.push(p.x, p.y, p.z, odysseyQuadraticAttenuation(light.radius), c.r * fade, c.g * fade, c.b * fade, light.isAmbient));
  }
  return out;
}

/**
 * Stage a scene-wide light set (the pool's faded lights) into the light
 * buffer and return their indices: colour is the pooled (faded) colour.
 */
export function stagePooledLights(
  buffer: LightBuffer,
  lights: readonly { position: Vector3; r: number; g: number; b: number; ambient: boolean; light: { radius: number } }[],
  out: number[] = [],
): number[] {
  out.length = 0;
  for (const pooled of lights) {
    const p = pooled.position;
    out.push(buffer.push(p.x, p.y, p.z, odysseyQuadraticAttenuation(pooled.light.radius), pooled.r, pooled.g, pooled.b, pooled.ambient));
  }
  return out;
}
