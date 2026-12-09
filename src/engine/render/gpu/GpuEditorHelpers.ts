import { Quaternion, Vector3 } from "@math";
import { Geometry, Material, Mesh } from "@gpu";
import type { Node } from "@gpu";

/** The MDL mesh fields an editor ghost is built from. */
export interface HiddenMeshFaces {
  vertices?: ArrayLike<number>;
  normals?: ArrayLike<number>;
  indices?: ArrayLike<number>;
  faceIndices?: ArrayLike<number>;
  flagShadow?: boolean;
}

/** Shadow proxies show violet, other hidden meshes (markers, hooks) teal. */
const SHADOW_COLOR = [0.62, 0.42, 1.0];
const MARKER_COLOR = [0.25, 0.85, 0.8];
const LIGHT_DIRECTION = new Vector3(0.35, -0.45, 0.82).normalize();

/**
 * An editor view of a mesh the game does not draw (render off): its faces
 * shaded from their normals in one colour, see-through and not writing depth
 * (Forge's hidden-mesh layer shows and hides it with the node).
 */
export function buildHiddenMesh(node: HiddenMeshFaces): Mesh | null {
  const vertices = node.vertices ?? [];
  const indices = node.indices?.length ? node.indices : node.faceIndices ?? [];
  const vertexCount = Math.floor(vertices.length / 3);
  if (!vertexCount || indices.length < 3) return null;
  const positions = new Float32Array(indices.length * 3);
  const colors = new Float32Array(indices.length * 3);
  const base = node.flagShadow ? SHADOW_COLOR : MARKER_COLOR;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), e = new Vector3();
  for (let f = 0; f + 2 < indices.length; f += 3) {
    const corners = [indices[f], indices[f + 1], indices[f + 2]];
    if (corners.some((i) => i < 0 || i >= vertexCount)) continue;
    a.set(vertices[corners[0] * 3], vertices[corners[0] * 3 + 1], vertices[corners[0] * 3 + 2]);
    b.set(vertices[corners[1] * 3], vertices[corners[1] * 3 + 1], vertices[corners[1] * 3 + 2]);
    c.set(vertices[corners[2] * 3], vertices[corners[2] * 3 + 1], vertices[corners[2] * 3 + 2]);
    // Flat shading from the face's own plane gives the shape without lights.
    n.subVectors(b, a).cross(e.subVectors(c, a));
    if (n.lengthSq() > 0) n.normalize();
    const shade = 0.45 + 0.55 * Math.abs(n.dot(LIGHT_DIRECTION));
    for (let k = 0; k < 3; k++) {
      const o = (f + k) * 3, v = corners[k] * 3;
      positions[o] = vertices[v]; positions[o + 1] = vertices[v + 1]; positions[o + 2] = vertices[v + 2];
      colors[o] = base[0] * shade; colors[o + 1] = base[1] * shade; colors[o + 2] = base[2] * shade;
    }
  }
  const geometry = new Geometry();
  geometry.setAttribute('position', positions, 3);
  geometry.setAttribute('color', colors, 3);
  const material = new Material();
  material.name = 'hidden-mesh';
  material.shader = 'basic';
  material.constants.USE_LIGHTING = false;
  material.transparent = true;
  material.opacity = 0.4;
  material.depthWrite = false;
  material.side = 'double';
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.userData.editorHiddenMesh = true;
  return mesh;
}

/** A bone's width beside its length. */
const BONE_WIDTH = 0.07;
/** Where along the bone its widest point sits. */
const BONE_WAIST = 0.15;
const BONE_COLOR = [0.95, 0.78, 0.3];
const SELECTED_BONE_COLOR = [1, 1, 1];

/**
 * A unit shape along +y from a point at 0 to a point at 1, widest at
 * `waist`: a bone (narrow, waist near the joint) or a marker (a diamond).
 */
function boneGeometry(width: number, waist: number, color: number[]): Geometry {
  const head = [0, 0, 0], tail = [0, 1, 0];
  const ring = [
    [width, waist, 0], [0, waist, width],
    [-width, waist, 0], [0, waist, -width],
  ];
  const positions: number[] = [];
  const colors: number[] = [];
  const triangle = (p: number[][], shade: number) => {
    for (const v of p) {
      positions.push(v[0], v[1], v[2]);
      colors.push(color[0] * shade, color[1] * shade, color[2] * shade);
    }
  };
  for (let i = 0; i < 4; i++) {
    const r0 = ring[i], r1 = ring[(i + 1) % 4];
    // Alternate shades so the faces read apart without lights.
    const shade = i % 2 ? 0.7 : 1;
    triangle([head, r1, r0], shade * 0.8);
    triangle([r0, r1, tail], shade);
  }
  const geometry = new Geometry();
  geometry.setAttribute('position', new Float32Array(positions), 3);
  geometry.setAttribute('color', new Float32Array(colors), 3);
  return geometry;
}

/** Bone and marker shapes, plain and selected, shared by every bone. */
const shapes = new Map<string, Geometry>();
function boneShape(marker: boolean, selected: boolean): Geometry {
  const key = `${marker ? 'marker' : 'bone'}|${selected ? 1 : 0}`;
  let geometry = shapes.get(key);
  if (!geometry) {
    const color = selected ? SELECTED_BONE_COLOR : BONE_COLOR;
    geometry = marker ? boneGeometry(0.5, 0.5, color) : boneGeometry(BONE_WIDTH, BONE_WAIST, color);
    shapes.set(key, geometry);
  }
  return geometry;
}

/** Show a bone as selected (white) or not. */
export function setBoneSelected(bone: Mesh, selected: boolean): void {
  bone.geometry = boneShape(!!bone.userData.marker, selected);
}

/**
 * An editor bone: drawn over everything, so a joint inside a body can still
 * be seen and picked. Place it each frame with placeBone.
 */
export function buildBoneMesh(markerSize = 0.025, marker = false, thicknessLength = Infinity): Mesh {
  const geometry = boneShape(marker, false);
  const material = new Material();
  material.name = 'editor-bone';
  material.shader = 'basic';
  material.constants.USE_LIGHTING = false;
  material.transparent = true;
  material.opacity = 0.85;
  material.depthTest = false;
  material.depthWrite = false;
  material.side = 'double';
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.userData.editorBone = true;
  mesh.userData.markerSize = markerSize;
  mesh.userData.marker = marker;
  // Bones longer than this are no thicker than one this long.
  mesh.userData.thicknessLength = thicknessLength;
  return mesh;
}

const UP = new Vector3(0, 1, 0);
const direction = new Vector3();
const turn = new Quaternion();

/**
 * Stretch a bone (a child of the joint's node) from the joint to `child`, in
 * the joint's own space; with no child, a small diamond at the joint.
 */
export function placeBone(bone: Mesh, child: Node | null): void {
  let length = 0;
  if (child) {
    direction.set(child.position.x, child.position.y, child.position.z);
    length = direction.length();
  }
  if (length > 1e-5) {
    direction.divideScalar(length);
    turn.setFromUnitVectors(UP, direction);
    bone.quaternion.set(turn.x, turn.y, turn.z, turn.w);
    bone.position.set(0, 0, 0);
    const thickness = Math.min(length, bone.userData.thicknessLength ?? length);
    bone.scale.set(thickness, length, thickness);
  } else {
    // A diamond centred on the joint.
    bone.quaternion.set(0, 0, 0, 1);
    const size = bone.userData.markerSize ?? 0.025;
    bone.position.set(0, -size, 0);
    bone.scale.set(size * 2, size * 2, size * 2);
  }
}
