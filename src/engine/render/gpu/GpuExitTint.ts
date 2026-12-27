import { DrawLayer, Geometry, Material, Mesh, type Node, type ShaderLibrary } from "@gpu";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { ShapeUtils } from "@math";
import odysseyExitTintSource from "@engine/render/gpu/shaders/odysseyExitTint.wgsl";

export const ODYSSEY_EXIT_TINT_SHADER = 'odysseyExitTint';

/** Both games lift a trigger's outline this far off the ground before drawing it. */
export const EXIT_TINT_LIFT = 0.05;

export function registerExitTintShader(shaders: ShaderLibrary): void {
  if (!shaders.has(ODYSSEY_EXIT_TINT_SHADER)) shaders.register(ODYSSEY_EXIT_TINT_SHADER, odysseyExitTintSource);
}

interface OutlinePoint { x: number; y: number; z: number }

/** The parts of a trigger that decide what is tinted. */
export interface ExitTintSource {
  type?: number;
  highlightHeight?: number;
  /** The outline in world space; replaced, not edited, when the trigger moves. */
  worldVertices?: readonly OutlinePoint[];
}

export interface ExitTintData {
  positions: Float32Array;
  cornerA: Float32Array;
  cornerB: Float32Array;
  cornerC: Float32Array;
  index: Uint16Array;
}

/** Faces of a three-sided block, seen from outside: corners 0-2 on top, 3-5 below. */
const BLOCK_FACES = [0, 1, 2, 3, 5, 4, 0, 3, 4, 0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 3, 2, 3, 0];

/**
 * An outline as three-sided blocks reaching `height` above and below it, side
 * by side so no surface is tinted twice. Null for an outline that encloses
 * nothing or runs clockwise, which neither game tints.
 */
export function exitTintData(outline: readonly OutlinePoint[], height: number): ExitTintData | null {
  if (!(height > 0) || outline.length < 3 || !(ShapeUtils.area(outline) > 0)) return null;
  const triangles = ShapeUtils.triangulateShape(outline);
  if (!triangles.length) return null;
  const count = triangles.length * 6;
  const positions = new Float32Array(count * 3);
  const corners = [new Float32Array(count * 4), new Float32Array(count * 4), new Float32Array(count * 4)];
  const index = new Uint16Array(triangles.length * BLOCK_FACES.length);
  triangles.forEach((triangle, t) => {
    const points = triangle.map((i) => outline[i]);
    for (let v = 0; v < 6; v++) {
      const at = t * 6 + v;
      const p = points[v % 3];
      positions.set([p.x, p.y, p.z + EXIT_TINT_LIFT + (v < 3 ? height : -height)], at * 3);
      corners.forEach((corner, c) => corner.set([points[c].x, points[c].y, points[c].z + EXIT_TINT_LIFT, height], at * 4));
    }
    BLOCK_FACES.forEach((v, i) => { index[t * BLOCK_FACES.length + i] = t * 6 + v; });
  });
  return { positions, cornerA: corners[0], cornerB: corners[1], cornerC: corners[2], index };
}

interface Tint { mesh: Mesh | null; outline: readonly OutlinePoint[]; height: number }

/**
 * The steady blue tint over the ways out of an area. Most exits only
 * reach a hand off the ground, so they show as a patch on it; a few stand
 * metres high. It colours the scene and the characters in it, under particles and blades.
 */
export class GpuExitTint {
  private readonly tints = new Map<ExitTintSource, Tint>();
  private readonly material = new Material();

  constructor(private readonly parent: Node, private readonly release: (geometry: Geometry) => void = () => {}) {
    const material = this.material;
    material.name = 'exit-tint';
    material.shader = ODYSSEY_EXIT_TINT_SHADER;
    material.transparent = true;
    material.depthTest = false;
    material.depthWrite = false;
    material.side = 'back';
    material.readsSceneDepth = true;
  }

  /** Show the tints of the exits among these triggers, and only those. */
  sync(triggers: Iterable<ExitTintSource>): void {
    const shown = new Set<ExitTintSource>();
    for (const trigger of triggers) {
      const outline = trigger?.worldVertices;
      if (trigger?.type !== ModuleTriggerType.TRANSITION || !outline) continue;
      shown.add(trigger);
      const height = trigger.highlightHeight ?? 0;
      const tint = this.tints.get(trigger);
      if (tint && tint.outline === outline && tint.height === height) continue;
      if (tint) this.drop(tint);
      this.tints.set(trigger, { mesh: this.build(outline, height), outline, height });
    }
    for (const [trigger, tint] of this.tints) {
      if (shown.has(trigger)) continue;
      this.drop(tint);
      this.tints.delete(trigger);
    }
  }

  private build(outline: readonly OutlinePoint[], height: number): Mesh | null {
    const data = exitTintData(outline, height);
    if (!data) return null;
    const geometry = new Geometry();
    geometry.name = 'exit-tint';
    geometry.setAttribute('position', data.positions, 3);
    geometry.setAttribute('cornerA', data.cornerA, 4);
    geometry.setAttribute('cornerB', data.cornerB, 4);
    geometry.setAttribute('cornerC', data.cornerC, 4);
    geometry.setIndex(data.index);
    const mesh = new Mesh(geometry, this.material);
    mesh.name = 'exit-tint';
    mesh.pickable = false;
    // After everything else in the scene, whatever its distance.
    mesh.order = { layer: DrawLayer.SCENE, fade: 0, late: true, group: null, rank: 0 };
    this.parent.add(mesh);
    mesh.updateMatrixWorld();
    return mesh;
  }

  private drop(tint: Tint): void {
    if (!tint.mesh) return;
    this.parent.remove(tint.mesh);
    this.release(tint.mesh.geometry);
  }
}
