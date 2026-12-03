import { Matrix4, Quaternion, Vector3 } from "@math";
import type { LightBuffer } from "@gpu";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import { ODYSSEY_GOB_LIGHT_RADIUS, odysseyQuadraticAttenuation } from "@engine/render/odysseyLighting";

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
 * (a room's position). Room lights do not move.
 */
export function collectStaticModelLights(model: OdysseyModel, origin: Vector3): GpuOdysseyLight[] {
  const out: GpuOdysseyLight[] = [];
  const visit = (node: OdysseyModelNode, parent: Matrix4) => {
    _quaternion.set(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w);
    _position.set(node.position.x, node.position.y, node.position.z);
    const world = new Matrix4().multiplyMatrices(parent, _local.compose(_position, _quaternion, _one));
    if (node.nodeType & OdysseyModelNodeType.Light) {
      const anchor = new FixedAnchor();
      anchor.position.setFromMatrixPosition(world);
      out.push(new GpuOdysseyLight(anchor, node as OdysseyModelNodeLight));
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  if (model.rootNode) visit(model.rootNode, new Matrix4().makeTranslation(origin.x, origin.y, origin.z));
  return out;
}

/** A light staged in the frame's LightBuffer. */
export interface StagedLight {
  index: number;
  position: Vector3;
  radius: number;
}

/**
 * Stage the lights that can reach dynamic objects into the renderer's light
 * buffer, in order, and return them for selection. Colour is the authored
 * colour; attenuation follows the light's radius.
 */
export function stageLights(buffer: LightBuffer, lights: Iterable<GpuOdysseyLight>, out: StagedLight[] = []): StagedLight[] {
  for (const light of lights) {
    if (!light.affectsDynamicObjects) continue;
    const staged: StagedLight = { index: 0, position: new Vector3(), radius: 0 };
    light.getWorldPosition(staged.position);
    staged.radius = light.radius;
    const p = staged.position;
    const c = light.color;
    staged.index = buffer.push(p.x, p.y, p.z, odysseyQuadraticAttenuation(light.radius), c.r, c.g, c.b, light.isAmbient);
    out.push(staged);
  }
  return out;
}

/**
 * The first `max` staged lights (three in the original; the Light Count
 * option allows more) whose reach (the light's radius plus the
 * object's fixed light radius) covers the object's position, in staging order.
 */
export function selectObjectLights(staged: readonly StagedLight[], position: Vector3, out: number[] = [], max = 3): number[] {
  out.length = 0;
  for (const light of staged) {
    const reach = ODYSSEY_GOB_LIGHT_RADIUS + light.radius;
    if (light.position.distanceToSquared(position) > reach * reach) continue;
    out.push(light.index);
    if (out.length >= max) break;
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
