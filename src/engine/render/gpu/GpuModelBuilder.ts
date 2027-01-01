import { BUMP_FRAME_ATTRIBUTES, Geometry, Group, Material, Mesh, Node, Skin, type ShaderLibrary } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import type { AnimMeshShape } from "@engine/odyssey/AnimMeshShape";
import { startingShape } from "@engine/odyssey/animMeshTracks";
import { BLENDED_ALPHA, type GpuTextureCache, type GpuTextureEntry } from "@engine/render/gpu/GpuTextureCache";
import { dirtSlot } from "@engine/managers/dirt/proceduralDirt";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import odysseyWaterSource from "@engine/render/gpu/shaders/odysseyWater.wgsl";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";
import { registerWaterMaterial } from "@engine/render/gpu/gpuWater";
import { Matrix4, Vector3 } from "@math";
import { bakeStaticVertexLight, takesStaticVertexLight, type StaticVertexLight } from "@engine/render/gpu/GpuStaticVertexLighting";

export const ODYSSEY_STATIC_SHADER = 'odysseyStatic';

/** Register the engine's WebGPU shaders with a renderer's library. */
export function registerOdysseyShaders(shaders: ShaderLibrary): void {
  if (!shaders.composer.has('odyssey_soft_particles')) shaders.composer.register('odyssey_soft_particles', softParticlesSource);
  if (!shaders.composer.has('odyssey_water')) shaders.composer.register('odyssey_water', odysseyWaterSource);
  if (!shaders.has(ODYSSEY_STATIC_SHADER)) shaders.register(ODYSSEY_STATIC_SHADER, odysseyStaticSource);
}

/** How an object's meshes are shaded. */
export interface OdysseyMaterialOptions {
  /** Replaces every mesh's diffuse map (creature body variations); the MDL map is the fallback. */
  textureVar?: string;
  /** Force dynamic lighting on every mesh (placeables, items). */
  lighting?: boolean;
  /** The object casts shadows (creatures), which also makes its meshes lit. */
  castShadow?: boolean;
  /** Set while building a model that casts: the parts marked for it draw into the shadow map. */
  shadowParts?: boolean;
  /** Static geometry: baked lightmaps / unlit unless lighting is forced. */
  static?: boolean;
  /** Darken by the frame's shadow map (rooms). */
  receiveShadow?: boolean;
  /** Draw as a hologram (creature Hologram flag); meshes flagged hide-in-holograms are skipped. */
  hologram?: boolean;
  /**
   * Object-level envmap (appearance.2da ENVMAP, baseitems PartEnvMap): wins
   * over the TXI envmap and makes every part's texture alpha a reflection
   * mask. "DEFAULT" is the area's DefaultEnvMap; see resolveObjectEnvMap for
   * a blank name and for areas without one.
   */
  envMapOverride?: string;
  /**
   * Added to the light every mesh takes, -1 to 1 per channel (TSL's coloured
   * doors and placeables).
   */
  tint?: readonly [number, number, number];
  /**
   * Area rooms: meshes without a lightmap take only their own glow and the
   * scene's dynamic-only lights, like lightmapped geometry with nothing baked.
   */
  roomLighting?: boolean;
  /** Area rooms: the parts lit as an object standing in the room (see roomObjectNodes). */
  roomObjects?: ReadonlySet<OdysseyModelNode>;
  /** The MDL header's fogged flag: false draws the meshes without area fog (skyboxes). Default true. */
  fogged?: boolean;
}

/** Whether a model's meshes take area fog: its MDL header's fogged flag (on when the header doesn't say). */
export function isModelFogged(model: Pick<OdysseyModel, 'modelHeader'>): boolean {
  return model.modelHeader?.fogged !== false;
}

export interface GpuModelBuildOptions extends OdysseyMaterialOptions {
  textures: GpuTextureCache;
  bundleGroup?: string | number;
  /** Leave these mesh nodes out (a room's animated meshes, drawn by its live model). */
  exclude?: (node: OdysseyModelNode) => boolean;
  /**
   * Area rooms: the scene's static lights, baked into the vertices of meshes
   * without a lightmap, with the model placed at `origin`.
   */
  staticLights?: readonly StaticVertexLight[];
  origin?: Vector3;
}

const MDX_TANGENTS = OdysseyModelMDXFlag.TANGENT1 | OdysseyModelMDXFlag.TANGENT2 | OdysseyModelMDXFlag.TANGENT3 | OdysseyModelMDXFlag.TANGENT4;

/**
 * Whether an MDL mesh takes dynamic lighting: background geometry and static
 * objects are unlit (lightmapped), meshes without tangents or the shadow flag
 * only when their object casts shadows, unless lighting is forced.
 */
export function isOdysseyMeshLit(node: Pick<OdysseyModelNodeMesh, 'MDXDataBitmap' | 'flagShadow' | 'backgroundGeometry'>, options: OdysseyMaterialOptions = {}): boolean {
  if (options.lighting) return true;
  if (node.backgroundGeometry || options.static) return false;
  return ((node.MDXDataBitmap ?? 0) & MDX_TANGENTS) !== 0 || !!node.flagShadow || !!options.castShadow;
}

/** Models that cast shadows: characters and placeables (weapons and heads are made as one or the other). */
export function isShadowCastingModel(model: Pick<OdysseyModel, 'modelHeader'>): boolean {
  return ((model.modelHeader?.classification ?? 0) & (OdysseyModelClass.CREATURE | OdysseyModelClass.PLACEABLE)) !== 0;
}

/**
 * Whether a part of a casting model casts: rigid parts marked for shadows,
 * drawn or not. Characters carry rough ones that are never drawn; their skins
 * cast nothing.
 */
export function castsPartShadow(node: OdysseyModelNode): boolean {
  const type = node.nodeType;
  if (!(type & OdysseyModelNodeType.Mesh)) return false;
  if (type & (OdysseyModelNodeType.AABB | OdysseyModelNodeType.Skin | OdysseyModelNodeType.Saber)) return false;
  const mesh = node as OdysseyModelNodeMesh;
  return !!mesh.flagShadow && !!mesh.vertices?.length && !!mesh.indices?.length;
}

/** A part drawn into the shadow map only. */
export function buildShadowMesh(node: OdysseyModelNodeMesh): Mesh | null {
  const geometry = new Geometry();
  geometry.name = node.name ?? '';
  geometry.setAttribute('position', Float32Array.from(startingShape(node).vertices), 3);
  setOdysseyIndex(geometry, node, node.vertices.length / 3, true);
  const mesh = new Mesh(geometry, SHADOW_ONLY_MATERIAL);
  mesh.name = node.name ?? '';
  mesh.shadowOnly = true;
  mesh.castShadow = true;
  mesh.pickable = false;
  return mesh;
}

const SHADOW_ONLY_MATERIAL = new Material();
SHADOW_ONLY_MATERIAL.name = 'shadow';
SHADOW_ONLY_MATERIAL.visible = false;


/** The size a model says a part has before anything animates it. Never quite 0, which would leave a matrix without an inverse. */
export const restScale = (source: OdysseyModelNode): number => (source.controllers?.get(OdysseyModelControllerType.Scale)?.data?.[0]?.value ?? 1) || 0.00000001;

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
  options = { ...options, fogged: options.fogged ?? isModelFogged(model) };
  const origin = options.origin;
  const visit = (source: OdysseyModelNode, parent: Node, parentWorld: Matrix4) => {
    const node = new Node();
    node.name = source.name ?? '';
    node.position.set(source.position.x, source.position.y, source.position.z);
    node.quaternion.set(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    node.scale.setScalar(restScale(source));
    parent.add(node);
    const world = new Matrix4().multiplyMatrices(parentWorld, new Matrix4().compose(node.position, node.quaternion, node.scale));
    if (isStaticMesh(source) && !options.exclude?.(source)) {
      const mesh = buildStaticMesh(source as OdysseyModelNodeMesh, options, pending, world);
      if (mesh) node.add(mesh);
    }
    for (const child of source.children ?? []) visit(child, node, world);
  };
  if (model.rootNode) visit(model.rootNode, root, new Matrix4().makeTranslation(origin?.x ?? 0, origin?.y ?? 0, origin?.z ?? 0));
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
  const { vertices: positions, uvs } = startingShape(node);
  const count = Math.floor(positions.length / 3);
  const normals = node.normals?.length >= count * 3 ? node.normals : null;
  const uv = uvs && uvs.length >= count * 2 ? uvs : null;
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

/**
 * Redraw a mesh in the shape of an animated one as it changes. Its vertices are
 * the shape's, in the same order, or the ones `corners` names.
 */
export function followAnimMesh(mesh: Mesh, shape: AnimMeshShape, node: Pick<OdysseyModelNodeMesh, 'MDXDataBitmap'>, corners?: ArrayLike<number>): void {
  const { geometry } = mesh;
  const write = (name: string, values: Float32Array, width: number): void => {
    const attribute = geometry.getAttribute(name);
    if (!attribute) return;
    const step = attribute.stride ? attribute.stride / 4 : width;
    const at = (attribute.offset ?? 0) / 4;
    const { array } = attribute;
    const count = corners?.length ?? values.length / width;
    for (let v = 0; v < count; v++) {
      const from = (corners?.[v] ?? v) * width;
      for (let c = 0; c < width; c++) array[v * step + at + c] = values[from + c];
    }
    geometry.markDataChanged(array);
  };
  // A mesh without a second UV set was given a copy of its first.
  const ownSecond = !!(node.MDXDataBitmap & OdysseyModelMDXFlag.UV2);
  shape.follow((positions, uvs) => {
    if (positions) write('position', positions, 3);
    if (!uvs) return;
    write('uv', uvs, 2);
    if (!ownSecond) write('uv1', uvs, 2);
  });
}

/** Floats per vertex of the three directions a bump map is read along. */
export const BUMP_FRAME_FLOATS = 9;

/** Whether the model stores the directions its bump map is read along. */
export function hasBumpFrame(node: Pick<OdysseyModelNodeMesh, 'vertices' | 'tangent1'>): boolean {
  return !!node.vertices?.length && node.tangent1?.normals?.length >= node.vertices.length;
}

/** What decides how a node's bump map is drawn. */
export function bumpMeshOf(node: OdysseyModelNodeMesh): BumpMesh {
  return { frame: hasBumpFrame(node) };
}

/** Give a mesh its stored bump map directions, one after the other per vertex. */
function setBumpFrame(geometry: Geometry, node: OdysseyModelNodeMesh): void {
  if (!hasBumpFrame(node)) return;
  const { tangents, bitangents, normals } = node.tangent1;
  const count = Math.floor(node.vertices.length / 3);
  const out = new Float32Array(count * BUMP_FRAME_FLOATS);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      out[i * BUMP_FRAME_FLOATS + c] = tangents[i * 3 + c];
      out[i * BUMP_FRAME_FLOATS + 3 + c] = bitangents[i * 3 + c];
      out[i * BUMP_FRAME_FLOATS + 6 + c] = normals[i * 3 + c];
    }
  }
  BUMP_FRAME_ATTRIBUTES.forEach((name, i) => geometry.setAttribute(name, out, 3, { stride: BUMP_FRAME_FLOATS * 4, offset: i * 12 }));
}

function buildStaticMesh(node: OdysseyModelNodeMesh, options: GpuModelBuildOptions, pending: Promise<void>[], world?: Matrix4): Mesh | null {
  const vertices = interleaveStaticVertices(node);
  const geometry = new Geometry();
  geometry.name = node.name ?? '';
  geometry.setAttribute('position', vertices, 3, { stride: STRIDE, offset: 0 });
  geometry.setAttribute('normal', vertices, 3, { stride: STRIDE, offset: 12 });
  geometry.setAttribute('uv', vertices, 2, { stride: STRIDE, offset: 24 });
  geometry.setAttribute('uv1', vertices, 2, { stride: STRIDE, offset: 32 });
  const casts = !!options.shadowParts && castsPartShadow(node);
  setOdysseyIndex(geometry, node, vertices.length / FLOATS_PER_VERTEX, casts);
  const vertexLit = !!(options.static && options.staticLights && world && takesStaticVertexLight(node));
  const staticLight = vertexLit ? bakeStaticVertexLight(node, world!, options.staticLights!) : null;
  if (staticLight) geometry.setAttribute('staticLight', staticLight, 3);
  setBumpFrame(geometry, node);
  const material = createOdysseyMaterial(node, options.textures, pending, options);
  // Without a static vertex light the mesh takes only the scene's faded
  // dynamic-only lights, like lightmapped geometry with nothing baked.
  if (staticLight) material.defines.USE_STATIC_LIGHT = true;
  else if (vertexLit) material.defines.USE_DYNAMIC_ONLY_LIGHTS = true;
  const mesh = new Mesh(geometry, material);
  mesh.name = node.name ?? '';
  // A room object's lights change from frame to frame, which a bundle can't follow.
  mesh.static = !!options.static && !options.roomObjects?.has(node);
  mesh.castShadow = casts;
  if (options.bundleGroup !== undefined) mesh.bundleGroup = options.bundleGroup;
  return mesh;
}

/** Interleaved skinned vertex: the static layout followed by skinIndex and skinWeight. */
const SKIN_FLOATS_PER_VERTEX = FLOATS_PER_VERTEX + 8;
const SKIN_STRIDE = SKIN_FLOATS_PER_VERTEX * 4;

/** Interleave an MDL skin's streams: position, normal, uv, uv1, bone slots, weights. */
export function interleaveSkinVertices(node: Pick<OdysseyModelNodeSkin, 'vertices' | 'normals' | 'tvectors' | 'boneIdx' | 'weights'>): Float32Array {
  const base = interleaveStaticVertices(node);
  const count = base.length / FLOATS_PER_VERTEX;
  const out = new Float32Array(count * SKIN_FLOATS_PER_VERTEX);
  const bones = node.boneIdx ?? [];
  const weights = node.weights ?? [];
  for (let i = 0; i < count; i++) {
    const o = i * SKIN_FLOATS_PER_VERTEX;
    out.set(base.subarray(i * FLOATS_PER_VERTEX, (i + 1) * FLOATS_PER_VERTEX), o);
    for (let k = 0; k < 4; k++) {
      const w = weights[i * 4 + k] ?? 0;
      const bone = bones[i * 4 + k] ?? 0;
      // Unused slots are -1 in the MDX; point them at slot 0 with no weight.
      out[o + FLOATS_PER_VERTEX + k] = bone >= 0 ? bone : 0;
      out[o + FLOATS_PER_VERTEX + 4 + k] = bone >= 0 ? w : 0;
    }
  }
  return out;
}

/** A dynamic mesh for an MDL skin; the caller fills mesh.skin's palette each frame. */
export function buildSkinMesh(node: OdysseyModelNodeSkin, textures: GpuTextureCache, pending: Promise<void>[], options: OdysseyMaterialOptions = {}): Mesh | null {
  if (!node.vertices?.length || !node.indices?.length) return null;
  const vertices = interleaveSkinVertices(node);
  const geometry = new Geometry();
  geometry.name = node.name ?? '';
  geometry.setAttribute('position', vertices, 3, { stride: SKIN_STRIDE, offset: 0 });
  geometry.setAttribute('normal', vertices, 3, { stride: SKIN_STRIDE, offset: 12 });
  geometry.setAttribute('uv', vertices, 2, { stride: SKIN_STRIDE, offset: 24 });
  geometry.setAttribute('uv1', vertices, 2, { stride: SKIN_STRIDE, offset: 32 });
  geometry.setAttribute('skinIndex', vertices, 4, { stride: SKIN_STRIDE, offset: 40 });
  geometry.setAttribute('skinWeight', vertices, 4, { stride: SKIN_STRIDE, offset: 56 });
  setBumpFrame(geometry, node);
  setOdysseyIndex(geometry, node, vertices.length / SKIN_FLOATS_PER_VERTEX);
  const mesh = new Mesh(geometry, createOdysseyMaterial(node, textures, pending, options));
  mesh.name = node.name ?? '';
  mesh.skin = new Skin(node.bone_parts?.length ?? 0);
  return mesh;
}

/**
 * Bumped-out force shield shell over a mesh, rigid or skinned: the same
 * geometry, bone palette and sway, pushed out along the normals, unlit and added to the scene
 * with the shield texture.
 */
export function buildForceShieldMesh(source: Mesh, texture: string, textures: GpuTextureCache): Mesh {
  const material = new Material();
  material.name = `${source.material.name}_forceshield`;
  material.shader = ODYSSEY_STATIC_SHADER;
  material.defines.USE_FORCE_SHIELD = true;
  // A glow unless its texture's settings say otherwise.
  material.blending = 'additive';
  material.transparent = true;
  material.depthWrite = false;
  material.visible = false;
  void applyOdysseyTextures(material, texture.toLowerCase(), '', textures).then(() => {
    delete material.defines.USE_LIGHTING;
    material.markStateChanged();
  });
  const shell = new Mesh(source.geometry, material);
  shell.name = `${source.name}_forceshield`;
  shell.skin = source.skin;
  shell.dangly = source.dangly;
  shell.position.copy(source.position);
  shell.quaternion.copy(source.quaternion);
  shell.scale.copy(source.scale);
  return shell;
}

/** A dynamic (non-bundled) mesh for an MDL trimesh / dangly node in its rest shape. */
export function buildDynamicMesh(node: OdysseyModelNodeMesh, textures: GpuTextureCache, pending: Promise<void>[], options: OdysseyMaterialOptions = {}): Mesh | null {
  return buildStaticMesh(node, { ...options, textures, static: false }, pending);
}

function setOdysseyIndex(geometry: Geometry, node: OdysseyModelNodeMesh, vertexCount: number, castShadow = false): void {
  const indices = node.indices as ArrayLike<number>;
  const caps = castShadow ? shadowCapIndices(node.vertices, indices) : [];
  const total = indices.length + caps.length;
  const index = vertexCount <= 0xffff ? new Uint16Array(total) : new Uint32Array(total);
  index.set(indices as ArrayLike<number>);
  index.set(caps, indices.length);
  geometry.setIndex(index);
  geometry.shadowCapCount = caps.length;
}

/**
 * Triangles that close a mesh's open bottom, for the shadow pass only.
 * Containers and props are often modelled without the face nobody sees
 * underneath; once a lid opens, light then passes in at the top and out at
 * the bottom, punching a hole in the shadow of what should be solid. Each
 * loop of open edges lying flat at the mesh's lowest point is filled with a
 * fan over its own vertices (shadows draw both sides, so winding is moot).
 */
export function shadowCapIndices(positions: ArrayLike<number>, indices: ArrayLike<number>): number[] {
  const vertexCount = Math.floor(positions.length / 3);
  if (vertexCount < 3 || indices.length < 3) return [];
  // Weld split vertices (UV seams) by position, keeping the first index of each.
  const weld = new Int32Array(vertexCount);
  const keys = new Map<string, number>();
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = keys.get(key);
    if (id === undefined) { id = i; keys.set(key, i); }
    weld[i] = id;
  }
  // Edges used by one triangle only are open; keep their direction.
  const uses = new Map<string, number>();
  const directed: [number, number][] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const tri = [weld[indices[t]], weld[indices[t + 1]], weld[indices[t + 2]]];
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue;
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
      directed.push([a, b]);
    }
  }
  const next = new Map<number, number>();
  const ambiguous = new Set<number>();
  for (const [a, b] of directed) {
    if (uses.get(a < b ? `${a}|${b}` : `${b}|${a}`) !== 1) continue;
    if (next.has(a)) ambiguous.add(a);
    next.set(a, b);
  }
  // Only the very bottom: loops flat at the lowest height of the mesh.
  const tolerance = Math.max(0.005, (maxZ - minZ) * 0.02);
  const atBottom = (v: number) => positions[v * 3 + 2] - minZ <= tolerance;
  const caps: number[] = [];
  const visited = new Set<number>();
  for (const start of next.keys()) {
    if (visited.has(start)) continue;
    const loop: number[] = [];
    let v: number | undefined = start;
    let closed = false;
    while (v !== undefined && !visited.has(v)) {
      visited.add(v);
      loop.push(v);
      v = next.get(v);
      if (v === start) { closed = true; break; }
    }
    if (!closed || loop.length < 3) continue;
    if (loop.some((i) => ambiguous.has(i) || !atBottom(i))) continue;
    for (let i = 1; i + 1 < loop.length; i++) caps.push(loop[0], loop[i], loop[i + 1]);
  }
  return caps;
}

/** TSL: Bao-Dur's mechanical arm shows itself whatever he wears. */
function keepsOwnTexture(map: string): boolean {
  return map === 'p_baodur_arm' && ApplicationProfile.GameKey === GameEngineType.TSL;
}

/**
 * Material for an MDL mesh node: diffuse colour when untextured, alpha
 * controller, self-illumination, transparency hint and whether it is lit;
 * hidden until its textures load.
 */
export function createOdysseyMaterial(node: OdysseyModelNodeMesh, textures: GpuTextureCache, pending: Promise<void>[], options: OdysseyMaterialOptions = {}): Material {
  const textureVar = options.textureVar;
  const material = new Material();
  material.name = node.name ?? '';
  material.shader = ODYSSEY_STATIC_SHADER;
  const mdlMap = (node.textureMap1 || '').toLowerCase();
  const outfit = textureVar && textureVar.indexOf('****') === -1 ? textureVar.toLowerCase() : '';
  const variation = keepsOwnTexture(mdlMap) ? '' : outfit;
  const map = variation || mdlMap;
  const lightmap = node.hasLightmap ? (node.textureMap2 || '').toLowerCase() : '';
  // Untextured meshes carry the diffuse colour themselves.
  if (!isTextureName(map)) material.color.setRGB(node.diffuse.r, node.diffuse.g, node.diffuse.b);
  else if (node.diffuse) material.params.set([node.diffuse.r, node.diffuse.g, node.diffuse.b], 31);
  if (node.ambient) material.params.set([node.ambient.r, node.ambient.g, node.ambient.b], 35);
  if (options.tint) {
    material.defines.USE_TINT = true;
    material.params.set(options.tint, 43);
  }
  // The first game limits lightmap plus live light to white.
  if (lightmap && ApplicationProfile.GameKey === GameEngineType.KOTOR) material.defines.USE_LIGHTMAP_CLAMP = true;
  const roomObject = !!options.roomObjects?.has(node) && !node.backgroundGeometry;
  if (roomObject && lightmap) material.defines.USE_OBJECT_LIGHTMAP = true;
  else if (options.roomLighting && !roomObject && takesStaticVertexLight(node)) material.defines.USE_DYNAMIC_ONLY_LIGHTS = true;

  const alpha = node.controllers?.get(OdysseyModelControllerType.Alpha)?.data?.[0]?.value;
  if (typeof alpha === 'number') {
    material.opacity = alpha;
    // It still hides what draws behind it later, except where it is fully clear.
    if (alpha < 1) { material.transparent = true; material.alphaTest = BLENDED_ALPHA; }
  }
  const saber = (node.nodeType & OdysseyModelNodeType.Saber) === OdysseyModelNodeType.Saber;
  if ((roomObject || isOdysseyMeshLit(node, options)) && !saber) material.defines.USE_LIGHTING = true;
  if (saber) {
    // Lightsaber blades: the raw blade texture added to the scene (unless its
    // settings don't ask for that), both sides, unlit.
    material.blending = 'additive';
    material.transparent = true;
    material.depthWrite = false;
    material.side = 'double';
    // Shiny floors reflect the blade (screen-space reflections).
    material.reflectedGlow = true;
  }
  // Shadows fall on the room itself: objects standing in it are drawn over them.
  if (options.receiveShadow && !roomObject) material.defines.USE_SHADOWS = true;
  if (options.fogged === false) {
    material.defines.IGNORE_FOG = true;
    material.backdrop = true;
  }
  const selfIllum = node.controllers?.get(OdysseyModelControllerType.SelfIllumColor)?.data?.[0];
  if (selfIllum) { material.params[3] = selfIllum.x; material.params[4] = selfIllum.y; material.params[5] = selfIllum.z; }
  if (node.nAnimateUV && (node.fUVDirectionX || node.fUVDirectionY || node.fUVJitter)) {
    material.defines.USE_ANIMATED_UV = true;
    textures.animateUV(material, node.fUVDirectionX || 0, node.fUVDirectionY || 0, node.fUVJitter || 0, node.fUVJitterSpeed || 0);
  }
  if (node.beaming) {
    // Beaming projections add light and fade with the area's beaming alpha.
    material.blending = 'additive';
    material.transparent = true;
    material.depthWrite = false;
    textures.addBeaming(material);
  }
  // The MDL transparency hint alone never blends a mesh: heads flag their face
  // skin, eyes and hair with it, and drawing those without depth writes lets
  // the mouth and the inside of the head show through the face. Real
  // transparency comes from the texture's alpha rules and alpha controllers.
  if (options.hologram) {
    material.defines.USE_HOLOGRAM = true;
    material.transparent = true;
  }
  // The second game mixes a skinned body's texture with its reflection; every
  // other reflective surface, and the first game, adds the reflection.
  if ((node.nodeType & OdysseyModelNodeType.Skin) === OdysseyModelNodeType.Skin && ApplicationProfile.GameKey === GameEngineType.TSL) material.defines.USE_ENVMAP_MIX = true;
  // Hidden until its textures arrive, so a mesh never flashes untextured.
  material.visible = false;
  const textured = applyOdysseyTextures(material, map, lightmap, textures, variation ? mdlMap : '', options.envMapOverride, !!options.static, bumpMeshOf(node));
  const loaded = node.dirtEnabled ? Promise.all([textured, applyDirt(material, node, textures)]).then((): void => undefined) : textured;
  pending.push(options.hologram ? loaded.then(() => applyHologram(material, textures, !!node.hideInHolograms)) : loaded);
  return material;
}

/** The animated texture every hologram shows through. */
export const HOLOGRAM_TEXTURE = 'holotex';

/** Draw a loaded material as a hologram; parts hidden in holograms stay invisible. */
async function applyHologram(material: Material, textures: GpuTextureCache, hidden: boolean): Promise<void> {
  if (hidden) {
    material.visible = false;
    return;
  }
  const holo = await textures.load(HOLOGRAM_TEXTURE);
  if (holo && holo.uploaded.dimension !== 'cube') {
    material.setTexture('holoMap', { texture: holo.uploaded.texture, dimension: '2d' });
    material.defines.USE_HOLO_TEXTURE = true;
    textures.animate(material, holo, 'holoMap');
  }
  // Added over a scene dimmed by the hologram, nearer parts hiding farther ones.
  material.blending = 'premultiplied';
  material.transparent = true;
  material.depthWrite = true;
  material.markStateChanged();
}

const DIRT_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'repeat',
  addressModeV: 'repeat',
  addressModeW: 'repeat',
};

/**
 * TSL dirt: the area dirt volume of the node's slot is added to or
 * subtracted from the diffuse colour before lighting. It is sampled at the
 * world position (scrambled across axes) or, when the node's dirt is in
 * object space, at the local position offset by the UVs. params3 z =
 * world space, w = +1 add / -1 subtract.
 */
export async function applyDirt(material: Material, node: OdysseyModelNodeMesh, textures: GpuTextureCache): Promise<void> {
  const dirt = await textures.dirtTexture(dirtSlot(node.dirtTexture));
  if (!dirt) return;
  material.setTexture('dirtMap', { texture: dirt.texture, dimension: '3d', sampler: DIRT_SAMPLER });
  material.defines.USE_DIRT = true;
  material.params[13] = (node.dirtCoordSpace ?? 1) === 1 ? 1 : 0;
  material.params[14] = dirt.add ? 1 : -1;
  material.markStateChanged();
  material.markDataChanged();
}

/** A TXI envmap name to load: "DEFAULT" means the area's DefaultEnvMap; '' when there is none. */
export function resolveEnvMapName(name: unknown, defaultEnvMap: string): string {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value) return '';
  const resolved = value.toUpperCase() === 'DEFAULT' ? defaultEnvMap.trim() : value;
  return isTextureName(resolved.toLowerCase()) ? resolved.toLowerCase() : '';
}

/**
 * What an object's own envmap name does to its textures: a map to use in
 * place of theirs, '' to take their map away, or undefined to leave them be.
 * Both "DEFAULT" and a blank name go by the area's DefaultEnvMap, so neither
 * does anything in an area without one (nearly all of them).
 */
export function resolveObjectEnvMap(name: string | undefined, defaultEnvMap: string): string | undefined {
  if (name === undefined) return undefined;
  const value = name.trim();
  if (value && value.toUpperCase() !== 'DEFAULT') return resolveEnvMapName(value, '');
  const areaMap = resolveEnvMapName('DEFAULT', defaultEnvMap);
  if (!areaMap) return undefined;
  return value ? areaMap : '';
}

/** The sampler of a texture that stops at its edges instead of repeating (TXI clamp); none for one that repeats. */
export function clampSampler(clamp: number): { sampler?: GPUSamplerDescriptor } {
  if (!(clamp & 3)) return {};
  return {
    sampler: {
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: clamp & 1 ? 'clamp-to-edge' : 'repeat',
      addressModeV: clamp & 2 ? 'clamp-to-edge' : 'repeat',
    },
  };
}

const ENVMAP_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  mipmapFilter: 'linear',
  addressModeU: 'clamp-to-edge',
  addressModeV: 'clamp-to-edge',
  addressModeW: 'clamp-to-edge',
};

/** What a mesh says about its bump map; previews have no mesh. */
export interface BumpMesh {
  /** The model stores the directions the bump map is read along. */
  frame: boolean;
}

/**
 * What a bump map does to a mesh.
 * - 'light': the scene's bump light shades and shines through it.
 * - 'reflection': it only bends the reflection, and the lights ignore it.
 * - 'none': it is not drawn.
 *
 * Only meshes with stored directions use one. It bends the reflection of a
 * texture with its own envmap and lights every other one. Both games follow
 * the first: the second's later releases draw most bump maps wrong or not at all.
 */
export function bumpMapUse(mesh: BumpMesh, reflective: boolean): 'light' | 'reflection' | 'none' {
  if (!mesh.frame) return 'none';
  return reflective ? 'reflection' : 'light';
}

/** Whether a bump texture holds directions: a TPC, or a height map turned into them as it loaded. */
function holdsNormals(bump: Pick<GpuTextureEntry, 'kind' | 'normalMap'>): boolean {
  return bump.kind !== 'tga' || !!bump.normalMap;
}

/**
 * Bind the TXI's bump texture: a normal map, or (a colour TGA) a height map
 * scaled by bumpmapscaling.
 */
export async function applyBumpMap(material: Material, txi: GpuTextureEntry['txi'], textures: GpuTextureCache): Promise<GpuTextureEntry | null> {
  const name = typeof txi.bumpMapTexture === 'string' ? txi.bumpMapTexture.trim().toLowerCase() : '';
  if (!isTextureName(name)) return null;
  const bump = await textures.load(name);
  if (!bump || bump.uploaded.dimension === 'cube') return null;
  material.setTexture('bumpMap', { texture: bump.uploaded.texture, dimension: '2d' });
  textures.animate(material, bump, 'bumpMap');
  if (holdsNormals(bump)) {
    material.defines.USE_NORMALMAP = true;
  } else {
    material.defines.USE_BUMPMAP = true;
    material.params[11] = bumpScaling(bump);
  }
  return bump;
}

/** Shade a material's bump map with the scene's bump light, as strongly as the bump texture's TXI says. */
export function applyBumpLight(material: Material, bump: Pick<GpuTextureEntry, 'txi'>): void {
  const { txi } = bump;
  material.defines.BUMPED = true;
  material.params[38] = txi.isDiffuseBumpMap ? txi.diffuseBumpIntensity : 0;
  const shine = txi.isSpecularBumpMap ? txi.specularBumpIntensity : 0;
  material.params.set([txi.specularColor.r * shine, txi.specularColor.g * shine, txi.specularColor.b * shine], 39);
}

function bumpScaling(bump: GpuTextureEntry): number {
  return typeof bump.txi.bumpMapScaling === 'number' ? bump.txi.bumpMapScaling : 1;
}

const WATER_BUMP_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'repeat',
  addressModeV: 'repeat',
  lodMaxClamp: 0,
};

/**
 * Water (TXI wateralpha with a bump texture). Below 1 only the rippled
 * reflection is drawn, wateralpha strong over what lies under it; at 1 the
 * texture is drawn solid and the reflection added where its alpha is thin.
 * Both games follow the first, whose later sibling draws its bump maps wrong.
 */
export function applyWater(material: Material, bump: GpuTextureEntry, waterAlpha: number): void {
  material.defines.USE_WATER = true;
  material.alphaTest = 0;
  if (holdsNormals(bump)) {
    // Enhanced Water makes its waves from the heights.
    if (bump.normalMap) material.defines.BUMP_HEIGHT = material.defines.WATER_HEIGHT = true;
  } else {
    material.defines.USE_BUMPMAP = material.defines.WATER_HEIGHT = true;
    material.params[11] = bumpScaling(bump) * 0.1;
    const current = material.textures.get('bumpMap');
    if (current) material.setTexture('bumpMap', { ...current, sampler: WATER_BUMP_SAMPLER });
  }
  material.params[12] = waterAlpha;
  // Alpha-blended over what is behind it (the shader premultiplies by
  // wateralpha): an ocean at wateralpha 1 covers the skybox under it.
  material.blending = 'premultiplied';
  material.transparent = true;
  material.depthWrite = true;
  // The Enhanced Water option swaps this material's shading in place.
  registerWaterMaterial(material);
}

/** True when an MDL texture name refers to a real texture. */
export function isTextureName(name: string): boolean {
  return !!name && name !== 'null' && name !== 'toolcolors';
}

/**
 * Load a material's diffuse map and lightmap, apply the texture's alpha
 * rules (TXI / TPC header), bind the TXI's environment cube map, and show
 * the material once everything is bound.
 */
export async function applyOdysseyTextures(material: Material, map: string, lightmap: string, textures: GpuTextureCache, fallbackMap = '', envMapOverride?: string, staticGeometry = false, bumpMesh: BumpMesh | null = null): Promise<void> {
  const loadDiffuse = async (): Promise<Awaited<ReturnType<GpuTextureCache['load']>>> => {
    const found = isTextureName(map) ? await textures.load(map) : null;
    return found ?? (isTextureName(fallbackMap) ? textures.load(fallbackMap) : null);
  };
  const [diffuse, baked] = await Promise.all([
    loadDiffuse(),
    lightmap && lightmap !== 'null' ? textures.loadLightmap(lightmap) : Promise.resolve(null),
  ]);
  // A material can be given a new texture: start from no bump map.
  if (material.textures.has('bumpMap')) material.setTexture('bumpMap', null);
  for (const define of ['USE_BUMPMAP', 'USE_NORMALMAP', 'USE_BUMP_FRAME', 'BUMP_HEIGHT', 'WATER_HEIGHT', 'BUMPED', 'USE_ENVMAP', 'USE_ENVMAP_SPHERE']) delete material.defines[define];
  if (diffuse) {
    material.setTexture('map', { texture: diffuse.uploaded.texture, dimension: diffuse.uploaded.dimension === 'cube' ? 'cube' : '2d', ...clampSampler(diffuse.txi.clamp) });
    textures.animate(material, diffuse);
    const a = diffuse.alpha;
    // An object envmap turns the texture alpha into its reflection mask. One
    // that isn't in the game files changes nothing.
    const objectMap = resolveObjectEnvMap(envMapOverride, textures.defaultEnvMap);
    const objectEnv = objectMap ? await textures.load(objectMap) : null;
    const masked = objectMap === '' || !!objectEnv;
    material.params[1] = a.ignoreAlpha || masked ? 1 : 0;
    if (a.alphaTest > 0 && !masked) material.alphaTest = a.alphaTest;
    // Blended textures (decals too) keep their depth writes: what they show hides whatever
    // draws behind it afterwards.
    if (a.transparent && !(masked && !a.decal)) material.transparent = true;
    // Additive meshes draw with the blended pass, after all opaque geometry:
    // they write no depth, so an opaque surface behind one drawn later would
    // paint over its glow.
    if (a.additive) { material.blending = 'additive'; material.transparent = true; material.depthWrite = false; }
    else if (material.reflectedGlow || material.defines.USE_FORCE_SHIELD) {
      // A blade or shield shell whose texture asks for no glow is solid, or as clear as its alpha.
      material.blending = 'normal';
      material.depthWrite = true;
      material.reflectedGlow = false;
    }
    if (a.decal) {
      // Decals glow at full white over whatever light reaches them. Like any other surface they
      // show from one side: a mine's dome brings its own inside, and drawing both twice whites it out.
      material.params[34] = 1;
      // Static lighting starts decals at full white: they draw unlit.
      delete material.defines.USE_STATIC_LIGHT;
      delete material.defines.USE_DYNAMIC_ONLY_LIGHTS;
    }
    const loadEnv = async (requested: string | null | undefined) => {
      const name = resolveEnvMapName(requested, textures.defaultEnvMap);
      const loaded = name ? await textures.load(name) : null;
      return loaded;
    };
    const water = typeof diffuse.txi.waterAlpha === 'number';
    const ownEnv = !masked || diffuse.txi.bumpMapTexture ? await loadEnv(diffuse.txi.envMapTexture) : null;
    // Water and previews always show their bump map.
    const use = !bumpMesh ? 'light' : water ? 'reflection' : bumpMapUse(bumpMesh, !!ownEnv);
    const bump = use === 'none' ? null : await applyBumpMap(material, diffuse.txi, textures);
    if (bump && bumpMesh?.frame && holdsNormals(bump)) material.defines.USE_BUMP_FRAME = true;
    const bumpLit = !!bump && !!bumpMesh && !water && use === 'light';
    if (bump && water) applyWater(material, bump, diffuse.txi.waterAlpha);
    if (bump && bumpLit) {
      applyBumpLight(material, bump);
      if (!baked) {
        material.defines.USE_LIGHTING = true;
        delete material.defines.USE_STATIC_LIGHT;
        delete material.defines.USE_DYNAMIC_ONLY_LIGHTS;
      }
      // The alpha of a bump-lit texture is its shine, not its opacity.
      if (!baked && !a.additive && !a.decal) {
        material.params[1] = 1;
        material.alphaTest = 0;
        material.transparent = false;
        material.depthWrite = true;
      }
    }
    // A bump-lit mesh shines instead of taking the object's envmap.
    const env = masked && !bumpLit ? objectEnv : ownEnv;
    if (env) {
      // A flat picture is wrapped round the view instead of the world.
      const flat = env.uploaded.dimension !== 'cube';
      material.setTexture('envMap', { texture: env.uploaded.texture, dimension: flat ? '2d' : 'cube', sampler: ENVMAP_SAMPLER });
      if (flat) textures.animate(material, env, 'envMap');
      material.defines.USE_ENVMAP = true;
      if (flat) material.defines.USE_ENVMAP_SPHERE = true;
      material.params[6] = typeof diffuse.txi.envMapAlpha === 'number' ? diffuse.txi.envMapAlpha : 1;
      // Reflective objects are lit (unless baked); static geometry keeps its static vertex light.
      if (!baked && !staticGeometry) material.defines.USE_LIGHTING = true;
    }
  }
  if (baked) {
    textures.bindLightmap(material, baked);
    material.defines.USE_LIGHTMAP = true;
    material.params[0] = baked.layer;
  }
  material.visible = true;
  material.markStateChanged();
  material.markDataChanged();
}
