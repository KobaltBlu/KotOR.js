import { Geometry, Group, Material, Mesh, Node, type ShaderLibrary } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

export const ODYSSEY_STATIC_SHADER = 'odysseyStatic';

/** Register the engine's WebGPU shaders with a renderer's library. */
export function registerOdysseyShaders(shaders: ShaderLibrary): void {
  if (!shaders.has(ODYSSEY_STATIC_SHADER)) shaders.register(ODYSSEY_STATIC_SHADER, odysseyStaticSource);
}

export interface GpuModelBuildOptions {
  textures: GpuTextureCache;
  /** Mark meshes static (render bundles). */
  static?: boolean;
  bundleGroup?: string | number;
}

/** Interleaved static vertex: position, normal, uv, uv1 (lightmap). */
const FLOATS_PER_VERTEX = 10;
const STRIDE = FLOATS_PER_VERTEX * 4;

/**
 * Build @gpu nodes for an MDL's static meshes in their rest pose. Skins,
 * danglies, sabers, emitters and walkmesh (AABB) nodes are left out here:
 * they belong to the character and effects phases.
 */
export async function buildGpuModel(model: OdysseyModel, options: GpuModelBuildOptions): Promise<Group> {
  const root = new Group();
  root.name = model.geometryHeader?.modelName ?? '';
  const pending: Promise<void>[] = [];
  const visit = (source: OdysseyModelNode, parent: Node) => {
    const node = new Node();
    node.name = source.name ?? '';
    node.position.set(source.position.x, source.position.y, source.position.z);
    node.quaternion.set(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    parent.add(node);
    if (isStaticMesh(source)) {
      const mesh = buildStaticMesh(source as OdysseyModelNodeMesh, options, pending);
      if (mesh) node.add(mesh);
    }
    for (const child of source.children ?? []) visit(child, node);
  };
  if (model.rootNode) visit(model.rootNode, root);
  await Promise.all(pending);
  return root;
}

function isStaticMesh(node: OdysseyModelNode): boolean {
  const type = node.nodeType;
  if (!(type & OdysseyModelNodeType.Mesh)) return false;
  if (type & (OdysseyModelNodeType.AABB | OdysseyModelNodeType.Skin | OdysseyModelNodeType.Dangly | OdysseyModelNodeType.Saber)) return false;
  const mesh = node as OdysseyModelNodeMesh;
  if (!mesh.flagRender) return false;
  return !!mesh.vertices?.length && !!mesh.indices?.length;
}

/** Interleave an MDL mesh's streams into one vertex array. */
export function interleaveStaticVertices(node: Pick<OdysseyModelNodeMesh, 'vertices' | 'normals' | 'tvectors'>): Float32Array {
  const positions = node.vertices;
  const count = Math.floor(positions.length / 3);
  const normals = node.normals?.length >= count * 3 ? node.normals : null;
  const uv = node.tvectors?.[0]?.length >= count * 2 ? node.tvectors[0] : null;
  const uv1 = node.tvectors?.[1]?.length >= count * 2 ? node.tvectors[1] : uv;
  const out = new Float32Array(count * FLOATS_PER_VERTEX);
  for (let i = 0; i < count; i++) {
    const o = i * FLOATS_PER_VERTEX;
    out[o] = positions[i * 3]; out[o + 1] = positions[i * 3 + 1]; out[o + 2] = positions[i * 3 + 2];
    if (normals) { out[o + 3] = normals[i * 3]; out[o + 4] = normals[i * 3 + 1]; out[o + 5] = normals[i * 3 + 2]; } else out[o + 5] = 1;
    if (uv) { out[o + 6] = uv[i * 2]; out[o + 7] = uv[i * 2 + 1]; }
    if (uv1) { out[o + 8] = uv1[i * 2]; out[o + 9] = uv1[i * 2 + 1]; }
  }
  return out;
}

function buildStaticMesh(node: OdysseyModelNodeMesh, options: GpuModelBuildOptions, pending: Promise<void>[]): Mesh | null {
  const vertices = interleaveStaticVertices(node);
  const vertexCount = vertices.length / FLOATS_PER_VERTEX;
  const geometry = new Geometry();
  geometry.name = node.name ?? '';
  geometry.setAttribute('position', vertices, 3, { stride: STRIDE, offset: 0 });
  geometry.setAttribute('normal', vertices, 3, { stride: STRIDE, offset: 12 });
  geometry.setAttribute('uv', vertices, 2, { stride: STRIDE, offset: 24 });
  geometry.setAttribute('uv1', vertices, 2, { stride: STRIDE, offset: 32 });
  const indices = node.indices;
  geometry.setIndex(vertexCount <= 0xffff ? Uint16Array.from(indices as ArrayLike<number>) : Uint32Array.from(indices as ArrayLike<number>));

  const material = new Material();
  material.name = node.name ?? '';
  material.shader = ODYSSEY_STATIC_SHADER;
  const map = (node.textureMap1 || '').toLowerCase();
  const lightmap = node.hasLightmap ? (node.textureMap2 || '').toLowerCase() : '';
  if (!map || map === 'null' || map === 'toolcolors') material.color.setRGB(node.diffuse.r, node.diffuse.g, node.diffuse.b);

  const alpha = node.controllers?.get(OdysseyModelControllerType.Alpha)?.data?.[0]?.value;
  if (typeof alpha === 'number') {
    material.opacity = alpha;
    if (alpha < 1) material.transparent = true;
  }
  if (node.transparencyHint) material.transparent = true;
  if (material.transparent) material.depthWrite = false;

  const mesh = new Mesh(geometry, material);
  mesh.name = node.name ?? '';
  mesh.static = !!options.static;
  if (options.bundleGroup !== undefined) mesh.bundleGroup = options.bundleGroup;
  // Hidden until its textures arrive, so a mesh never flashes untextured.
  material.visible = false;

  pending.push((async () => {
    const [diffuse, baked] = await Promise.all([
      map && map !== 'null' && map !== 'toolcolors' ? options.textures.load(map) : Promise.resolve(null),
      lightmap && lightmap !== 'null' ? options.textures.loadLightmap(lightmap) : Promise.resolve(null),
    ]);
    if (diffuse) {
      material.setTexture('map', { texture: diffuse.uploaded.texture, dimension: diffuse.uploaded.dimension === 'cube' ? 'cube' : '2d' });
      options.textures.animate(material, diffuse);
      const a = diffuse.alpha;
      material.params[1] = a.ignoreAlpha ? 1 : 0;
      if (a.alphaTest > 0) material.alphaTest = a.alphaTest;
      if (a.transparent) { material.transparent = true; material.depthWrite = false; }
      if (a.additive) { material.blending = 'additive'; material.depthWrite = false; }
      if (a.decal) material.side = 'double';
    }
    if (baked) {
      options.textures.bindLightmap(material, baked);
      material.defines.USE_LIGHTMAP = true;
      material.params[0] = baked.layer;
    }
    material.visible = true;
    material.markStateChanged();
    material.markDataChanged();
  })());
  return mesh;
}
