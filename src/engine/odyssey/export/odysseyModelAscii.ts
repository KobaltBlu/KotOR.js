import { Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { unpackTracks } from "@engine/odyssey/animMeshTracks";
import { OdysseyModelNodeDangly } from "@engine/odyssey/OdysseyModelNodeDangly";
import { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelNodeReference } from "@engine/odyssey/OdysseyModelNodeReference";
import { OdysseyModelNodeSaber } from "@engine/odyssey/OdysseyModelNodeSaber";
import { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { IOdysseyModelAABBNode } from "@engine/interface/odyssey/IOdysseyModelAABBNode";
import { OdysseyModelEmitterFlag } from "@core/enums/odyssey/OdysseyModelEmitterFlag";
import {
  classificationToAscii,
  controllerTypeToAscii,
  prepareFloat,
  quaternionToAxisAngleFromXYZW,
} from "./odysseyModelAsciiValues";
import { asWritten, writtenName } from "@engine/odyssey/writtenNames";

export {
  classificationToAscii,
  controllerTypeToAscii,
  prepareFloat,
  quaternionToAxisAngleFromXYZW,
  roundDec,
  truncateDec,
} from "./odysseyModelAsciiValues";

const NL = "\r\n";

export function quaternionToAxisAngle(qin: Quaternion): { ax: number; ay: number; az: number; angle: number } {
  const q = qin.clone().normalize();
  return quaternionToAxisAngleFromXYZW(q.x, q.y, q.z, q.w);
}

export interface ExportOdysseyModelAsciiOptions {
  includeAnimations?: boolean;
  /** If false, export full bezier blocks when present. */
  bezierToLinear?: boolean;
}

function collectCompressedQuaternionUsage(model: OdysseyModel): boolean {
  const checkNode = (node: OdysseyModelNode) => {
    for (const [, c] of node.controllers) {
      const ctrl = c as OdysseyController & { type: OdysseyModelControllerType; columnCount?: number };
      if (ctrl.type === OdysseyModelControllerType.Orientation && ctrl.columnCount === 2) return true;
    }
    for (const ch of node.children) {
      if (checkNode(ch)) return true;
    }
    return false;
  };
  if (model.rootNode && checkNode(model.rootNode)) return true;
  for (const anim of model.animations) {
    for (const n of anim.nodes) {
      for (const [, c] of n.controllers) {
        const ctrl = c as OdysseyController & { type: OdysseyModelControllerType; columnCount?: number };
        if (ctrl.type === OdysseyModelControllerType.Orientation && ctrl.columnCount === 2) return true;
      }
    }
  }
  return false;
}

function recursiveAabbAscii(node: IOdysseyModelAABBNode, indent: string): string {
  const min = node.box.min;
  const max = node.box.max;
  let s =
    NL +
    indent +
    prepareFloat(min.x) +
    " " +
    prepareFloat(min.y) +
    " " +
    prepareFloat(min.z) +
    " " +
    prepareFloat(max.x) +
    " " +
    prepareFloat(max.y) +
    " " +
    prepareFloat(max.z) +
    " " +
    node.faceIdx;
  // The split flags of a node that has children.
  if (node.faceIdx < 0) s += " " + (node.mostSignificantPlane | 0);
  if (node.leftNodeOffset > 0 && node.leftNode) s += recursiveAabbAscii(node.leftNode, indent);
  if (node.rightNodeOffset > 0 && node.rightNode) s += recursiveAabbAscii(node.rightNode, indent);
  return s;
}

function emitMeshAscii(mesh: OdysseyModelNodeMesh, model: OdysseyModel, nl: string): string {
  let s = "";
  s += nl + "  diffuse " + prepareFloat(mesh.diffuse.r) + " " + prepareFloat(mesh.diffuse.g) + " " + prepareFloat(mesh.diffuse.b);
  s += nl + "  ambient " + prepareFloat(mesh.ambient.r) + " " + prepareFloat(mesh.ambient.g) + " " + prepareFloat(mesh.ambient.b);
  s += nl + "  transparencyhint " + (mesh.transparencyHintValue ?? (mesh.transparencyHint ? 1 : 0));
  s += nl + "  animateuv " + (mesh.nAnimateUV ? 1 : 0);
  if (!mesh.nAnimateUV) {
    s += nl + "  uvdirectionx 0.0";
    s += nl + "  uvdirectiony 0.0";
    s += nl + "  uvjitter 0.0";
    s += nl + "  uvjitterspeed 0.0";
  } else {
    s += nl + "  uvdirectionx " + prepareFloat(mesh.fUVDirectionX);
    s += nl + "  uvdirectiony " + prepareFloat(mesh.fUVDirectionY);
    s += nl + "  uvjitter " + prepareFloat(mesh.fUVJitter);
    s += nl + "  uvjitterspeed " + prepareFloat(mesh.fUVJitterSpeed);
  }
  s += nl + "  lightmapped " + (mesh.hasLightmap ? 1 : 0);
  s += nl + "  rotatetexture " + (mesh.rotateTexture ? 1 : 0);
  s += nl + "  m_bIsBackgroundGeometry " + (mesh.backgroundGeometry ? 1 : 0);
  s += nl + "  shadow " + (mesh.flagShadow ? 1 : 0);
  s += nl + "  beaming " + (mesh.beaming ? 1 : 0);
  s += nl + "  render " + (mesh.flagRender ? 1 : 0);
  s += nl + "  dirt_enabled " + (mesh.dirtEnabled ?? 0);
  s += nl + "  dirt_texture " + (mesh.dirtTexture ?? 0);
  s += nl + "  dirt_worldspace " + (mesh.dirtCoordSpace ?? 0);
  s += nl + "  hologram_donotdraw " + (mesh.hideInHolograms ?? 0);
  s += nl + "  tangentspace " + (mesh.MDXDataBitmap & OdysseyModelMDXFlag.TANGENT1 ? 1 : 0);
  // A saber writes its own pair of counts further down.
  if (!(mesh instanceof OdysseyModelNodeSaber)) s += nl + "  inv_count " + (mesh.meshInvertedCounter >>> 0);

  // The game reads "bitmap" (or "texture0") as the first texture and
  // "texture1" as the second, the lightmap. It has no names for the last two
  // slots; "texture2" and "texture3" carry them for our own parser and are
  // skipped by the game.
  const [texture1, texture2, texture3, texture4] = (["textureMap1", "textureMap2", "textureMap3", "textureMap4"] as const).map((field) => writtenName(mesh, field));
  if (texture1) s += nl + "  bitmap " + texture1;
  if (texture2) s += nl + "  texture1 " + texture2;
  if (texture3) s += nl + "  texture2 " + texture3;
  if (texture4) s += nl + "  texture3 " + texture4;

  const verts = mesh.vertices;
  const vertFloats = verts.length;
  s += nl + "  verts " + vertFloats / 3;
  for (let i = 0; i < vertFloats; i += 3) {
    s += nl + "    " + prepareFloat(verts[i]) + " " + prepareFloat(verts[i + 1]) + " " + prepareFloat(verts[i + 2]);
  }
  const colors = mesh.colors;
  if (colors?.length >= vertFloats && vertFloats > 0) {
    s += nl + "  colors " + vertFloats / 3;
    for (let i = 0; i < vertFloats; i += 3) {
      s += nl + "    " + prepareFloat(colors[i]) + " " + prepareFloat(colors[i + 1]) + " " + prepareFloat(colors[i + 2]);
    }
  }

  const faceLen = (mesh.faceCount | 0) || mesh.faces.length;
  s += nl + "  faces " + faceLen;
  for (let fi = 0; fi < faceLen; fi++) {
    let a: number;
    let b: number;
    let c: number;
    let sg: number;
    let materialIndex: number;
    if (mesh.faceIndices && mesh.faceCount > 0) {
      a = mesh.faceIndices[fi * 3];
      b = mesh.faceIndices[fi * 3 + 1];
      c = mesh.faceIndices[fi * 3 + 2];
      sg = mesh.faceSmoothingGroups?.[fi] !== undefined ? mesh.faceSmoothingGroups[fi] : 1;
      materialIndex = mesh.faceMaterialIndices[fi];
    } else {
      const f = mesh.faces[fi];
      a = f.a; b = f.b; c = f.c;
      sg = f.smoothingGroup !== undefined ? f.smoothingGroup : 1;
      materialIndex = f.materialIndex;
    }
    s += nl + "    ";
    s += a + " " + b + " " + c + "  " + sg;
    if (mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV1) {
      s += "  " + a + " " + b + " " + c;
    } else {
      s += "  0 0 0";
    }
    s += "  " + materialIndex;
  }

  if (mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV1 && mesh.tvectors[0]?.length) {
    const tv = mesh.tvectors[0];
    s += nl + "  tverts " + mesh.verticesCount;
    for (let i = 0; i < mesh.verticesCount; i++) {
      s += nl + "    " + prepareFloat(tv[i * 2]) + " " + prepareFloat(tv[i * 2 + 1]);
    }
  }
  if (mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV2 && mesh.tvectors[1]?.length) {
    s += nl + "  texindices1 " + faceLen;
    for (let fi = 0; fi < faceLen; fi++) {
      let a: number; let b: number; let c: number;
      if (mesh.faceIndices && mesh.faceCount > 0) {
        a = mesh.faceIndices[fi * 3]; b = mesh.faceIndices[fi * 3 + 1]; c = mesh.faceIndices[fi * 3 + 2];
      } else {
        const f = mesh.faces[fi]; a = f.a; b = f.b; c = f.c;
      }
      s += nl + "    " + a + " " + b + " " + c;
    }
    const tv = mesh.tvectors[1];
    s += nl + "  tverts1 " + mesh.verticesCount;
    for (let i = 0; i < mesh.verticesCount; i++) {
      s += nl + "    " + prepareFloat(tv[i * 2]) + " " + prepareFloat(tv[i * 2 + 1]);
    }
  }
  if (mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV3 && mesh.tvectors[2]?.length) {
    s += nl + "  texindices2 " + faceLen;
    for (let fi = 0; fi < faceLen; fi++) {
      let a: number; let b: number; let c: number;
      if (mesh.faceIndices && mesh.faceCount > 0) {
        a = mesh.faceIndices[fi * 3]; b = mesh.faceIndices[fi * 3 + 1]; c = mesh.faceIndices[fi * 3 + 2];
      } else {
        const f = mesh.faces[fi]; a = f.a; b = f.b; c = f.c;
      }
      s += nl + "    " + a + " " + b + " " + c;
    }
    const tv = mesh.tvectors[2];
    s += nl + "  tverts2 " + mesh.verticesCount;
    for (let i = 0; i < mesh.verticesCount; i++) {
      s += nl + "    " + prepareFloat(tv[i * 2]) + " " + prepareFloat(tv[i * 2 + 1]);
    }
  }
  if (mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV4 && mesh.tvectors[3]?.length) {
    s += nl + "  texindices3 " + faceLen;
    for (let fi = 0; fi < faceLen; fi++) {
      let a: number; let b: number; let c: number;
      if (mesh.faceIndices && mesh.faceCount > 0) {
        a = mesh.faceIndices[fi * 3]; b = mesh.faceIndices[fi * 3 + 1]; c = mesh.faceIndices[fi * 3 + 2];
      } else {
        const f = mesh.faces[fi]; a = f.a; b = f.b; c = f.c;
      }
      s += nl + "    " + a + " " + b + " " + c;
    }
    const tv = mesh.tvectors[3];
    s += nl + "  tverts3 " + mesh.verticesCount;
    for (let i = 0; i < mesh.verticesCount; i++) {
      s += nl + "    " + prepareFloat(tv[i * 2]) + " " + prepareFloat(tv[i * 2 + 1]);
    }
  }

  return s;
}

function emitSkinWeights(skin: OdysseyModelNodeSkin, model: OdysseyModel, nl: string): string {
  const nVerts = skin.verticesCount;
  const walk: OdysseyModelNode[] = [];
  const visit = (node: OdysseyModelNode): void => { walk.push(node); node.children.forEach(visit); };
  if (model.rootNode) visit(model.rootNode);
  let s = nl + "  weights " + nVerts;
  for (let vi = 0; vi < nVerts; vi++) {
    s += nl + "    ";
    let any = false;
    for (let j = 0; j < 4; j++) {
      const w = skin.weights[vi * 4 + j];
      if (w <= 0) continue;
      const slot = Math.round(skin.boneIdx[vi * 4 + j]);
      // A skin counts its bones by a depth-first walk of the tree, which the name list needn't follow.
      const bone = walk[skin.bone_parts[slot]];
      if (!bone) continue;
      s += " " + nodeName(model, bone) + " " + prepareFloat(w);
      any = true;
    }
    if (!any) {
      s += " root 1.0";
    }
  }
  // The bind pose: each bone's inverse rotation (axis-angle) and translation,
  // and the bone constants, one row per model node.
  // These have a row for each node. Text lists nodes by name index, so its tree can put children in another order.
  const listed = walkAsListed(model);
  function rows<T>(values: ArrayLike<T>): T[] {
    return values.length === walk.length && listed.length === walk.length ? listed.map((node) => values[walk.indexOf(node)]) : Array.from(values);
  }
  const quats = rows(skin.bone_quaternions ?? []);
  if (quats.length) {
    s += nl + "  qbone_ref_inv " + quats.length;
    for (const q of quats) {
      const aa = quaternionToAxisAngle(q);
      s += nl + "    " + prepareFloat(aa.ax) + " " + prepareFloat(aa.ay) + " " + prepareFloat(aa.az) + " " + prepareFloat(aa.angle);
    }
  }
  const positions = rows(skin.bone_translations ?? []);
  if (positions.length) {
    s += nl + "  tbone_ref_inv " + positions.length;
    for (const t of positions) s += nl + "    " + prepareFloat(t.x) + " " + prepareFloat(t.y) + " " + prepareFloat(t.z);
  }
  const constants = rows(skin.bone_constants ?? []);
  if (constants.length) {
    s += nl + "  boneconstantindices " + constants.length;
    // Signed, as the game reads them.
    for (const c of constants) s += nl + "    " + (c | 0);
  }
  return s;
}

function emitAnimMesh(mesh: OdysseyModelNodeAnimMesh, nl: string): string {
  let s = nl + "  sampleperiod " + prepareFloat(mesh.samplePeriod ?? 0);
  const rows = (keyword: string, list: [number, number, number][]) => {
    s += nl + "  " + keyword + " " + list.length;
    for (const v of list) s += nl + "    " + prepareFloat(v[0]) + " " + prepareFloat(v[1]) + " " + prepareFloat(v[2]);
  };
  // The authored rows go by the vertices the model was made with. Where the
  // file split those into more, the rows are given for the vertices as they are.
  const authored = (list: [number, number, number][], tracks: Float32Array, frames: number, width: 2 | 3) =>
    !frames || list.length === tracks.length / width ? list : unpackTracks(tracks, frames, width);
  rows("animverts", authored(mesh.animVerts, mesh.positionTracks, mesh.positionFrames, 3));
  rows("animtverts", authored(mesh.animTVerts, mesh.uvTracks, mesh.uvFrames, 2));
  return s;
}

function emitDangly(d: OdysseyModelNodeDangly, nl: string): string {
  let s = "";
  s += nl + "  displacement " + prepareFloat(d.danglyDisplacement);
  s += nl + "  tightness " + prepareFloat(d.danglyTightness);
  s += nl + "  period " + prepareFloat(d.danglyPeriod);
  s += nl + "  constraints " + d.constraints.length;
  for (let i = 0; i < d.constraints.length; i++) {
    s += nl + "    " + prepareFloat(d.constraints[i]);
  }
  return s;
}

function emitEmitter(em: OdysseyModelNodeEmitter, nl: string): string {
  let s = "";
  s += nl + "  deadspace " + prepareFloat(em.deadSpace);
  s += nl + "  blastRadius " + prepareFloat(em.blastRadius);
  s += nl + "  blastLength " + prepareFloat(em.blastLength);
  s += nl + "  numBranches " + em.branchCount;
  s += nl + "  controlptsmoothing " + (em.controlPTSmoothing || 0);
  s += nl + "  xgrid " + em.gridX;
  s += nl + "  ygrid " + em.gridY;
  s += nl + "  spawntype " + em.spaceType;
  s += nl + "  update " + em.updateMode;
  s += nl + "  render " + em.renderMode;
  s += nl + "  blend " + em.blendMode;
  s += nl + "  texture " + writtenName(em, "textureResRef");
  s += nl + "  chunkname " + writtenName(em, "chunkResRef");
  s += nl + "  twosidedtex " + em.twoSidedTex;
  s += nl + "  loop " + em.loop;
  s += nl + "  renderorder " + em.renderOrder;
  s += nl + "  m_bFrameBlending " + em.frameBlending;
  s += nl + "  m_sDepthTextureName " + (writtenName(em, "depthTextureName") || "null");
  const F = OdysseyModelEmitterFlag;
  const nf = em.nFlags;
  s += nl + "  p2p " + (nf & F.P2P ? 1 : 0);
  s += nl + "  p2p_sel " + (nf & F.P2P_SEL ? 1 : 0);
  s += nl + "  affectedByWind " + (nf & F.AFFECTED_WIND ? 1 : 0);
  s += nl + "  m_isTinted " + (nf & F.TINTED ? 1 : 0);
  s += nl + "  bounce " + (nf & F.BOUNCE ? 1 : 0);
  s += nl + "  random " + (nf & F.RANDOM ? 1 : 0);
  s += nl + "  inherit " + (nf & F.INHERIT ? 1 : 0);
  s += nl + "  inheritvel " + (nf & F.INHERIT_VEL ? 1 : 0);
  s += nl + "  inherit_local " + (nf & F.INHERIT_LOCAL ? 1 : 0);
  s += nl + "  splat " + (nf & F.SPLAT ? 1 : 0);
  s += nl + "  inherit_part " + (nf & F.INHERIT_PART ? 1 : 0);
  s += nl + "  depth_texture " + (nf & F.DEPTH_TEXTURE ? 1 : 0);
  s += nl + "  emitterflag13 " + (nf & F.RANDOM_ORDER ? 1 : 0);
  return s;
}

function emitLight(light: OdysseyModelNodeLight, nl: string): string {
  let s = "";
  s += nl + "  lightpriority " + light.lightPriority;
  s += nl + "  ndynamictype " + light.dynamicFlag;
  s += nl + "  ambientonly " + light.ambientFlag;
  s += nl + "  affectdynamic " + light.affectDynamicFlag;
  s += nl + "  shadow " + light.shadowFlag;
  s += nl + "  generateflare " + light.generateFlareFlag;
  s += nl + "  fadinglight " + light.fadingLightFlag;
  s += nl + "  flareradius " + prepareFloat(light.flare.radius);
  s += nl + "  texturenames " + light.flare.textures.length;
  light.flare.textures.forEach((t, i) => { s += nl + "    " + asWritten(t, light.flare.written?.[i]); });
  s += nl + "  flaresizes " + light.flare.sizes.length;
  for (const z of light.flare.sizes) s += nl + "    " + z;
  s += nl + "  flarepositions " + light.flare.positions.length;
  for (const z of light.flare.positions) s += nl + "    " + z;
  s += nl + "  flarecolorshifts " + light.flare.colorShifts.length;
  for (const c of light.flare.colorShifts) {
    s += nl + "    " + prepareFloat(c.r) + " " + prepareFloat(c.g) + " " + prepareFloat(c.b);
  }
  return s;
}

/** A node's name as its file spelled it. */
function nodeName(model: OdysseyModel, node: OdysseyModelNode): string {
  return asWritten(node.name, model.writtenNames?.[node.nameIndex]);
}

function parentNameOrNull(model: OdysseyModel, node: OdysseyModelNode): string {
  if (!node.parent) return "NULL";
  return nodeName(model, node.parent) || "NULL";
}

function emitGeometryControllers(node: OdysseyModelNode, nl: string): string {
  let s = "";
  // A node read from ASCII holds where it rests in its own fields, with no rest keys.
  if (!node.controllers.has(OdysseyModelControllerType.Position)) {
    const p = node.position;
    s += nl + "  position " + prepareFloat(p.x) + " " + prepareFloat(p.y) + " " + prepareFloat(p.z);
  }
  if (!node.controllers.has(OdysseyModelControllerType.Orientation)) {
    const aa = quaternionToAxisAngle(new Quaternion(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w));
    s += nl + "  orientation " + prepareFloat(aa.ax) + " " + prepareFloat(aa.ay) + " " + prepareFloat(aa.az) + " " + prepareFloat(aa.angle);
  }
  for (const [, c] of node.controllers) {
    const ctrl = c as OdysseyController & {
      type: OdysseyModelControllerType;
      columnCount?: number;
      data: IOdysseyControllerFrameGeneric[];
    };
    if (!ctrl.data?.length) continue;
    const name = controllerTypeToAscii(ctrl.type, node.nodeType);
    if (ctrl.type === OdysseyModelControllerType.Orientation) {
      const fr = ctrl.data[0];
      const q = new Quaternion(fr.x, fr.y, fr.z, fr.w);
      const aa = quaternionToAxisAngle(q);
      s += nl + "  " + name + " " + prepareFloat(aa.ax) + " " + prepareFloat(aa.ay) + " " + prepareFloat(aa.az) + " " + prepareFloat(aa.angle);
    } else if (ctrl.type === OdysseyModelControllerType.Position) {
      const fr = ctrl.data[0];
      s += nl + "  " + name + " " + prepareFloat(fr.x) + " " + prepareFloat(fr.y) + " " + prepareFloat(fr.z);
    } else if (ctrl.type === OdysseyModelControllerType.Scale) {
      const fr = ctrl.data[0];
      s += nl + "  " + name + " " + prepareFloat(fr.value as number);
    } else {
      const fr = ctrl.data[0];
      if (fr.value !== undefined && fr.value !== null && typeof fr.value === "number") {
        s += nl + "  " + name + " " + prepareFloat(fr.value);
      } else if (fr.x !== undefined) {
        s += nl + "  " + name + " " + prepareFloat(fr.x) + " " + prepareFloat(fr.y) + " " + prepareFloat(fr.z);
      }
    }
  }
  return s;
}

function nodeHeaderKeyword(node: OdysseyModelNode): string {
  const t = node.nodeType;
  const M = OdysseyModelNodeType.Mesh;
  if ((t & OdysseyModelNodeType.Saber) && (t & M)) return "lightsaber";
  if ((t & OdysseyModelNodeType.Skin) && (t & M)) return "skin";
  if ((t & OdysseyModelNodeType.Dangly) && (t & M)) return "danglymesh";
  if ((t & OdysseyModelNodeType.AABB) && (t & M)) return "aabb";
  if ((t & OdysseyModelNodeType.Anim) && (t & M)) return "animmesh";
  if ((t & M) && (t & OdysseyModelNodeType.Header)) return "trimesh";
  if ((t & OdysseyModelNodeType.Reference) && (t & OdysseyModelNodeType.Header)) return "reference";
  if ((t & OdysseyModelNodeType.Emitter) && (t & OdysseyModelNodeType.Header)) return "emitter";
  if ((t & OdysseyModelNodeType.Light) && (t & OdysseyModelNodeType.Header)) return "light";
  if (t & OdysseyModelNodeType.Header) return "dummy";
  return "dummy";
}

function emitGeometryNode(model: OdysseyModel, node: OdysseyModelNode, nl: string): string {
  let s = "";
  const kw = nodeHeaderKeyword(node);
  s += nl + "node " + kw + " " + nodeName(model, node);
  s += nl + "  parent " + parentNameOrNull(model, node);
  s += emitGeometryControllers(node, nl);
  if (node instanceof OdysseyModelNodeMesh) {
    const mesh = node as OdysseyModelNodeMesh;
    s += emitMeshAscii(mesh, model, nl);
    if (node instanceof OdysseyModelNodeSkin) {
      s += emitSkinWeights(node as OdysseyModelNodeSkin, model, nl);
    }
    if (node instanceof OdysseyModelNodeDangly) {
      s += emitDangly(node as OdysseyModelNodeDangly, nl);
    }
    if (node instanceof OdysseyModelNodeAnimMesh) {
      s += emitAnimMesh(node, nl);
    }
    if (node instanceof OdysseyModelNodeAABB && (node as OdysseyModelNodeAABB).rootAABBNode) {
      const aabbNode = node as OdysseyModelNodeAABB;
      s += nl + "  aabb";
      s += recursiveAabbAscii(aabbNode.rootAABBNode, "    ");
      s += nl + "  roomlinks" + nl + "  endlist";
    }
    if (node instanceof OdysseyModelNodeSaber) {
      const sab = node as OdysseyModelNodeSaber;
      s += nl + "  inv_count " + sab.invCount1 + " " + sab.invCount2;
    }
  }
  if (node instanceof OdysseyModelNodeEmitter) s += emitEmitter(node, nl);
  if (node instanceof OdysseyModelNodeLight) s += emitLight(node, nl);
  if (node instanceof OdysseyModelNodeReference) {
    const ref = node as OdysseyModelNodeReference;
    s += nl + "  refModel " + writtenName(ref, "modelName");
    s += nl + "  reattachable " + ref.reattachable;
  }
  s += nl + "endnode";
  return s;
}

function geometryNodeForName(model: OdysseyModel, name: string): OdysseyModelNode | undefined {
  return model.nodes.get(name);
}

/** The model's nodes by their place in its name list. Nodes can share a name, so the name alone doesn't find them all. */
function geometryNodesByNameIndex(model: OdysseyModel): Map<number, OdysseyModelNode[]> {
  const byIndex = new Map<number, OdysseyModelNode[]>();
  const walk = (node: OdysseyModelNode): void => {
    let index = node.nameIndex;
    if (cleanedName(model.names[index]) !== cleanedName(node.name)) {
      index = model.names.findIndex((name) => cleanedName(name) === cleanedName(node.name));
    }
    const listed = byIndex.get(index);
    if (listed) listed.push(node);
    else byIndex.set(index, [node]);
    for (const child of node.children) walk(child);
  };
  if (model.rootNode) walk(model.rootNode);
  return byIndex;
}

/** The nodes in the order a walk of the tree meets them once the text is read back. */
function walkAsListed(model: OdysseyModel): OdysseyModelNode[] {
  const nodesByIndex = geometryNodesByNameIndex(model);
  const nodes = model.names.flatMap((_, index) => nodesByIndex.get(index) ?? []);
  // A parent is found by name: of several with that name, it is the nearest one above.
  const children = new Map<OdysseyModelNode, OdysseyModelNode[]>(), above = new Map<string, OdysseyModelNode>();
  for (const node of nodes) {
    const name = cleanedName(node.parent?.name);
    const parent = node.parent && (above.get(name) ?? nodes.find((each) => cleanedName(each.name) === name));
    if (parent && parent !== node) children.set(parent, [...(children.get(parent) ?? []), node]);
    above.set(cleanedName(node.name), node);
  }
  const out: OdysseyModelNode[] = [];
  const visit = (node: OdysseyModelNode): void => { out.push(node); children.get(node)?.forEach(visit); };
  if (model.rootNode) visit(model.rootNode);
  return out;
}

function cleanedName(name: string | undefined): string {
  return (name ?? "").replace(/\0[\s\S]*$/g, "").trim().toLowerCase();
}

/** A curved key's two handles, each relative to the key's own value. */
function curveHandles(fr: IOdysseyControllerFrameGeneric): string {
  return [fr.b, fr.c].map((h) => " " + prepareFloat(h?.x ?? 0) + " " + prepareFloat(h?.y ?? 0) + " " + prepareFloat(h?.z ?? 0)).join("");
}

function emitKeyedController(
  ctrl: OdysseyController & {
    type: OdysseyModelControllerType;
    columnCount?: number;
    data: IOdysseyControllerFrameGeneric[];
  },
  geoNode: OdysseyModelNode | undefined,
  nl: string,
  opts: ExportOdysseyModelAsciiOptions,
): string {
  let s = "";
  const posBase = geoNode ? geoNode.position : new Vector3();
  const name = controllerTypeToAscii(ctrl.type, geoNode?.nodeType ?? OdysseyModelNodeType.Header);
  const col = ctrl.columnCount ?? 0;
  const bezierFlag = col > 15;
  const colLow = col & 15;
  s +=
    nl +
    "      " +
    name +
    (bezierFlag && !opts.bezierToLinear ? "bezier" : "") +
    "key";

  if (ctrl.type === OdysseyModelControllerType.Orientation && (col === 2 || col === 4)) {
    for (let r = 0; r < ctrl.data.length; r++) {
      const fr = ctrl.data[r];
      const q = new Quaternion(fr.x, fr.y, fr.z, fr.w);
      const aa = quaternionToAxisAngle(q);
      s += nl + "        " + prepareFloat(fr.time) + " ";
      s += prepareFloat(aa.ax) + " " + prepareFloat(aa.ay) + " " + prepareFloat(aa.az) + " " + prepareFloat(aa.angle);
    }
  } else if (ctrl.type === OdysseyModelControllerType.Position && bezierFlag && !opts.bezierToLinear) {
    for (let r = 0; r < ctrl.data.length; r++) {
      const fr = ctrl.data[r];
      s += nl + "        " + prepareFloat(fr.time);
      s +=
        " " +
        prepareFloat(posBase.x + (fr.x ?? 0)) +
        " " +
        prepareFloat(posBase.y + (fr.y ?? 0)) +
        " " +
        prepareFloat(posBase.z + (fr.z ?? 0));
      s += curveHandles(fr);
    }
  } else if (ctrl.type === OdysseyModelControllerType.Position) {
    for (let r = 0; r < ctrl.data.length; r++) {
      const fr = ctrl.data[r];
      s += nl + "        " + prepareFloat(fr.time) + " ";
      s +=
        prepareFloat(posBase.x + (fr.x ?? 0)) +
        " " +
        prepareFloat(posBase.y + (fr.y ?? 0)) +
        " " +
        prepareFloat(posBase.z + (fr.z ?? 0));
    }
  } else if (bezierFlag && !opts.bezierToLinear && colLow > 0) {
    for (let r = 0; r < ctrl.data.length; r++) {
      const fr = ctrl.data[r];
      s += nl + "        " + prepareFloat(fr.time) + " ";
      if (fr.x !== undefined) {
        s += prepareFloat(fr.x) + " " + prepareFloat(fr.y) + " " + prepareFloat(fr.z) + curveHandles(fr);
      } else {
        s += prepareFloat(fr.value as number) + " 0 0";
      }
    }
  } else {
    for (let r = 0; r < ctrl.data.length; r++) {
      const fr = ctrl.data[r];
      s += nl + "        " + prepareFloat(fr.time) + " ";
      if (fr.value !== undefined && fr.value !== null && typeof fr.value === "number") {
        s += prepareFloat(fr.value);
      } else if (fr.x !== undefined) {
        const cols = Math.max(1, colLow || 1);
        if (cols === 1) s += prepareFloat(fr.x);
        else if (cols === 3) s += prepareFloat(fr.x) + " " + prepareFloat(fr.y) + " " + prepareFloat(fr.z);
        else s += prepareFloat(fr.x);
      }
    }
  }
  s += nl + "      endlist";
  return s;
}

function emitAnimationNode(model: OdysseyModel, anode: OdysseyModelAnimationNode, nl: string, opts: ExportOdysseyModelAsciiOptions, parent?: OdysseyModelAnimationNode): string {
  let s = "";
  s += nl + "    node " + (anode.animMesh ? "animmesh " : "dummy ") + nodeName(model, anode);
  s += nl + "      parent " + (parent ? nodeName(model, parent) : "NULL");
  if (anode.animMesh) {
    if (anode.animMesh.vertices?.length) s += emitMeshAscii(anode.animMesh, model, nl + "    ");
    s += emitAnimMesh(anode.animMesh, nl + "    ");
  }
  const geo = geometryNodeForName(model, anode.name);
  for (const [, c] of anode.controllers) {
    s += emitKeyedController(c as OdysseyController & { data: IOdysseyControllerFrameGeneric[] }, geo, nl, opts);
  }
  s += nl + "    endnode";
  for (const ch of anode.children) {
    s += emitAnimationNode(model, ch, nl, opts, anode);
  }
  return s;
}

function emitAnimation(model: OdysseyModel, anim: OdysseyModelAnimation, nl: string, opts: ExportOdysseyModelAsciiOptions): string {
  let s = "";
  const geomName = writtenName(model.geometryHeader, "modelName");
  s += nl + "newanim " + writtenName(anim, "name") + " " + geomName;
  s += nl + "  length " + prepareFloat(anim.length);
  s += nl + "  transtime " + prepareFloat(anim.transition);
  const ar = writtenName(anim, "animRoot") || anim.modelName || geomName;
  s += nl + "  animroot " + ar;
  for (const ev of anim.events) {
    s += nl + "  event " + prepareFloat(ev.length) + " " + ev.name;
  }
  if (anim.rootNode) {
    s += emitAnimationNode(model, anim.rootNode, nl, opts);
  }
  s += nl + "doneanim " + writtenName(anim, "name") + " " + geomName;
  return s;
}

/**
 * Export a parsed {@link OdysseyModel} to Aurora MDL ASCII (MDLedit-compatible subset).
 */
export function exportOdysseyModelAscii(model: OdysseyModel, options: ExportOdysseyModelAsciiOptions = {}): string {
  const includeAnimations = options.includeAnimations !== false;
  const nl = NL;
  const geomName = writtenName(model.geometryHeader, "modelName");
  const superName = writtenName(model.modelHeader, "superModelName") || "null";
  const headLink =
    model.asciiHeadLink !== undefined
      ? model.asciiHeadLink
      : model.geometryHeader.rootNodeOffset !== model.modelHeader.animRootOffset
        ? 1
        : 0;
  const compress =
    model.asciiCompressQuaternions !== undefined
      ? model.asciiCompressQuaternions
      : collectCompressedQuaternionUsage(model)
        ? 1
        : 0;

  let out = "";
  out += "# Exported with KotOR.js";
  out += nl + "# MODEL ASCII";
  out += nl + "newmodel " + geomName;
  out += nl + "setsupermodel " + geomName + " " + superName;
  out += nl + "classification " + classificationToAscii(model.modelHeader.classification as number);
  out += nl + "classification_unk1 " + model.modelHeader.subClassification;
  out += nl + "ignorefog " + (model.modelHeader.fogged ? 0 : 1);
  out += nl + "setanimationscale " + prepareFloat(model.modelHeader.scale);
  out += nl + "compress_quaternions " + compress;
  out += nl + "headlink " + headLink;
  out += nl;
  out += nl + "# GEOM ASCII";
  out += nl + "beginmodelgeom " + geomName;
  out += nl + "  bmin " + prepareFloat(model.modelHeader.boundingMinX) + " " + prepareFloat(model.modelHeader.boundingMinY) + " " + prepareFloat(model.modelHeader.boundingMinZ);
  out += nl + "  bmax " + prepareFloat(model.modelHeader.boundingMaxX) + " " + prepareFloat(model.modelHeader.boundingMaxY) + " " + prepareFloat(model.modelHeader.boundingMaxZ);
  out += nl + "  radius " + prepareFloat(model.modelHeader.radius);
  if (model.asciiLayoutPosition) {
    const lp = model.asciiLayoutPosition;
    out +=
      nl +
      "  layoutposition " +
      prepareFloat(lp.x) +
      " " +
      prepareFloat(lp.y) +
      " " +
      prepareFloat(lp.z);
  }

  const nodesByIndex = geometryNodesByNameIndex(model);
  model.names.forEach((entryName, index) => {
    const nodes = nodesByIndex.get(index);
    if (!nodes) {
      out += nl + "name " + asWritten(entryName, model.writtenNames?.[index]);
      return;
    }
    for (const node of nodes) out += emitGeometryNode(model, node, nl);
  });

  out += nl + "endmodelgeom " + geomName + nl;

  if (includeAnimations) {
    for (const anim of model.animations) {
      out += emitAnimation(model, anim, nl, options);
    }
  }

  out += nl + nl + "donemodel " + geomName + nl;
  return out;
}
