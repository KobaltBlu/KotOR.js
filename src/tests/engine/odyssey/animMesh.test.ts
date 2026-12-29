/**
 * @jest-environment node
 *
 * Animated meshes: samples of a mesh's vertices and UVs, held by the nodes of
 * a clip, played on the mesh they are named for. No model either game ships
 * has one, so these are made here.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Ray, Vector3 } from "@math";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { AnimMeshShape, type AnimMeshSamples } from "@engine/odyssey/AnimMeshShape";
import { packTracks, unpackTracks } from "@engine/odyssey/animMeshTracks";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { copyAnimation } from "@engine/odyssey/edit/editModelAnimation";
import { scaleMesh } from "@engine/odyssey/edit/editModelGeometry";
import { exportOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAscii";
import { parseOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAsciiParser";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { rayHitModel } from "@engine/module/modelPick";
import { animatedRoomNodes } from "@engine/render/gpu/gpuRoomAnimation";
import { buildGpuModel, followAnimMesh } from "@engine/render/gpu/GpuModelBuilder";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { Geometry, type Mesh } from "@gpu";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

const ANIMATED = OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Anim;

const SHAPE = ['verts 3', '0 0 0', '1 0 0', '0 0 1', 'faces 1', '0 1 2 1 0 1 2 0', 'tverts 3', '0 0 0', '1 0 0', '0 1 0'];
/** Three frames, half a second apart, each a metre further along x and a tenth further in u. */
const SAMPLES = [
  'sampleperiod 0.5',
  'animverts 9',
  '0 0 0', '1 0 0', '0 0 1',
  '1 0 0', '2 0 0', '1 0 1',
  '2 0 0', '3 0 0', '2 0 1',
  'animtverts 9',
  '0 0 0', '1 0 0', '0 1 0',
  '0.1 0 0', '1.1 0 0', '0.1 1 0',
  '0.2 0 0', '1.2 0 0', '0.2 1 0',
];

function ascii({ own = [] as string[], clip = SAMPLES, keys = [] as string[] } = {}): string {
  return [
    'newmodel probe', 'setsupermodel probe null', 'classification character',
    'beginmodelgeom probe',
    'node dummy probe', 'parent NULL', 'endnode',
    'node animmesh part', 'parent probe', 'render 1', ...SHAPE, ...own, 'endnode',
    'endmodelgeom probe',
    'newanim wave probe', 'length 1.5', 'transtime 0.25', 'animroot probe',
    'node dummy probe', 'parent NULL', 'endnode',
    'node animmesh part', 'parent probe', ...clip, ...keys, 'endnode',
    'doneanim wave probe',
    'newanim still probe', 'length 1', 'transtime 0', 'animroot probe',
    'node dummy probe', 'parent NULL', 'endnode',
    'doneanim still probe',
    'donemodel probe',
  ].join('\n');
}

const part = (model: OdysseyModel) => model.nodes.get('part') as OdysseyModelNodeAnimMesh;
const samplesOf = (model: OdysseyModel, clip = 0) => clipMeshes(model.animations[clip])[0];
const rounded = (values: ArrayLike<number>) => Array.from(values, (v) => Math.round(v * 1e4) / 1e4);

function binary(source: OdysseyModel, game = OdysseyModelEngine.K1): OdysseyModel {
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(source, { preferSourceMdl: false, game });
  return OdysseyModel.FromBuffers(mdl, mdx);
}

describe('animated mesh tracks', () => {
  it("lays out each vertex's frames together, and back", () => {
    const rows = [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12], [13, 14, 15]];
    // Two vertices and two frames; the fifth row is short of a frame.
    const { frames, tracks } = packTracks(rows, 2, 2, 3);
    expect(frames).toBe(2);
    expect(Array.from(tracks)).toEqual([1, 2, 3, 7, 8, 9, 4, 5, 6, 10, 11, 12]);
    expect(unpackTracks(tracks, frames, 3)).toEqual(rows.slice(0, 4));
    expect(Array.from(packTracks(rows, 2, 2, 2).tracks)).toEqual([1, 2, 7, 8, 4, 5, 10, 11]);
  });
});

describe('AnimMeshShape', () => {
  const node = { vertices: [0, 0, 0], tvectors: [[0, 0]] };
  const samples = (over: Partial<AnimMeshSamples> = {}): AnimMeshSamples => ({
    samplePeriod: 0.5,
    positionFrames: 3, positionTracks: Float32Array.from([1, 0, 0, 2, 0, 0, 4, 0, 0]),
    uvFrames: 0, uvTracks: new Float32Array(0), ...over,
  });
  const xAt = (time: number, over?: Partial<AnimMeshSamples>) => {
    const shape = new AnimMeshShape(node);
    shape.sample(samples(over), time);
    return shape.positions[0];
  };

  it('goes evenly from one frame to the next and holds the last', () => {
    expect([0, 0.25, 0.5, 0.75, 1, 9].map((t) => xAt(t))).toEqual([1, 1.5, 2, 3, 4, 4]);
    expect(xAt(-1)).toBe(1);
  });

  it('holds the first frame when there is no period', () => {
    expect(xAt(3, { samplePeriod: 0 })).toBe(1);
  });

  it('blends from the shape it is in', () => {
    const shape = new AnimMeshShape(node);
    shape.sample(samples(), 1);
    shape.sample(samples(), 0, 0.25);
    expect(shape.positions[0]).toBeCloseTo(4 * 0.75 + 1 * 0.25);
  });

  it('leaves alone what the clip has no frames of', () => {
    const shape = new AnimMeshShape(node);
    shape.sample(samples({ positionFrames: 0, uvFrames: 2, uvTracks: Float32Array.from([0, 0, 1, 2]) }), 0.25);
    expect(Array.from(shape.positions)).toEqual([0, 0, 0]);
    expect(Array.from(shape.uvs)).toEqual([0.5, 1]);
  });

  it('writes a held frame once', () => {
    const shape = new AnimMeshShape(node);
    const sink = jest.fn();
    shape.follow(sink);
    const clip = samples();
    shape.sample(clip, 0.5);
    shape.sample(clip, 0.5);
    expect(sink).toHaveBeenCalledTimes(2); // as it was made, then the frame
  });
});

describe('animated mesh files', () => {
  it.each([OdysseyModelEngine.K1, OdysseyModelEngine.K2])('keeps the samples of a clip and of the mesh itself (game %s)', (game) => {
    const model = binary(parseOdysseyModelAscii(ascii({ own: SAMPLES, keys: ['positionkey', '0 0 0 0', '1 0 0 2', 'endlist'] })), game);
    const bone = model.animations[0].nodes.find((n) => n.name === 'part')!;
    expect(bone.nodeType).toBe(ANIMATED);
    expect(bone.controllers.size).toBe(1);
    expect(model.animations[1].nodes.some((n) => n.animMesh)).toBe(false);
    for (const mesh of [part(model), samplesOf(model)]) {
      expect([mesh.samplePeriod, mesh.verticesCount, mesh.positionFrames, mesh.uvFrames]).toEqual([0.5, 3, 3, 3]);
      expect(rounded(mesh.positionTracks.slice(0, 9))).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0]);
      expect(rounded(mesh.uvTracks.slice(6, 12))).toEqual([1, 0, 1.1, 0, 1.2, 0]);
      expect(mesh.animVerts).toHaveLength(9);
    }
    // Written again, it is the same file.
    const once = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
    const twice = OdysseyModelBinaryWriter.write(OdysseyModel.FromBuffers(once.mdl, once.mdx), { preferSourceMdl: false });
    expect(Buffer.from(twice.mdl).equals(Buffer.from(once.mdl))).toBe(true);
    expect(Buffer.from(twice.mdx).equals(Buffer.from(once.mdx))).toBe(true);
  });

  it("keeps a text clip's whole tree, and which part each node moves", () => {
    const text = parseOdysseyModelAscii(ascii());
    for (const model of [text, binary(text), parseOdysseyModelAscii(exportOdysseyModelAscii(text))]) {
      const clip = model.animations[0];
      expect(clip.nodes.map((n) => n.name)).toEqual(['probe', 'part']);
      expect(clip.rootNode.children[0].parent?.name ?? 'probe').toBe('probe');
      expect(clip.nodes.map((n) => n.nodeNumber)).toEqual(['probe', 'part'].map((n) => model.nodes.get(n)!.nodeNumber));
    }
    const numbers = binary(text).animations[0].nodes.map((n) => n.nodeNumber);
    expect(new Set(numbers).size).toBe(2);
  });

  it('keeps the shape a clip gives with its samples', () => {
    const model = binary(parseOdysseyModelAscii(ascii({ clip: [...SHAPE, ...SAMPLES] })));
    expect(rounded(samplesOf(model).vertices)).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(rounded(part(model).vertices)).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('keeps animated normals', () => {
    const model = binary(parseOdysseyModelAscii(ascii()));
    samplesOf(model).animNormals = Float32Array.from([0, 0, 1, 0, 1, 0]);
    expect(Array.from(samplesOf(binary(model)).animNormals)).toEqual([0, 0, 1, 0, 1, 0]);
  });

  it('goes through text and back', () => {
    const text = exportOdysseyModelAscii(binary(parseOdysseyModelAscii(ascii({ own: SAMPLES }))));
    expect(text.match(/node animmesh part/g)).toHaveLength(2);
    const again = parseOdysseyModelAscii(text);
    expect(rounded(samplesOf(again).positionTracks)).toEqual(rounded(samplesOf(parseOdysseyModelAscii(ascii())).positionTracks));
    expect(rounded(part(again).uvTracks)).toEqual(rounded(samplesOf(again).uvTracks));
  });

  it('writes rows for the vertices there are when the file split them', () => {
    const model = parseOdysseyModelAscii(ascii());
    // Authored with fewer vertices than the mesh ended up with.
    samplesOf(model).animVerts = [[0, 0, 0], [1, 0, 0]];
    const again = parseOdysseyModelAscii(exportOdysseyModelAscii(model));
    expect(rounded(samplesOf(again).positionTracks)).toEqual(rounded(samplesOf(model).positionTracks));
  });

  it('reads a model whose samples run past its end, without them', () => {
    const model = parseOdysseyModelAscii(ascii());
    samplesOf(model).positionFrames = 100000;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(samplesOf(binary(model)).positionFrames).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('copies them with the clip, and scales them with the mesh', () => {
    const model = binary(parseOdysseyModelAscii(ascii()));
    copyAnimation(model, model, 'wave', 'wave2');
    scaleMesh(part(model), { x: 2, y: 1, z: 1 }, model);
    const copy = clipMeshes(model.animations.find((a) => a.name === 'wave2')!)[0];
    expect(rounded(copy.positionTracks.slice(0, 9))).toEqual([0, 0, 0, 2, 0, 0, 4, 0, 0]);
  });
});

describe('animated mesh playback', () => {
  const drawn = (mesh: Mesh, name: 'position' | 'uv' | 'uv1') => {
    const { array, stride, offset } = mesh.geometry.getAttribute(name)!;
    return rounded([array[offset! / 4], array[offset! / 4 + 1], array[(stride! + offset!) / 4]]);
  };
  const build = (options = {}, game = OdysseyModelEngine.K1) => GpuOdysseyModel.create(binary(parseOdysseyModelAscii(ascii(options)), game), textures);

  it.each([OdysseyModelEngine.K1, OdysseyModelEngine.K2])('draws the shape the clip is at, and only on the model playing it (game %s)', async (game) => {
    const source = binary(parseOdysseyModelAscii(ascii()), game);
    const model = await GpuOdysseyModel.create(source, textures);
    const other = await GpuOdysseyModel.create(source, textures);
    const mesh = model.nodes.get('part')!.mesh!;
    expect(drawn(mesh, 'position')).toEqual([0, 0, 1]);
    model.playAnimation('wave', false);
    model.update(0.75);
    model.update(0);
    expect(drawn(mesh, 'position')).toEqual([1.5, 0, 2.5]);
    expect(drawn(mesh, 'uv')).toEqual([0.15, 0, 1.15]);
    expect(drawn(mesh, 'uv1')).toEqual([0.15, 0, 1.15]);
    // Its bounds follow, so it isn't culled where it was.
    expect(mesh.geometry.computeBoundingSphere().center.x).toBeCloseTo(2);
    expect(drawn(other.nodes.get('part')!.mesh!, 'position')).toEqual([0, 0, 1]);
    expect(rounded(part(source).vertices)).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('leaves a second UV set of its own alone', async () => {
    const model = await build({ own: ['tverts1 3', '0.5 0 0', '0.6 0 0', '0.7 0 0'] });
    model.playAnimation('wave', false);
    model.update(1);
    model.update(0);
    const mesh = model.nodes.get('part')!.mesh!;
    expect(drawn(mesh, 'uv')).toEqual([0.2, 0, 1.2]);
    expect(drawn(mesh, 'uv1')).toEqual([0.5, 0, 0.6]);
  });

  it("keeps the shape under a clip that doesn't sample it, until it is reset", async () => {
    const source = binary(parseOdysseyModelAscii(ascii()));
    copyAnimation(source, source, 'wave', 'wave2');
    const model = await GpuOdysseyModel.create(source, textures);
    model.playAnimation('wave', false);
    model.update(1);
    model.update(0);
    const shape = model.nodes.get('part')!.animMesh!;
    model.stopAnimation();
    model.playAnimation('still', false);
    for (let i = 0; i < 8; i++) model.update(0.1);
    expect(shape.positions[0]).toBeCloseTo(2);
    const { wave, wave2, still } = Object.fromEntries(model.animationMap);
    model.animationManager.resetNodesKeyedBy(wave, wave2);
    expect(shape.positions[0]).toBeCloseTo(2);
    model.animationManager.resetNodesKeyedBy(wave, still);
    expect(shape.positions[0]).toBe(0);
    expect(drawn(model.nodes.get('part')!.mesh!, 'position')).toEqual([0, 0, 1]);
  });

  it('keeps its shape when the meshes are built again on a new device', async () => {
    const model = await build();
    model.playAnimation('wave', false);
    model.update(1);
    model.update(0);
    const node = model.nodes.get('part')!;
    const before = node.mesh;
    await model.rebuildNode(node, true);
    expect(node.mesh).not.toBe(before);
    expect(drawn(node.mesh!, 'position')).toEqual([2, 0, 3]);
  });

  it('moves the outline drawn for a hidden mesh corner by corner', () => {
    const shape = new AnimMeshShape({ vertices: [0, 0, 0, 1, 0, 0, 0, 0, 1], tvectors: [] });
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32Array(9), 3);
    followAnimMesh({ geometry } as Mesh, shape, { MDXDataBitmap: 0 }, [2, 1, 0]);
    expect(Array.from(geometry.getAttribute('position')!.array)).toEqual([0, 0, 1, 1, 0, 0, 0, 0, 0]);
  });

  it('plays as one of the always-on loops', async () => {
    const model = await build();
    model.animLoops = [model.animationMap.get('wave')!];
    model.update(0.5);
    model.update(0);
    expect(model.nodes.get('part')!.animMesh!.positions[0]).toBeCloseTo(1);
  });

  it('moves the node by its keys as well', async () => {
    const model = await build({ keys: ['positionkey', '0 0 0 0', '1 0 0 2', 'endlist'] });
    model.playAnimation('wave', false);
    model.update(0.5);
    model.update(0);
    expect(model.nodes.get('part')!.position.z).toBeCloseTo(1);
    expect(model.nodes.get('part')!.animMesh!.positions[0]).toBeCloseTo(1);
  });

  it('starts on the first of its own samples', async () => {
    const own = ['sampleperiod 1', 'animverts 3', '5 0 0', '6 0 0', '5 0 1'];
    expect(drawn((await build({ own })).nodes.get('part')!.mesh!, 'position')).toEqual([5, 0, 6]);
    // In a room it may be plain scenery.
    const room = await buildGpuModel(parseOdysseyModelAscii(ascii({ own })), { textures, static: true });
    let still: Mesh | undefined;
    room.traverse((node) => { if ((node as Mesh).isMesh) still = node as Mesh; });
    expect(drawn(still!, 'position')).toEqual([5, 0, 6]);
  });

  it('is hit by the mouse where it is now', async () => {
    const model = await build();
    const at = (x: number) => rayHitModel(new Ray(new Vector3(x, -5, 0.2), new Vector3(0, 1, 0)), model);
    expect([at(0.2), at(2.2)]).toEqual([5, Infinity]);
    model.playAnimation('wave', false);
    model.update(1);
    model.update(0);
    expect(at(0.2)).toBe(Infinity);
    expect(at(2.2)).toBeCloseTo(5);
  });

  it("keeps a room object's out of the room's fixed scenery when a loop plays samples on it", () => {
    const source = parseOdysseyModelAscii(ascii().replace(/wave/g, 'animloop1'));
    expect([...animatedRoomNodes(source, new Set([part(source)]))]).toEqual(['part']);
    expect([...animatedRoomNodes(source, new Set())]).toEqual([]);
  });
});
