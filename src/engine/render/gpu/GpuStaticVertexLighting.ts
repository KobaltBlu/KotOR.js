import { Matrix3, Matrix4, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";

/**
 * Static vertex lighting for area room meshes that have no lightmap.
 *
 * The original renderer lights these meshes once, on the CPU, into a vertex
 * colour: starting from the mesh's self-illumination colour, every static
 * light whose radius reaches the mesh's bounding sphere adds
 *   (1 - distance / radius) * max(N·L) * light colour * mesh diffuse
 * (ambient-only lights skip the N·L term and use the mesh's ambient colour).
 * The sum is multiplied by the MDX vertex colours, when present, and clamped
 * to 0-1. A mesh no light reaches, with no self-illumination, draws its
 * texture unlit.
 */
export interface StaticVertexLight {
  position: Vector3;
  radius: number;
  /** Colour × multiplier. */
  r: number;
  g: number;
  b: number;
  ambient: boolean;
}

/** The scene's static lights (dynamic type 0, with a colour and a radius) for vertex lighting. */
export function collectStaticVertexLights(lights: Iterable<GpuOdysseyLight>, out: StaticVertexLight[] = []): StaticVertexLight[] {
  for (const light of lights) {
    if (light.dynamicType !== 0 || !(light.radius > 0)) continue;
    const k = light.multiplier;
    const r = light.color.r * k, g = light.color.g * k, b = light.color.b * k;
    if (r === 0 && g === 0 && b === 0) continue;
    out.push({ position: light.getWorldPosition(new Vector3()), radius: light.radius, r, g, b, ambient: light.isAmbient });
  }
  return out;
}

/** Whether a mesh takes the area's static vertex lighting: it has no lightmap. */
export function takesStaticVertexLight(node: Pick<OdysseyModelNodeMesh, 'hasLightmap' | 'textureMap2'>): boolean {
  if (!node.hasLightmap) return true;
  const lightmap = (node.textureMap2 || '').toLowerCase();
  return !lightmap || lightmap === 'null';
}

const _center = new Vector3();
const _normalMatrix = new Matrix3();

/**
 * Per-vertex light colours (rgb, 0-1) for a mesh placed by `world`, or null
 * when nothing lights it (the mesh then draws unlit).
 */
export function bakeStaticVertexLight(
  node: Pick<OdysseyModelNodeMesh, 'vertices' | 'normals' | 'colors' | 'diffuse' | 'ambient' | 'average' | 'radius' | 'controllers'>,
  world: Matrix4,
  lights: readonly StaticVertexLight[],
): Float32Array | null {
  const positions = node.vertices;
  const count = Math.floor((positions?.length ?? 0) / 3);
  if (!count) return null;
  const selfIllum = node.controllers?.get(OdysseyModelControllerType.SelfIllumColor)?.data?.[0];
  const baseR = selfIllum?.x ?? 0, baseG = selfIllum?.y ?? 0, baseB = selfIllum?.z ?? 0;

  // Lights whose reach touches the mesh's bounding sphere.
  const average = node.average;
  _center.set(average?.x ?? 0, average?.y ?? 0, average?.z ?? 0).applyMatrix4(world);
  const meshRadius = node.radius || 0;
  const reaching = lights.filter((light) => light.position.distanceTo(_center) < light.radius + meshRadius);
  if (!reaching.length && baseR === 0 && baseG === 0 && baseB === 0) return null;

  const e = world.elements;
  _normalMatrix.getNormalMatrix(world);
  const n = _normalMatrix.elements;
  const normals = node.normals?.length >= count * 3 ? node.normals : null;
  const colors = node.colors?.length >= count * 3 ? node.colors : null;
  const diffuse = node.diffuse ?? { r: 1, g: 1, b: 1 };
  const ambient = node.ambient ?? { r: 1, g: 1, b: 1 };
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const lx = positions[i * 3], ly = positions[i * 3 + 1], lz = positions[i * 3 + 2];
    const px = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
    const py = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
    const pz = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
    let nx = 0, ny = 0, nz = 1;
    if (normals) {
      const ax = normals[i * 3], ay = normals[i * 3 + 1], az = normals[i * 3 + 2];
      nx = n[0] * ax + n[3] * ay + n[6] * az;
      ny = n[1] * ax + n[4] * ay + n[7] * az;
      nz = n[2] * ax + n[5] * ay + n[8] * az;
    }
    let r = baseR, g = baseG, b = baseB;
    for (const light of reaching) {
      const dx = light.position.x - px, dy = light.position.y - py, dz = light.position.z - pz;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const falloff = 1 - distance / light.radius;
      if (falloff < 0) continue;
      let lambert = 1;
      if (!light.ambient) {
        lambert = (nx * dx + ny * dy + nz * dz) / distance;
        if (lambert < 0) continue;
      }
      const k = lambert * falloff;
      const surface = light.ambient ? ambient : diffuse;
      r += k * light.r * surface.r;
      g += k * light.g * surface.g;
      b += k * light.b * surface.b;
    }
    if (colors) { r *= colors[i * 3]; g *= colors[i * 3 + 1]; b *= colors[i * 3 + 2]; }
    out[i * 3] = Math.min(Math.max(r, 0), 1);
    out[i * 3 + 1] = Math.min(Math.max(g, 0), 1);
    out[i * 3 + 2] = Math.min(Math.max(b, 0), 1);
  }
  return out;
}
