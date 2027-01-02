import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyArrayDefinition } from "@core/interface/odyssey/IOdysseyArrayDefinition";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import type { IOdysseyModelAABBNode } from "@engine/interface/odyssey/IOdysseyModelAABBNode";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { OdysseyModelNodeDangly } from "@engine/odyssey/OdysseyModelNodeDangly";
import { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelNodeReference } from "@engine/odyssey/OdysseyModelNodeReference";
import { OdysseyModelNodeSaber } from "@engine/odyssey/OdysseyModelNodeSaber";
import { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import {
  MDL_ANIMATION_HEADER_SIZE,
  MDL_GEOMETRY_HEADER_SIZE,
  MDL_MODEL_HEADER_SIZE,
  MDL_NODE_HEADER_SIZE,
  MDL_WRAPPER_SIZE,
} from "@engine/odyssey/binary/OdysseyModelBinaryLayout";
import {
  OdysseyModelControllerDecoder,
  type OdysseyControllerSource,
} from "@engine/odyssey/binary/OdysseyModelControllerDecoder";
import { asWritten, writtenName } from "@engine/odyssey/writtenNames";
import { packQuaternion } from "@engine/odyssey/binary/packedQuaternion";

const LIGHT_SIZE = 0x5c;
const EMITTER_SIZE = 0xe0;
const REFERENCE_SIZE = 0x24;
const MESH_SIZE_K1 = 0x14c;
const MESH_SIZE_K2 = 0x154;
const SKIN_SIZE = 0x64;
const ANIM_MESH_SIZE = 0x38;
const DANGLY_SIZE = 0x1c;
const AABB_SIZE = 0x4;
const SABER_SIZE = 0x14;
const FACE_SIZE = 32;
const AABB_TREE_NODE_SIZE = 40;
const EVENT_SIZE = 36;
const CONTROLLER_KEY_SIZE = 16;

/** A little-endian byte buffer that grows as blocks are added; offsets are content offsets. */
class MDLBuffer {
  bytes = new Uint8Array(4096);
  view = new DataView(this.bytes.buffer);
  length = 0;

  /** Reserve `size` zeroed bytes at the end and return where they start. */
  alloc(size: number): number {
    const at = this.length;
    const need = at + size;
    if(need > this.bytes.length){
      let grown = this.bytes.length * 2;
      while(grown < need) grown *= 2;
      const next = new Uint8Array(grown);
      next.set(this.bytes.subarray(0, this.length));
      this.bytes = next;
      this.view = new DataView(next.buffer);
    }
    this.length = need;
    return at;
  }

  u8(at: number, v: number){ this.view.setUint8(at, v & 0xff); }
  u16(at: number, v: number){ this.view.setUint16(at, v & 0xffff, true); }
  i16(at: number, v: number){ this.view.setInt16(at, v, true); }
  u32(at: number, v: number){ this.view.setUint32(at, v >>> 0, true); }
  i32(at: number, v: number){ this.view.setInt32(at, v | 0, true); }
  f32(at: number, v: number){ this.view.setFloat32(at, v ?? 0, true); }

  /** A fixed-size ASCII field, zero filled. */
  chars(at: number, text: string, size: number){
    const s = text ?? '';
    for(let i = 0; i < size; i++) this.bytes[at + i] = i < s.length && i < size - 1 ? s.charCodeAt(i) & 0xff : 0;
  }

  /** A zero-terminated string appended at the end. */
  string(text: string): number {
    const s = text ?? '';
    const at = this.alloc(s.length + 1);
    for(let i = 0; i < s.length; i++) this.bytes[at + i] = s.charCodeAt(i) & 0xff;
    return at;
  }

  /**
   * An array definition: where the array is, how many it holds, and how many
   * it was made room for. An empty array points nowhere unless `keepOffset`.
   */
  array(at: number, offset: number, count: number, allocated: number = count, keepOffset = false){
    this.u32(at, count || keepOffset ? offset : 0);
    this.u32(at + 4, count);
    this.u32(at + 8, allocated);
  }
}

type ControllerEntry =
  | { raw: OdysseyControllerSource }
  | { encode: OdysseyController; like?: OdysseyControllerSource }
  | { rest: { type: number; columns: number; values: number[] } };

/**
 * The word an animation's position and orientation keys carry in every model of
 * both games; all other keys have -1. Without it the games add a node's rest
 * position to its keys a second time, so the node moves in the wrong place.
 */
const ANIMATED_KEY_MARKERS: Partial<Record<OdysseyModelControllerType, number>> = {
  [OdysseyModelControllerType.Position]: 16,
  [OdysseyModelControllerType.Orientation]: 28,
};

const FRAME_FIELDS = ['time', 'x', 'y', 'z', 'w', 'value'] as const;
const POINT_FIELDS = ['a', 'b', 'c'] as const;

/** Whether two values are the same number, telling 0 and -0 apart and NaN equal to itself. */
function sameNumber(a: unknown, b: unknown): boolean {
  if(typeof a !== 'number' || typeof b !== 'number') return a === b;
  return Object.is(Math.fround(a), Math.fround(b));
}

function sameFrames(a: IOdysseyControllerFrameGeneric[], b: IOdysseyControllerFrameGeneric[]): boolean {
  if(a.length !== b.length) return false;
  for(let i = 0; i < a.length; i++){
    const fa = a[i] as any, fb = b[i] as any;
    if(!!fa.isBezier !== !!fb.isBezier) return false;
    for(const f of FRAME_FIELDS) if(!sameNumber(fa[f], fb[f])) return false;
    for(const p of POINT_FIELDS){
      if(!fa[p] && !fb[p]) continue;
      if(!fa[p] || !fb[p]) return false;
      for(const f of ['x', 'y', 'z']) if(!sameNumber(fa[p][f], fb[p][f])) return false;
    }
  }
  return true;
}

/** The model's name list, with any names only its clips' nodes have. */
function namesOf(model: OdysseyModel): string[] {
  const names = [...(model.names ?? [])];
  const visit = (node: OdysseyModelAnimationNode) => {
    if(node.nameIndex === undefined && !names.includes(node.name)) names.push(node.name);
    node.children?.forEach(visit);
  };
  for(const animation of model.animations ?? []) if(animation.rootNode) visit(animation.rootNode);
  return names;
}

/**
 * Writes an {@link OdysseyModel}'s MDL from its node graph. Blocks follow the
 * order the original tools used: the headers and name table, each
 * animation and its node tree, then the geometry tree, where each node is
 * followed by its own arrays, then its children, then its controllers.
 *
 * The MDX must be written first: each mesh's `MDXNodeDataOffset` is read
 * from the node.
 */
export class OdysseyModelBinaryMDLWriter {

  private buf = new MDLBuffer();
  /** Where each geometry node was written. */
  private written = new Map<OdysseyModelNode, number>();
  private names: string[] = [];
  private readonly k2: boolean;
  private readonly meshSize: number;

  private constructor(private readonly model: OdysseyModel, private readonly mdxSize: number){
    this.k2 = model.engine === OdysseyModelEngine.K2 || model.engine === OdysseyModelEngine.K2_XBOX;
    this.meshSize = this.k2 ? MESH_SIZE_K2 : MESH_SIZE_K1;
  }

  /** The whole MDL file, the 12-byte wrapper included. */
  static write(model: OdysseyModel, mdxSize: number): Uint8Array {
    const writer = new OdysseyModelBinaryMDLWriter(model, mdxSize);
    const content = writer.writeContent();
    const out = new Uint8Array(MDL_WRAPPER_SIZE + content.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0, true);
    view.setUint32(4, content.length, true);
    view.setUint32(8, mdxSize, true);
    out.set(content, MDL_WRAPPER_SIZE);
    return out;
  }

  private writeContent(): Uint8Array {
    const { model, buf } = this;
    const gh = model.geometryHeader;
    const mh = model.modelHeader;

    const header = buf.alloc(MDL_GEOMETRY_HEADER_SIZE + MDL_MODEL_HEADER_SIZE);
    buf.u32(header + 0x00, gh.functionPointer0);
    buf.u32(header + 0x04, gh.functionPointer1);
    buf.chars(header + 0x08, writtenName(gh, 'modelName'), 32);
    this.writeArrayDef(header + 0x30, gh.unknown1ArrayDefinition);
    this.writeArrayDef(header + 0x3c, gh.unknown2ArrayDefinition);
    buf.u32(header + 0x48, gh.refCount ?? 0);
    buf.u8(header + 0x4c, gh.geometryType ?? 2);
    for(let i = 0; i < 3; i++) buf.u8(header + 0x4d + i, gh.unknown4?.[i] ?? 0);

    buf.u8(header + 0x50, mh.classification ?? 0);
    buf.u8(header + 0x51, mh.subClassification ?? 0);
    // Set when smoothing groups follow the faces, and none are written there.
    buf.u8(header + 0x52, 0);
    buf.u8(header + 0x53, mh.fogged ? 1 : 0);
    buf.u32(header + 0x54, mh.childModelCount ?? 0);
    buf.u32(header + 0x64, mh.parentModelPointer ?? 0);
    buf.f32(header + 0x68, mh.boundingMinX);
    buf.f32(header + 0x6c, mh.boundingMinY);
    buf.f32(header + 0x70, mh.boundingMinZ);
    buf.f32(header + 0x74, mh.boundingMaxX);
    buf.f32(header + 0x78, mh.boundingMaxY);
    buf.f32(header + 0x7c, mh.boundingMaxZ);
    buf.f32(header + 0x80, mh.radius);
    buf.f32(header + 0x84, mh.scale);
    buf.chars(header + 0x88, writtenName(mh, 'superModelName') || 'NULL', 32);
    buf.u32(header + 0xac, mh.headerPaddingAC ?? 0);
    buf.u32(header + 0xb0, this.mdxSize);
    buf.u32(header + 0xb4, mh.mdxOffset ?? 0);

    const names = this.names = namesOf(model);
    const nameOffsets = buf.alloc(names.length * 4);
    buf.array(header + 0xb8, nameOffsets, names.length);
    names.forEach((name, i) => buf.u32(nameOffsets + i * 4, buf.string(asWritten(name, model.writtenNames?.[i]))));

    const animations = model.animations ?? [];
    const animOffsets = buf.alloc(animations.length * 4);
    buf.array(header + 0x58, animOffsets, animations.length, animations.length, true);
    animations.forEach((animation, i) => buf.u32(animOffsets + i * 4, this.writeAnimation(animation)));

    const geometryNodes = { count: 0 };
    const root = this.writeNode(model.rootNode, 0, 0, false, geometryNodes);
    buf.u32(header + 0x28, root);
    buf.u32(header + 0x2c, gh.nodeCount ?? geometryNodes.count);
    // The node animations are rooted at: the one the file named, else the root.
    let animRoot = root;
    for(const [node, written] of this.written){
      if(model.animationRoot ? node === model.animationRoot : node.nodePosition !== undefined && node.nodePosition === mh.animRootOffset){ animRoot = written; break; }
    }
    buf.u32(header + 0xa8, animRoot);

    return buf.bytes.slice(0, buf.length);
  }

  private writeArrayDef(at: number, def: IOdysseyArrayDefinition | undefined){
    this.buf.u32(at, def?.offset ?? 0);
    this.buf.u32(at + 4, def?.count ?? 0);
    this.buf.u32(at + 8, def?.count2 ?? 0);
  }

  private writeAnimation(animation: OdysseyModelAnimation): number {
    const { buf } = this;
    const at = buf.alloc(MDL_ANIMATION_HEADER_SIZE);
    buf.u32(at + 0x00, animation.functionPointer0);
    buf.u32(at + 0x04, animation.functionPointer1);
    buf.chars(at + 0x08, writtenName(animation, 'name'), 32);
    buf.u32(at + 0x48, animation.refCount ?? 0);
    buf.u8(at + 0x4c, animation.geometryType ?? 5);
    for(let i = 0; i < 3; i++) buf.u8(at + 0x4d + i, animation.unknown4?.[i] ?? 0);
    buf.f32(at + 0x50, animation.length);
    buf.f32(at + 0x54, animation.transition);
    buf.chars(at + 0x58, writtenName(animation, 'animRoot'), 32);

    const events = animation.events ?? [];
    const eventsAt = buf.alloc(events.length * EVENT_SIZE);
    buf.array(at + 0x78, eventsAt, events.length);
    events.forEach((event, i) => {
      buf.f32(eventsAt + i * EVENT_SIZE, event.length);
      buf.chars(eventsAt + i * EVENT_SIZE + 4, event.name, 32);
    });

    const nodes = { count: 0 };
    const root = this.writeNode(animation.rootNode, at, 0, true, nodes);
    buf.u32(at + 0x28, root);
    buf.u32(at + 0x2c, animation.nodeCount ?? nodes.count);
    return at;
  }

  private subheaderSize(type: number): number {
    let size = 0;
    if(type & OdysseyModelNodeType.Light) size += LIGHT_SIZE;
    if(type & OdysseyModelNodeType.Emitter) size += EMITTER_SIZE;
    if(type & OdysseyModelNodeType.Reference) size += REFERENCE_SIZE;
    if(type & OdysseyModelNodeType.Mesh) size += this.meshSize;
    if(type & OdysseyModelNodeType.Skin) size += SKIN_SIZE;
    if(type & OdysseyModelNodeType.Anim) size += ANIM_MESH_SIZE;
    if(type & OdysseyModelNodeType.Dangly) size += DANGLY_SIZE;
    if(type & OdysseyModelNodeType.AABB) size += AABB_SIZE;
    if(type & OdysseyModelNodeType.Saber) size += SABER_SIZE;
    return size;
  }

  private writeNode(node: OdysseyModelNode, rootAt: number, parentAt: number, animation: boolean, counter: { count: number }): number {
    const { buf } = this;
    counter.count++;
    // A clip's node holds only keys, unless it is an animated mesh.
    const clipMesh = animation ? (node as OdysseyModelAnimationNode).animMesh : undefined;
    const type = !animation ? (node.nodeType ?? node.type)
      : clipMesh ? OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Anim
      : OdysseyModelNodeType.Header;
    const at = buf.alloc(MDL_NODE_HEADER_SIZE + this.subheaderSize(type));
    if(!animation) this.written.set(node, at);
    buf.u16(at + 0x00, type);
    // A model read from text has no numbers, nor its clips name indices. A
    // clip's node finds the part it moves by number, so both take the name's.
    const nameIndex = node.nameIndex ?? Math.max(0, this.names.indexOf(node.name));
    const moved = animation ? this.model.nodes?.get(node.name) : undefined;
    buf.u16(at + 0x02, node.nodeNumber ?? moved?.nodeNumber ?? nameIndex);
    buf.u16(at + 0x04, nameIndex);
    buf.u16(at + 0x06, node.padding ?? 0);
    buf.u32(at + 0x08, rootAt);
    buf.u32(at + 0x0c, parentAt);
    buf.f32(at + 0x10, node.position.x);
    buf.f32(at + 0x14, node.position.y);
    buf.f32(at + 0x18, node.position.z);
    buf.f32(at + 0x1c, node.quaternion.w);
    buf.f32(at + 0x20, node.quaternion.x);
    buf.f32(at + 0x24, node.quaternion.y);
    buf.f32(at + 0x28, node.quaternion.z);

    this.writeSubheaders(clipMesh ?? node, type, at + MDL_NODE_HEADER_SIZE);

    const children = node.children ?? [];
    const childrenAt = buf.alloc(children.length * 4);
    buf.array(at + 0x2c, childrenAt, children.length, children.length, true);
    children.forEach((child, i) => buf.u32(childrenAt + i * 4, this.writeNode(child, rootAt, at, animation, counter)));

    this.writeControllers(node, at, animation, parentAt !== 0);
    return at;
  }

  private writeSubheaders(node: OdysseyModelNode, type: number, at: number){
    let s = at;
    if(type & OdysseyModelNodeType.Light){ this.writeLight(node as OdysseyModelNodeLight, s); s += LIGHT_SIZE; }
    if(type & OdysseyModelNodeType.Emitter){ this.writeEmitter(node as OdysseyModelNodeEmitter, s); s += EMITTER_SIZE; }
    if(type & OdysseyModelNodeType.Reference){ this.writeReference(node as OdysseyModelNodeReference, s); s += REFERENCE_SIZE; }
    if(!(type & OdysseyModelNodeType.Mesh)) return;
    const mesh = node as OdysseyModelNodeMesh;
    const meshAt = s;
    this.writeMeshHeader(mesh, meshAt);
    s += this.meshSize;
    if(type & OdysseyModelNodeType.Skin){ this.writeSkin(mesh as OdysseyModelNodeSkin, s); s += SKIN_SIZE; }
    if(type & OdysseyModelNodeType.Anim){ this.writeAnimMesh(mesh as OdysseyModelNodeAnimMesh, s); s += ANIM_MESH_SIZE; }
    if(type & OdysseyModelNodeType.Dangly){ this.writeDangly(mesh as OdysseyModelNodeDangly, s); s += DANGLY_SIZE; }
    if(type & OdysseyModelNodeType.AABB){ this.writeAABB(mesh as OdysseyModelNodeAABB, s); s += AABB_SIZE; }
    if(type & OdysseyModelNodeType.Saber){ this.writeSaber(mesh as OdysseyModelNodeSaber, s); s += SABER_SIZE; }
    this.writeMeshArrays(mesh, meshAt);
  }

  private writeLight(light: OdysseyModelNodeLight, at: number){
    const { buf } = this;
    buf.f32(at, light.flare?.radius ?? 0);
    buf.u32(at + 64, light.lightPriority ?? 0);
    buf.u32(at + 68, light.ambientFlag ?? 0);
    buf.u32(at + 72, light.dynamicFlag ?? 0);
    buf.u32(at + 76, light.affectDynamicFlag ?? 0);
    buf.u32(at + 80, light.shadowFlag ?? 0);
    buf.u32(at + 84, light.generateFlareFlag ?? 0);
    buf.u32(at + 88, light.fadingLightFlag ?? 0);

    const unknown = light.unknownArray ?? [];
    const unknownAt = buf.alloc(unknown.length * 4);
    unknown.forEach((v, i) => buf.u32(unknownAt + i * 4, v));
    buf.array(at + 4, unknownAt, unknown.length);

    const textures = light.flare?.textures ?? [];
    const texturesAt = buf.alloc(textures.length * 4);
    buf.array(at + 52, texturesAt, textures.length);
    textures.forEach((t, i) => buf.u32(texturesAt + i * 4, buf.string(asWritten(t, light.flare.written?.[i]))));

    const sizes = light.flare?.sizes ?? [];
    const sizesAt = buf.alloc(sizes.length * 4);
    sizes.forEach((v, i) => buf.f32(sizesAt + i * 4, v));
    buf.array(at + 16, sizesAt, sizes.length);

    const positions = light.flare?.positions ?? [];
    const positionsAt = buf.alloc(positions.length * 4);
    positions.forEach((v, i) => buf.f32(positionsAt + i * 4, v));
    buf.array(at + 28, positionsAt, positions.length);

    const shifts = light.flare?.colorShifts ?? [];
    const shiftsAt = buf.alloc(shifts.length * 12);
    shifts.forEach((c, i) => {
      buf.f32(shiftsAt + i * 12, c.r);
      buf.f32(shiftsAt + i * 12 + 4, c.g);
      buf.f32(shiftsAt + i * 12 + 8, c.b);
    });
    buf.array(at + 40, shiftsAt, shifts.length);
  }

  private writeEmitter(e: OdysseyModelNodeEmitter, at: number){
    const { buf } = this;
    buf.f32(at + 0, e.deadSpace);
    buf.f32(at + 4, e.blastRadius);
    buf.f32(at + 8, e.blastLength);
    buf.u32(at + 12, e.branchCount ?? 0);
    buf.u32(at + 16, e.controlPTSmoothing ?? 0);
    buf.u32(at + 20, e.gridX ?? 0);
    buf.u32(at + 24, e.gridY ?? 0);
    buf.u32(at + 28, e.spaceType ?? 0);
    buf.chars(at + 32, e.updateMode, 32);
    buf.chars(at + 64, e.renderMode, 32);
    buf.chars(at + 96, e.blendMode, 32);
    buf.chars(at + 128, writtenName(e, 'textureResRef'), 32);
    buf.chars(at + 160, writtenName(e, 'chunkResRef'), 16);
    buf.u32(at + 176, e.twoSidedTex ?? 0);
    buf.u32(at + 180, e.loop ?? 0);
    buf.u16(at + 184, e.renderOrder ?? 0);
    buf.u8(at + 186, e.frameBlending ?? 0);
    buf.chars(at + 187, writtenName(e, 'depthTextureName'), 32);
    buf.u8(at + 219, e.depthTexturePadding ?? 0);
    buf.u32(at + 220, e.nFlags ?? 0);
  }

  private writeReference(r: OdysseyModelNodeReference, at: number){
    this.buf.chars(at, writtenName(r, 'modelName'), 32);
    this.buf.i32(at + 32, r.reattachable ?? 0);
  }

  private writeMeshHeader(mesh: OdysseyModelNodeMesh, m: number){
    const { buf } = this;
    buf.u32(m + 0, mesh.functionPointer0);
    buf.u32(m + 4, mesh.functionPointer1);
    buf.f32(m + 20, mesh.boundingBox?.min.x);
    buf.f32(m + 24, mesh.boundingBox?.min.y);
    buf.f32(m + 28, mesh.boundingBox?.min.z);
    buf.f32(m + 32, mesh.boundingBox?.max.x);
    buf.f32(m + 36, mesh.boundingBox?.max.y);
    buf.f32(m + 40, mesh.boundingBox?.max.z);
    buf.f32(m + 44, mesh.radius);
    buf.f32(m + 48, mesh.average?.x);
    buf.f32(m + 52, mesh.average?.y);
    buf.f32(m + 56, mesh.average?.z);
    buf.f32(m + 60, mesh.diffuse?.r);
    buf.f32(m + 64, mesh.diffuse?.g);
    buf.f32(m + 68, mesh.diffuse?.b);
    buf.f32(m + 72, mesh.ambient?.r);
    buf.f32(m + 76, mesh.ambient?.g);
    buf.f32(m + 80, mesh.ambient?.b);
    buf.u32(m + 84, mesh.transparencyHint ? (mesh.transparencyHintValue || 1) : 0);
    // The games' own meshes say "NULL" for no first texture, and leave the others empty.
    buf.chars(m + 88, writtenName(mesh, 'textureMap1') || 'NULL', 32);
    buf.chars(m + 120, writtenName(mesh, 'textureMap2'), 32);
    buf.chars(m + 152, writtenName(mesh, 'textureMap3'), 12);
    buf.chars(m + 164, writtenName(mesh, 'textureMap4'), 12);
    this.writeArrayDef(m + 212, mesh.InvertedCountArrayDefDuplicate);
    for(let i = 0; i < 8; i++) buf.u8(m + 224 + i, mesh.saberBytes?.[i] ?? 0);
    buf.u32(m + 232, mesh.nAnimateUV ? 1 : 0);
    buf.f32(m + 236, mesh.fUVDirectionX);
    buf.f32(m + 240, mesh.fUVDirectionY);
    buf.f32(m + 244, mesh.fUVJitter);
    buf.f32(m + 248, mesh.fUVJitterSpeed);
    buf.u32(m + 252, mesh.MDXDataSize ?? 0);
    buf.u32(m + 256, mesh.MDXDataBitmap ?? 0);
    buf.u32(m + 260, mesh.MDXVertexOffset ?? 0);
    buf.u32(m + 264, mesh.MDXVertexNormalsOffset ?? 0);
    buf.i32(m + 268, mesh.MDXVertexColorsOffset ?? -1);
    buf.i32(m + 272, mesh.MDXUVOffset1 ?? -1);
    buf.i32(m + 276, mesh.MDXUVOffset2 ?? -1);
    buf.i32(m + 280, mesh.MDXUVOffset3 ?? -1);
    buf.i32(m + 284, mesh.MDXUVOffset4 ?? -1);
    buf.i32(m + 288, mesh.offsetToMdxTangent1 ?? -1);
    buf.i32(m + 292, mesh.offsetToMdxTangent2 ?? -1);
    buf.i32(m + 296, mesh.offsetToMdxTangent3 ?? -1);
    buf.i32(m + 300, mesh.offsetToMdxTangent4 ?? -1);
    buf.u16(m + 304, mesh.verticesCount ?? 0);
    buf.u16(m + 306, mesh.textureCount ?? 0);
    buf.u8(m + 308, mesh.hasLightmap ? 1 : 0);
    buf.u8(m + 309, mesh.rotateTexture ? 1 : 0);
    buf.u8(m + 310, mesh.backgroundGeometry ? 1 : 0);
    buf.u8(m + 311, mesh.flagShadow ? 1 : 0);
    buf.u8(m + 312, mesh.beaming ? 1 : 0);
    buf.u8(m + 313, mesh.flagRender ? 1 : 0);
    let t = m + 314;
    if(this.k2){
      buf.u8(t, mesh.dirtEnabled ?? 0);
      buf.u8(t + 1, mesh.tslPadding1 ?? 0);
      buf.u16(t + 2, mesh.dirtTexture ?? 0);
      buf.u16(t + 4, mesh.dirtCoordSpace ?? 0);
      buf.u8(t + 6, mesh.hideInHolograms ?? 0);
      buf.u8(t + 7, mesh.tslPadding2 ?? 0);
      t += 8;
    }
    buf.u16(t, mesh._unknown2 ?? 0);
    buf.f32(t + 2, mesh._totalArea);
    buf.u32(t + 6, mesh._unknown4 ?? 0);
    buf.u32(t + 10, mesh.MDXNodeDataOffset ?? 0);
  }

  /** Faces, then the index count, the vertex copy, the index offset, the inverted counter and the indices. */
  private writeMeshArrays(mesh: OdysseyModelNodeMesh, m: number){
    const { buf } = this;
    const faceCount = mesh.faceCount | 0;
    const facesAt = buf.alloc(faceCount * FACE_SIZE);
    for(let i = 0; i < faceCount; i++){
      const f = facesAt + i * FACE_SIZE;
      buf.f32(f + 0, mesh.faceNormals[i * 3]);
      buf.f32(f + 4, mesh.faceNormals[i * 3 + 1]);
      buf.f32(f + 8, mesh.faceNormals[i * 3 + 2]);
      buf.f32(f + 12, mesh.faceDistances[i]);
      buf.u32(f + 16, mesh.faceMaterialIndices[i]);
      buf.i16(f + 20, mesh.faceAdjacent[i * 3]);
      buf.i16(f + 22, mesh.faceAdjacent[i * 3 + 1]);
      buf.i16(f + 24, mesh.faceAdjacent[i * 3 + 2]);
      buf.u16(f + 26, mesh.faceIndices[i * 3]);
      buf.u16(f + 28, mesh.faceIndices[i * 3 + 1]);
      buf.u16(f + 30, mesh.faceIndices[i * 3 + 2]);
    }
    buf.array(m + 8, facesAt, faceCount, this.allocated(mesh.faceArrayDefinition, faceCount));

    // A saber keeps only its faces and vertex copy; its index lists are left
    // empty but still point where they would have been.
    const saber = !!(mesh.nodeType & OdysseyModelNodeType.Saber);
    const lists = faceCount && !saber ? 1 : 0;
    const countsAt = buf.alloc(lists * 4);
    if(lists) buf.u32(countsAt, faceCount * 3);
    buf.array(m + 176, countsAt, lists, this.allocated(mesh.indexCountArrayDef, lists), true);

    const vertexCount = mesh.verticesCount | 0;
    const vertices = mesh.vertices ?? [];
    const coordsAt = buf.alloc(vertexCount * 12);
    for(let i = 0; i < vertexCount * 3; i++) buf.f32(coordsAt + i * 4, vertices[i] ?? 0);
    buf.u32(m + this.meshSize - 4, vertexCount ? coordsAt : 0);

    const offsetsAt = buf.alloc(lists * 4);
    buf.array(m + 188, offsetsAt, lists, this.allocated(mesh.vertexLocArrayDef, lists), saber);

    const invAt = buf.alloc(lists * 4);
    if(lists) buf.u32(invAt, mesh.meshInvertedCounter ?? 0);
    buf.array(m + 200, invAt, lists, this.allocated(mesh.InvertedCountArrayDef, lists), saber);

    if(lists){
      const indicesAt = buf.alloc(faceCount * 3 * 2);
      for(let i = 0; i < faceCount * 3; i++) buf.u16(indicesAt + i * 2, mesh.faceIndices[i]);
      buf.u32(offsetsAt, indicesAt);
    }
  }

  /** The room an array was made for: the file's, when it held the same count. */
  private allocated(def: IOdysseyArrayDefinition | undefined, count: number): number {
    return def && def.count === count ? def.count2 : count;
  }

  private writeSkin(skin: OdysseyModelNodeSkin, at: number){
    const { buf } = this;
    this.writeArrayDef(at, skin.weights_def);
    buf.u32(at + 12, skin.MDXBoneWeightOffset ?? 0);
    buf.u32(at + 16, skin.MDXBoneIndexOffset ?? 0);
    for(let i = 0; i < 17; i++) buf.u16(at + 64 + i * 2, skin.bone_parts?.[i] ?? 0);
    buf.u16(at + 98, skin.bonePartsPadding ?? 0);

    const map = skin.bone_mapping ?? [];
    const mapAt = buf.alloc(map.length * 4);
    map.forEach((v, i) => buf.f32(mapAt + i * 4, v));
    buf.u32(at + 20, map.length ? mapAt : 0);
    buf.u32(at + 24, map.length);

    const quats = skin.bone_quaternions ?? [];
    const quatsAt = buf.alloc(quats.length * 16);
    quats.forEach((q, i) => {
      buf.f32(quatsAt + i * 16, q.w);
      buf.f32(quatsAt + i * 16 + 4, q.x);
      buf.f32(quatsAt + i * 16 + 8, q.y);
      buf.f32(quatsAt + i * 16 + 12, q.z);
    });
    buf.array(at + 28, quatsAt, quats.length, this.allocated(skin.boneQuaternionDefinition, quats.length));

    const positions = skin.bone_translations ?? [];
    const positionsAt = buf.alloc(positions.length * 12);
    positions.forEach((p, i) => {
      buf.f32(positionsAt + i * 12, p.x);
      buf.f32(positionsAt + i * 12 + 4, p.y);
      buf.f32(positionsAt + i * 12 + 8, p.z);
    });
    buf.array(at + 40, positionsAt, positions.length, this.allocated(skin.bonePositionDefinition, positions.length));

    const constants = skin.bone_constants ?? [];
    const constantsAt = buf.alloc(constants.length * 4);
    constants.forEach((v, i) => buf.u32(constantsAt + i * 4, v));
    buf.array(at + 52, constantsAt, constants.length, this.allocated(skin.boneConstantsDefinition, constants.length));
  }

  private writeAnimMesh(mesh: OdysseyModelNodeAnimMesh, at: number){
    const { buf } = this;
    buf.f32(at, mesh.samplePeriod ?? 0);
    const writeVec3s = (list: [number, number, number][], defAt: number, def: IOdysseyArrayDefinition | undefined) => {
      const listAt = buf.alloc(list.length * 12);
      list.forEach((v, i) => { buf.f32(listAt + i * 12, v[0]); buf.f32(listAt + i * 12 + 4, v[1]); buf.f32(listAt + i * 12 + 8, v[2]); });
      buf.array(defAt, listAt, list.length, this.allocated(def, list.length));
    };
    const writeFloats = (values: Float32Array) => {
      const valuesAt = buf.alloc(values.length * 4);
      for(let i = 0; i < values.length; i++) buf.f32(valuesAt + i * 4, values[i]);
      return valuesAt;
    };
    writeVec3s(mesh.animVerts, at + 4, mesh.animVertsArrayDefinition);
    writeVec3s(mesh.animTVerts, at + 16, mesh.animTVertsArrayDefinition);
    const normals = mesh.animNormals.length / 3;
    buf.array(at + 28, writeFloats(mesh.animNormals), normals, this.allocated(mesh.animNormalsArrayDefinition, normals));
    buf.u32(at + 40, mesh.positionFrames ? writeFloats(mesh.positionTracks) : 0);
    buf.u32(at + 44, mesh.uvFrames ? writeFloats(mesh.uvTracks) : 0);
    buf.u32(at + 48, mesh.positionFrames);
    buf.u32(at + 52, mesh.uvFrames);
  }

  private writeDangly(dangly: OdysseyModelNodeDangly, at: number){
    const { buf } = this;
    const constraints = dangly.constraints ?? new Float32Array(0);
    const constraintsAt = buf.alloc(constraints.length * 4);
    constraints.forEach((v, i) => buf.f32(constraintsAt + i * 4, v));
    buf.array(at, constraintsAt, constraints.length, this.allocated(dangly.contraintArrayDefinition, constraints.length));
    buf.f32(at + 12, dangly.danglyDisplacement);
    buf.f32(at + 16, dangly.danglyTightness);
    buf.f32(at + 20, dangly.danglyPeriod);
    const vec4 = dangly.danglyVec4 ?? [];
    const count = vec4.length / 4;
    const vertsAt = buf.alloc(count * 12);
    for(let i = 0; i < count; i++){
      buf.f32(vertsAt + i * 12, vec4[i * 4]);
      buf.f32(vertsAt + i * 12 + 4, vec4[i * 4 + 1]);
      buf.f32(vertsAt + i * 12 + 8, vec4[i * 4 + 2]);
    }
    buf.u32(at + 24, count ? vertsAt : 0);
  }

  private writeAABB(aabb: OdysseyModelNodeAABB, at: number){
    const write = (node: IOdysseyModelAABBNode | undefined): number => {
      if(!node) return 0;
      const { buf } = this;
      const n = buf.alloc(AABB_TREE_NODE_SIZE);
      buf.f32(n + 0, node.box.min.x);
      buf.f32(n + 4, node.box.min.y);
      buf.f32(n + 8, node.box.min.z);
      buf.f32(n + 12, node.box.max.x);
      buf.f32(n + 16, node.box.max.y);
      buf.f32(n + 20, node.box.max.z);
      buf.i32(n + 32, node.faceIdx);
      buf.i32(n + 36, node.mostSignificantPlane);
      buf.i32(n + 24, node.leftNode ? write(node.leftNode) : Math.min(node.leftNodeOffset, 0));
      buf.i32(n + 28, node.rightNode ? write(node.rightNode) : Math.min(node.rightNodeOffset, 0));
      return n;
    };
    this.buf.u32(at, write(aabb.rootAABBNode));
  }

  private writeSaber(saber: OdysseyModelNodeSaber, at: number){
    const { buf } = this;
    const count = saber.verticesCount | 0;
    const verts = saber.vertices ?? [];
    const normals = saber.normals ?? [];
    const uvs = saber.tvectors?.[0] ?? [];
    const vertsAt = buf.alloc(count * 12);
    for(let i = 0; i < count * 3; i++) buf.f32(vertsAt + i * 4, verts[i] ?? 0);
    const normalsAt = buf.alloc(count * 12);
    for(let i = 0; i < count * 3; i++) buf.f32(normalsAt + i * 4, normals[i] ?? 0);
    const uvsAt = buf.alloc(count * 8);
    for(let i = 0; i < count * 2; i++) buf.f32(uvsAt + i * 4, uvs[i] ?? 0);
    buf.u32(at, count ? vertsAt : 0);
    buf.u32(at + 4, count ? uvsAt : 0);
    buf.u32(at + 8, count ? normalsAt : 0);
    buf.u32(at + 12, saber.invCount1 ?? 0);
    buf.u32(at + 16, saber.invCount2 ?? 0);
  }

  /**
   * A node's controller keys and data. Controllers whose frames still match
   * what was read keep their rows word for word (and, when none changed, the
   * data array keeps its layout); edited, added or removed controllers are
   * written from their frames.
   *
   * Every geometry node below the root carries a one-row position key and
   * then an orientation key; a node that didn't come from a binary file and
   * lacks them gets them from its own position and orientation.
   */
  private writeControllers(node: OdysseyModelNode, at: number, animation: boolean, belowRoot: boolean){
    const { buf } = this;
    const source = node.controllerSource;
    const entries: ControllerEntry[] = [];
    const seen = new Set<OdysseyController>();
    let unchanged = !!source;

    const keys = source?.keys ?? [];
    keys.forEach((key, i) => {
      if(!key.controller){ entries.push({ raw: key }); return; }
      const now = node.controllers.get(key.type as OdysseyModelControllerType);
      // A type the node holds twice: only the last reaches the map, the others stay as read.
      if(now && now !== key.controller && keys.some((other, j) => j > i && other.controller === now)){
        entries.push({ raw: key });
        return;
      }
      if(!now){ unchanged = false; return; }
      seen.add(now);
      if(now === key.controller && this.framesMatch(key, node.nodeType)){
        entries.push({ raw: key });
      }else{
        unchanged = false;
        entries.push({ encode: now, like: key });
      }
    });
    for(const controller of node.controllers.values()){
      if(seen.has(controller)) continue;
      unchanged = false;
      entries.push({ encode: controller });
    }
    if(!animation && belowRoot && !source){
      const q = node.quaternion;
      const rest: ControllerEntry[] = [];
      if(!node.controllers.has(OdysseyModelControllerType.Position)){
        rest.push({ rest: { type: OdysseyModelControllerType.Position, columns: 3, values: [node.position.x, node.position.y, node.position.z] } });
      }
      if(!node.controllers.has(OdysseyModelControllerType.Orientation)){
        rest.push({ rest: { type: OdysseyModelControllerType.Orientation, columns: 4, values: [q.x, q.y, q.z, q.w] } });
      }
      entries.unshift(...rest);
    }

    const keysAt = buf.alloc(entries.length * CONTROLLER_KEY_SIZE);
    buf.array(at + 0x38, keysAt, entries.length);

    if(unchanged && source){
      const dataAt = buf.alloc(source.data.length * 4);
      source.data.forEach((w, i) => buf.u32(dataAt + i * 4, w));
      buf.array(at + 0x44, dataAt, source.data.length);
      source.keys.forEach((key, i) => this.writeKey(keysAt + i * CONTROLLER_KEY_SIZE, key.type, key.supermodelLink, key.frameCount, key.timeKeyIndex, key.dataValueIndex, key.columnCount, key.keyPadding));
      return;
    }

    const words: number[] = [];
    const word = new DataView(new ArrayBuffer(4));
    const floatBits = (v: number) => { word.setFloat32(0, v ?? 0, true); return word.getUint32(0, true); };
    entries.forEach((entry, i) => {
      const k = keysAt + i * CONTROLLER_KEY_SIZE;
      if('raw' in entry){
        const key = entry.raw;
        const timeAt = words.length;
        key.times.forEach((w) => words.push(w));
        const valueAt = words.length;
        key.values.forEach((w) => words.push(w));
        this.writeKey(k, key.type, key.supermodelLink, key.frameCount, timeAt, valueAt, key.columnCount, key.keyPadding);
        return;
      }
      if('rest' in entry){
        const timeAt = words.length;
        words.push(floatBits(0));
        const valueAt = words.length;
        entry.rest.values.forEach((v) => words.push(floatBits(v)));
        this.writeKey(k, entry.rest.type, -1, 1, timeAt, valueAt, entry.rest.columns);
        return;
      }
      const encoded = this.encodeController(entry.encode, entry.like);
      const timeAt = words.length;
      entry.encode.data.forEach((frame) => words.push(floatBits(frame.time)));
      const valueAt = words.length;
      encoded.values.forEach((v) => words.push(encoded.packed ? v >>> 0 : floatBits(v)));
      this.writeKey(k, entry.encode.type, entry.like?.supermodelLink ?? (animation ? ANIMATED_KEY_MARKERS[entry.encode.type] : undefined) ?? -1, entry.encode.data.length, timeAt, valueAt, encoded.columnCount, entry.like?.keyPadding);
    });
    const dataAt = buf.alloc(words.length * 4);
    words.forEach((w, i) => buf.u32(dataAt + i * 4, w));
    buf.array(at + 0x44, dataAt, words.length);
  }

  private writeKey(at: number, type: number, supermodelLink: number, frames: number, timeAt: number, valueAt: number, columns: number, padding: number[] = [0, 0, 0]){
    const { buf } = this;
    buf.i32(at, type);
    buf.i16(at + 4, supermodelLink);
    buf.u16(at + 6, frames);
    buf.u16(at + 8, timeAt);
    buf.u16(at + 10, valueAt);
    buf.u8(at + 12, columns);
    for(let i = 0; i < 3; i++) buf.u8(at + 13 + i, padding[i] ?? 0);
  }

  /** Whether a controller's frames are still the ones its rows decode to. */
  private framesMatch(key: OdysseyControllerSource, nodeType: number): boolean {
    return sameFrames(this.decodeKey(key, nodeType), key.controller?.data ?? []);
  }

  /** The frames a controller's rows decode to. */
  private decodeKey(key: OdysseyControllerSource, nodeType: number): IOdysseyControllerFrameGeneric[] {
    const words = new Uint32Array(key.times.length + key.values.length);
    words.set(key.times, 0);
    words.set(key.values, key.times.length);
    const decoded = {
      type: key.type,
      supermodelLink: key.supermodelLink,
      nodeType,
      frameCount: key.frameCount,
      timeKeyIndex: 0,
      dataValueIndex: key.times.length,
      columnCount: key.columnCount,
      data: [] as IOdysseyControllerFrameGeneric[],
    };
    OdysseyModelControllerDecoder.decodeFrames(decoded, nodeType, new Float32Array(words.buffer), words);
    return decoded.data;
  }

  /** A controller's value rows from its frames, and the column count that describes them. */
  private encodeController(controller: OdysseyController, like?: OdysseyControllerSource): { columnCount: number; values: number[]; packed: boolean } {
    const frames = controller.data ?? [];
    const values: number[] = [];
    if(controller.type === OdysseyModelControllerType.Orientation){
      if(like?.columnCount === 2){
        // A turn has more than one packed form, so keys that weren't changed keep theirs.
        const packedAs = new Map<string, number>();
        this.decodeKey(like, 0).forEach((f: any, i) => packedAs.set(`${f.x} ${f.y} ${f.z} ${f.w}`, like.values[i]));
        frames.forEach((f: any) => values.push(packedAs.get(`${f.x} ${f.y} ${f.z} ${f.w}`) ?? packQuaternion([f.x, f.y, f.z, f.w])));
        return { columnCount: 2, values, packed: true };
      }
      frames.forEach((f: any) => values.push(f.x, f.y, f.z, f.w));
      return { columnCount: 4, values, packed: false };
    }
    // The track says how wide its keys are: a key added to it can carry fields of every kind.
    const held = like?.columnCount ?? (controller as { columnCount?: number }).columnCount ?? 0;
    const sample = frames.find((f: any) => f.value === undefined) ?? frames[0] as any;
    const vector = (held & 15) >= 3 || controller.type === OdysseyModelControllerType.Position
      || (!(held & 15) && !!sample && sample.value === undefined && sample.x !== undefined);
    if(vector && (held & 16 || frames.some((f: any) => f.isBezier))){
      const still = { x: 0, y: 0, z: 0 };
      frames.forEach((f: any) => {
        // What was edited is the key's own value; `a` is as it was read. Handles are relative to it.
        const a = f.x !== undefined ? f : f.a, b = f.b ?? still, c = f.c ?? still;
        values.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      });
      return { columnCount: 0x13, values, packed: false };
    }
    if(vector){
      frames.forEach((f: any) => values.push(f.x, f.y, f.z));
      return { columnCount: 3, values, packed: false };
    }
    frames.forEach((f: any) => values.push(f.value));
    return { columnCount: 1, values, packed: false };
  }
}

