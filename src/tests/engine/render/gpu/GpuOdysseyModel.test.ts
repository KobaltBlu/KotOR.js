/**
 * @jest-environment node
 *
 * Native WebGPU models: building the @gpu node tree from MDL data, the
 * animation manager posing those nodes, and skin palettes bound through
 * GatherBones slots.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { DanglyMode, type Mesh } from "@gpu";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { LIPObject } from "@core/resource/LIPObject";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel, GpuOdysseyNode } from "@engine/render/gpu/GpuOdysseyModel";
import type { IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { buildTestModelBuffers } from "@/tests/helpers/testOdysseyModel";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;


function node(name: string, nameIndex: number, extra: Record<string, unknown> = {}, children: unknown[] = []): any {
  return {
    name, nameIndex, nodeNumber: nameIndex, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children, ...extra,
  };
}

/** A clip's bones, one below the other, the last with the clip's keys. */
function clipBones(controllers: Map<number, unknown>, ...names: string[]) {
  const nodes = names.map((name, number) => node(name, number));
  nodes.forEach((bone, i) => { bone.children = nodes.slice(i + 1, i + 2); });
  nodes[nodes.length - 1].controllers = controllers;
  return { rootNode: nodes[0], nodes };
}

/** root → bone (pivot at x=1) and a one-bone skin whose vertices follow it. */
function skinnedModel() {
  const boneRest = new Matrix4().makeTranslation(1, 0, 0);
  const skin = node("skin", 2, {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin,
    flagRender: true,
    vertices: [1, 0, 0, 2, 0, 0, 2, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    tvectors: [[0, 0, 1, 0, 1, 1]],
    indices: [0, 1, 2],
    boneIdx: [0, -1, -1, -1, 0, -1, -1, -1, 0, -1, -1, -1],
    weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    bone_parts: [1],
    bone_inverse_matrix: [new Matrix4(), boneRest.clone().invert(), new Matrix4()],
    textureMap1: "",
    diffuse: { r: 1, g: 1, b: 1 },
  });
  const bone = node("bone", 1, { position: new Vector3(1, 0, 0) });
  const root = node("root", 0, {}, [bone, skin]);
  return {
    rootNode: root,
    names: ["root", "bone", "skin"],
    animations: [] as OdysseyModelAnimation[],
    geometryHeader: { modelName: "test" },
    modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

/** body: root → torso → headhook, plus a "neck" bone the head MDL also has. */
function bodyModel() {
  const neck = node("neck", 3, { position: new Vector3(0, 0, 1) });
  const headhook = node("headhook", 2);
  const torso = node("torso", 1, {}, [headhook, neck]);
  const root = node("body", 0, {}, [torso]);
  return {
    rootNode: root, names: ["body", "torso", "headhook", "neck"], animations: [],
    geometryHeader: { modelName: "body" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

/** head: root → neck → face mesh. */
function headModel() {
  const face = node("face", 2, {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
  });
  const neck = node("neck", 1, {}, [face]);
  const root = node("head", 0, {}, [neck]);
  return {
    rootNode: root, names: ["head", "neck", "face"], animations: [],
    geometryHeader: { modelName: "head" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

/** head: root → hturn_g → face. */
function lookHeadModel() {
  const face = node("face", 2);
  const hturn = node("hturn_g", 1, {}, [face]);
  const root = node("head", 0, {}, [hturn]);
  return {
    rootNode: root, names: ["head", "hturn_g", "face"], animations: [],
    geometryHeader: { modelName: "head" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

/** root → a two-vertex-pinned dangly triangle. */
function danglyModel() {
  const cloth = node("cloth", 1, {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Dangly, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, -1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    danglyDisplacement: 0.5, danglyTightness: 10, danglyPeriod: 2, constraints: [0, 0, 200],
  });
  const root = node("flag", 0, {}, [cloth]);
  return {
    rootNode: root, names: ["flag", "cloth"], animations: [],
    geometryHeader: { modelName: "flag" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

describe("GpuOdysseyModel", () => {
  it("skips posing, matrices and dangly steps while animateFrame is off, then catches up", async () => {
    const model = await GpuOdysseyModel.create(danglyModel(), textures);
    const weapon = await GpuOdysseyModel.create(danglyModel(), textures);
    model.attachments.push(weapon);
    model.wind = () => ({ x: 0, y: 0, z: 0 });
    const dangly = model.danglies[0].dangly;
    model.update(0.016);
    model.prepareFrame(0.016);
    dangly.mode = DanglyMode.Hold;

    model.animateFrame = false;
    model.position.set(3, 0, 0);
    model.update(0.016);
    model.prepareFrame(0.016);
    expect(model.matrixWorld.elements[12]).toBe(0);
    expect(dangly.mode).toBe(DanglyMode.Hold);
    expect(weapon.animateFrame).toBe(false);

    model.animateFrame = true;
    model.update(0.016);
    model.prepareFrame(0.016);
    expect(model.matrixWorld.elements[12]).toBe(3);
    expect(weapon.animateFrame).toBe(true);
  });

  it("holds cloth still in a pause, except a room's", async () => {
    const model = await GpuOdysseyModel.create(danglyModel(), textures);
    model.wind = () => ({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < 2; i++) { model.update(0.016); model.prepareFrame(0.016); }
    const dangly = model.danglies[0].dangly;
    dangly.mode = DanglyMode.Hold;
    model.update(0);
    model.prepareFrame(0);
    expect(dangly.mode).toBe(DanglyMode.Hold);
    model.swaysWhilePaused = true;
    model.update(0);
    model.prepareFrame(0);
    expect([dangly.mode, dangly.dt]).toEqual([DanglyMode.Step, 0.0125]);
  });

  it("feeds dangly meshes their local motion and resets on teleport", async () => {
    const model = await GpuOdysseyModel.create(danglyModel(), textures);
    expect(model.danglies).toHaveLength(1);
    const dangly = model.danglies[0].dangly;
    expect(Array.from(dangly.initialState).filter((_, i) => i % 16 === 3)).toEqual([0, 0, 200]);
    model.wind = () => ({ x: 0, y: 0, z: 0 });

    model.update(0.016);

    model.prepareFrame(0.016);
    expect(dangly.mode).toBe(DanglyMode.Reset);

    dangly.mode = DanglyMode.Hold;
    model.position.set(1, 0, 0);
    model.update(0.016);
    model.prepareFrame(0.016);
    expect(dangly.mode).toBe(DanglyMode.Step);
    expect(dangly.dt).toBeCloseTo(0.016, 6);
    expect(dangly.parentDelta.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);

    model.position.set(20, 0, 0);
    model.update(0.016);
    model.prepareFrame(0.016);
    expect(dangly.mode).toBe(DanglyMode.Reset);
  });

  it("steps cloth that stands still as if its motion were worked out each frame", async () => {
    const model = await GpuOdysseyModel.create(danglyModel(), textures);
    const { dangly, mesh } = model.danglies[0];
    let gust = 0;
    model.wind = () => ({ x: Math.sin(gust), y: Math.cos(gust), z: gust % 1 });
    model.prepareFrame(0.016);
    const lastPosition = new Vector3(), lastQuaternion = new Quaternion(), scale = new Vector3();
    mesh.matrixWorld.decompose(lastPosition, lastQuaternion, scale);
    for (let i = 0; i < 300; i++) {
      gust += 0.37;
      const kind = i % 20;
      if (kind === 3) { model.position.x += 0.4; model.rotation.z += 0.3; }
      if (kind === 4) model.quaternion.set(0.1, 0.2, 0.3, 0.9).normalize();
      if (kind === 12) model.position.x += 30;
      // A matrix written by hand says nothing about it.
      if (kind === 15) { mesh.matrixWorldAutoUpdate = false; mesh.matrixWorld.elements[13] += 0.25; }
      if (kind === 18) mesh.matrixWorldAutoUpdate = true;
      dangly.mode = DanglyMode.Hold;
      model.prepareFrame(0.016);
      const position = new Vector3(), quaternion = new Quaternion();
      mesh.matrixWorld.decompose(position, quaternion, scale);
      if (lastPosition.distanceTo(position) > 5) expect(dangly.mode).toBe(DanglyMode.Reset);
      else {
        const inverse = quaternion.clone().invert();
        const wind = model.wind(position, 0.016);
        dangly.settleWind();
        expect(dangly.mode).toBe(DanglyMode.Step);
        expect(dangly.deltaQuaternion.toArray()).toEqual(inverse.clone().multiply(lastQuaternion).toArray());
        expect(dangly.parentDelta.toArray()).toEqual(lastPosition.clone().sub(position).applyQuaternion(inverse).toArray());
        expect(dangly.wind.toArray()).toEqual(new Vector3(wind.x, wind.y, wind.z).applyQuaternion(inverse).multiplyScalar(20).toArray());
      }
      lastPosition.copy(position);
      lastQuaternion.copy(quaternion);
    }
  });

  it("turns a dangly mesh's hanging points against its own turn, so they stay put in the world", async () => {
    const model = await GpuOdysseyModel.create(danglyModel(), textures);
    const dangly = model.danglies[0].dangly;
    model.update(0.016);
    model.prepareFrame(0.016);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
    model.quaternion.copy(turn);
    const step = jest.spyOn(dangly, "step");
    model.update(0.016);
    model.prepareFrame(0.016);
    const delta = step.mock.calls[0][1] as Quaternion;
    const world = new Vector3(1, 0, 0).applyQuaternion(delta).applyQuaternion(turn);
    expect(world.distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-6);
  });

  describe("a head's clips", () => {
    const clip = (name: string, length = 2) => ({ name, length, transition: 0, events: [] as unknown[], nodes: [] as unknown[] });
    const wearing = async (bodyClips: object[], headClips: object[]) => {
      const bodySource = bodyModel();
      (bodySource as any).animations = bodyClips;
      const headSource = headModel();
      (headSource as any).animations = headClips;
      const body = await GpuOdysseyModel.create(bodySource, textures);
      const head = await GpuOdysseyModel.create(headSource, textures);
      return { body, head, playing: () => head.animationManager.currentAnimation?.name };
    };

    it("are its own versions of the body's, started and stopped with them", async () => {
      const { body, head, playing } = await wearing([clip("pause1"), clip("walk")], [clip("pause1", 3)]);
      body.attachHead(head);

      body.playAnimation("pause1", true, 1.5);
      expect(playing()).toBe("pause1");
      expect(head.animationManager.currentAnimation).not.toBe(body.animationManager.currentAnimation);
      expect(head.animationManager.currentAnimationState.loop).toBe(true);
      expect(head.animationManager.currentAnimationState.speed).toBe(1.5);

      body.playAnimation("walk", true);
      expect(playing()).toBe("pause1");
      body.stopAnimation();
      expect(playing()).toBeUndefined();
    });

    it("fall back to the default at the end of its chain", async () => {
      const { body, head, playing } = await wearing([clip("pause1"), clip("walk")], [clip("pause1"), clip("default")]);
      body.attachHead(head);
      body.playAnimation("walk", true);
      expect(playing()).toBe("default");
    });

    it("are played even where the body has none of that name", async () => {
      const { body, head, playing } = await wearing([clip("default")], [clip("m3a1"), clip("default")]);
      body.attachHead(head);
      body.playAnimationOrDefault("m3a1", false);
      expect(body.animationManager.currentAnimation?.name).toBe("default");
      expect(playing()).toBe("m3a1");
    });

    it("start at the same moment, wrapped by their own length, and backwards at their own end", async () => {
      const { body, head } = await wearing([clip("walk", 4)], [clip("walk", 1.5)]);
      body.attachHead(head);
      body.animationManager.playAnimation(body.animationMap.get("walk")!, 0, { elapsed: 2 });
      expect(body.animationManager.currentAnimationState.elapsed).toBe(2);
      expect(head.animationManager.currentAnimationState.elapsed).toBeCloseTo(0.5, 6);
      body.stopAnimation();
      body.playAnimation("walk", false, -1);
      expect(head.animationManager.currentAnimationState.elapsed).toBe(1.5);
    });

    it("are a cutscene's when the body plays one that is not its own", async () => {
      const { body, head } = await wearing([clip("cut01")], [clip("cut01")]);
      body.attachHead(head);
      const stunt = { ...clip("cut01", 9), type: "OdysseyModelAnimation" } as unknown as OdysseyModelAnimation;
      body.playAnimation(stunt, false);
      expect(body.animationManager.currentAnimation).toBe(stunt);
      expect(head.animationManager.currentAnimation).toBe(stunt);
    });

    it("pick up where the body is when the head is put on late", async () => {
      const { body, head, playing } = await wearing([clip("walk")], [clip("walk")]);
      body.playAnimation("walk", true, 2);
      body.update(0.25);
      body.attachHead(head);
      expect(playing()).toBe("walk");
      expect(head.animationManager.currentAnimationState).toMatchObject({ elapsed: 0.5, speed: 2, loop: true });
    });

    it("do not send their events to the game", async () => {
      const { body, head } = await wearing([clip("walk")], [{ ...clip("walk"), events: [{ name: "snd_footstep", length: 0.1 }] }]);
      const heard: string[] = [];
      body.addEventListener("playEvent" as never, ((e: { name: string }) => heard.push(e.name)) as never);
      const onHead = jest.spyOn(head, "playEvent");
      body.attachHead(head);
      body.playAnimation("walk", true);
      body.update(0.3);
      expect(onHead).toHaveBeenCalled();
      expect(heard).toEqual([]);
    });
  });

  it("starts a clip played backwards at its last frame", async () => {
    const source = bodyModel();
    (source as any).animations = [{ name: "sit", length: 2, transition: 0, events: [], nodes: [] }];
    const model = await GpuOdysseyModel.create(source, textures);
    model.playAnimation("sit", false, -1);
    expect(model.animationManager.currentAnimationState.elapsed).toBe(2);
    model.update(0.5);
    expect(model.animationManager.currentAnimationState.elapsed).toBeCloseTo(1.5, 6);
  });

  it("sizes borrowed clips by every body between this one and their owner", async () => {
    const clip = (name: string) => ({ name, length: 1, transition: 0, events: [] as unknown[], nodes: [] as unknown[] });
    const make = (name: string, scale: number, superModelName: string, clips: string[]) => {
      const source = bodyModel();
      Object.assign(source as any, { animations: clips.map(clip), modelHeader: { superModelName, scale } });
      return source;
    };
    const supers: Record<string, OdysseyModel> = {
      mid: make("mid", 0.8, "top", ["walk"]),
      top: make("top", 3, "NULL", ["bow"]),
    };
    const load = jest.spyOn(MDLLoader.loader, "load").mockImplementation((async (name: string) => supers[name.toLowerCase()]) as never);
    const model = await GpuOdysseyModel.create(make("child", 0.5, "mid", ["own"]), textures);
    load.mockRestore();
    expect(model.animationMap.get("own")!.positionScale).toBe(1);
    expect(model.animationMap.get("walk")!.positionScale).toBe(0.5);
    expect(model.animationMap.get("bow")!.positionScale).toBeCloseTo(0.4, 6);
  });

  it("attaches a head under the headhook, each model keeping its own bones", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(headModel(), textures);
    const bodyNeck = body.nodes.get("neck");
    const headNeck = head.nodes.get("neck");
    const faces = head.meshes.length;
    const own = body.meshes.length;
    expect(body.attachHead(head)).toBe(true);
    expect(body.nodes.get("headhook")!.children.map((c) => c.name)).toContain("head");
    expect(body.nodes.get("neck") === bodyNeck && head.nodes.get("neck") === headNeck).toBe(true);
    expect(body.faceModel === head).toBe(true);
    // The body draws both.
    expect(body.meshes).toHaveLength(own + faces);
    expect(body.attachHead(head)).toBe(false);
  });

  it("looks a bone up on the model asked, and says so when only the head has it", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(headModel(), textures);
    body.attachHead(head);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(body.hasNode("face")).toBe(false);
    expect(body.hasNode("face")).toBe(false);
    expect(body.hasNode("nowhere")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    expect(body.faceModel.hasNode("face")).toBe(true);
  });

  /** head: root → torso (a copy of the body's) → neck, where its clips start. */
  function rootedHead() {
    const neck = node("neck", 2, { nodePosition: 300 });
    const torso = node("torso", 1, { nodePosition: 200 }, [neck]);
    return {
      rootNode: node("head", 0, { nodePosition: 100 }, [torso]), names: ["head", "torso", "neck"], animations: [],
      geometryHeader: { modelName: "head" }, modelHeader: { superModelName: "NULL", animRootOffset: 300 },
    } as unknown as OdysseyModel;
  }
  const moved = (model: GpuOdysseyModel, rootNode: any): IAnimatedNode[] => {
    const nodes: any[] = [];
    const list = (bone: any): void => { nodes.push(bone); bone.children.forEach(list); };
    list(rootNode);
    const out: IAnimatedNode[] = [];
    model.forEachClipTarget({ rootNode, nodes } as unknown as OdysseyModelAnimation, (_, target) => out.push(target));
    return out;
  };

  it("moves each model's own bones, a head's from its animation root down", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(rootedHead(), textures);
    body.attachHead(head);
    const same = (a: IAnimatedNode[], b: unknown[]) => a.length === b.length && a.every((each, i) => each === b[i]);
    expect(same(moved(head, rootedHead().rootNode), [head.nodes.get("neck")])).toBe(true);
    const byBody = moved(body, bodyModel().rootNode);
    expect(byBody.includes(body.nodes.get("torso")!)).toBe(true);
    expect(byBody.some((each) => [...head.nodes.values()].includes(each as GpuOdysseyNode))).toBe(false);
  });

  it("composes head look onto the head's hturn_g after animation", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(lookHeadModel(), textures);
    body.attachHead(head);
    const hturn = head.nodes.get("hturn_g")!;
    expect(body.hturn_g === hturn).toBe(true);
    body.setHeadLook(0.5, 0.2);
    body.update(0.016);
    body.prepareFrame(0.016);
    expect(hturn.rotation.z).toBeCloseTo(0.5);
    expect(hturn.rotation.x).toBeCloseTo(0.2);
    // Re-applied each frame against the animated baseline, never accumulated.
    body.update(0.016);
    body.prepareFrame(0.016);
    expect(hturn.rotation.x).toBeCloseTo(0.2);
    body.clearHeadLook();
    expect(hturn.rotation.x).toBeCloseTo(0);
  });

  it("plays overlays on the body and the head's own clips", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(lookHeadModel(), textures);
    body.attachHead(head);
    const clip = (name: string) => ({
      type: "OdysseyModelAnimation", name, length: 1, transition: 0, events: [], nodes: [],
      _position: new Vector3(), _quaternion: new Quaternion(),
    }) as unknown as OdysseyModelAnimation;
    head.animations.push(clip("talk"));
    head.animationMap.set("talk", head.animations[0]);
    expect(body.playOverlay("talk", true)).toBe(true);
    expect(head.getOverlayName()).toBe("talk");
    expect(body.getOverlayName()).toBeUndefined();
    body.stopOverlay();
    expect(head.getOverlayName()).toBeUndefined();
    expect(body.playOverlay("missing", false)).toBe(false);
  });

  it("poses talk nodes from the creature's lip clip using the head's talk shapes", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(lookHeadModel(), textures);
    body.attachHead(head);
    const shut = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
    head.animationMap.set("talk", {
      name: "talk", length: 1, _position: new Vector3(), _quaternion: new Quaternion(),
      ...clipBones(new Map([[OdysseyModelControllerType.Orientation, {
        type: OdysseyModelControllerType.Orientation,
        data: [{ time: 0, x: 0, y: 0, z: 0, w: 1 }, { time: 1, x: shut.x, y: shut.y, z: shut.z, w: shut.w }],
      }]]), "head", "hturn_g", "face"),
    } as unknown as OdysseyModelAnimation);
    const lip = new LIPObject(null as unknown as Uint8Array);
    lip.keyframes = [{ uuid: "a", time: 0, shape: 15 }, { uuid: "b", time: 1, shape: 15 }];
    lip.elapsed = 0.5;
    body.lip = lip;
    body.update(0.016);
    body.prepareFrame(0.016);
    expect(head.nodes.get("face")!.quaternion.angleTo(shut)).toBeLessThan(1e-5);
    expect(lip.elapsed).toBe(0.5);
  });

  it("uses the head's own talk shapes when the body has a talk clip too", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const head = await GpuOdysseyModel.create(lookHeadModel(), textures);
    body.attachHead(head);
    const turned = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
    const talk = (shape: Quaternion) => ({
      name: "talk", length: 1, _position: new Vector3(), _quaternion: new Quaternion(),
      ...clipBones(new Map([[OdysseyModelControllerType.Orientation, {
        type: OdysseyModelControllerType.Orientation,
        data: [{ time: 0, x: 0, y: 0, z: 0, w: 1 }, { time: 1, x: shape.x, y: shape.y, z: shape.z, w: shape.w }],
      }]]), "head", "hturn_g", "face"),
    } as unknown as OdysseyModelAnimation);
    head.animationMap.set("talk", talk(turned(0.4)));
    body.animationMap.set("talk", talk(turned(-0.7)));
    const lip = new LIPObject(null as unknown as Uint8Array);
    lip.keyframes = [{ uuid: "a", time: 0, shape: 15 }, { uuid: "b", time: 1, shape: 15 }];
    lip.elapsed = 0.5;
    body.lip = lip;
    body.update(0.016);
    body.prepareFrame(0.016);
    expect(head.nodes.get("face")!.quaternion.angleTo(turned(0.4))).toBeLessThan(1e-5);
  });

  it("hangs equipment on hooks and updates it with the body", async () => {
    const body = await GpuOdysseyModel.create(bodyModel(), textures);
    const weapon = await GpuOdysseyModel.create(headModel(), textures);
    const spy = jest.spyOn(weapon, "update");
    expect(body.attachToHook("torso", weapon)).toBe(true);
    expect(body.attachToHook("missing", weapon)).toBe(false);
    body.update(0.016);
    body.prepareFrame(0.016);
    expect(spy).toHaveBeenCalledWith(0.016);
    body.detachFromHook(weapon);
    expect(weapon.parent).toBeNull();
  });

  it("builds nodes and meshes from a binary MDL", async () => {
    const quad = buildTestModelBuffers({ name: "test_panel", meshName: "quad01" });
    const mdl = OdysseyModel.FromBuffers(quad.mdl, quad.mdx);
    const model = await GpuOdysseyModel.create(mdl, textures);
    expect([...model.nodes.keys()]).toEqual(["test_panel", "quad01"]);
    const meshes: Mesh[] = [];
    model.traverse((n) => { if ((n as Mesh).isMesh) meshes.push(n as Mesh); });
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes[0].geometry.drawCount).toBeGreaterThan(0);
    await model.ready;
    expect(meshes[0].material.visible).toBe(true);
  });

  it("is posed by the animation manager", async () => {
    const model = await GpuOdysseyModel.create(skinnedModel(), textures);
    const bone = model.nodes.get("bone")!;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const controller = {
      type: OdysseyModelControllerType.Orientation,
      frameCount: 1,
      data: [{ time: 0, x: turn.x, y: turn.y, z: turn.z, w: turn.w, value: 1 }],
      setFrame: jest.fn((manager: any, _anim: any, data: any) => {
        manager.modelNode.quaternion.set(data.x, data.y, data.z, data.w);
        manager.markNodeTransformDirty();
      }),
      animate: jest.fn(),
    };
    const clip = {
      type: "OdysseyModelAnimation", name: "turn", length: 1, transition: 0, events: [],
      ...clipBones(new Map([[OdysseyModelControllerType.Orientation, controller]]), "root", "bone"),
      _position: new Vector3(), _quaternion: new Quaternion(),
    } as unknown as OdysseyModelAnimation;
    model.animationManager.updateAnimation(clip, model.animationManager.createAnimationState(), 0.016);
    expect(bone).toBeInstanceOf(GpuOdysseyNode);
    expect(bone.quaternion.angleTo(turn)).toBeLessThan(1e-6);
    expect(model.posedThisFrame).toBe(true);
  });

  it("defers posing to the drawn frame while ticks outpace it", async () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const turnClip = () => {
      const controller = {
        type: OdysseyModelControllerType.Orientation,
        frameCount: 1,
        data: [{ time: 0, x: turn.x, y: turn.y, z: turn.z, w: turn.w, value: 1 }],
        setFrame: jest.fn((manager: any, _anim: any, data: any) => {
          manager.modelNode.quaternion.set(data.x, data.y, data.z, data.w);
          manager.markNodeTransformDirty();
        }),
        animate: jest.fn(),
      };
      return {
        type: "OdysseyModelAnimation", name: "turn", length: 1, transition: 0, events: [],
        ...clipBones(new Map([[OdysseyModelControllerType.Orientation, controller]]), "root", "bone"),
        _position: new Vector3(), _quaternion: new Quaternion(),
      } as unknown as OdysseyModelAnimation;
    };
    const build = async () => {
      const model = await GpuOdysseyModel.create(skinnedModel(), textures);
      model.bonesInitialized = true;
      model.animations.push(turnClip());
      model.animationMap.set("turn", model.animations[0]);
      model.playAnimation("turn", true);
      return model;
    };
    const deferred = await build();
    const owned = await build();
    owned.animatedByOwner = true;
    GpuOdysseyModel.deferPoses = true;
    try {
      deferred.update(0.005);
      deferred.update(0.005);
      owned.update(0.005);
      // Clips advanced; the pose waits for the frame.
      expect(deferred.animationManager.currentAnimation?.name).toBe("turn");
      expect(deferred.nodes.get("bone")!.quaternion.angleTo(turn)).toBeGreaterThan(1);
      // Its owner reads it straight after: posed at once.
      expect(owned.nodes.get("bone")!.quaternion.angleTo(turn)).toBeLessThan(1e-6);
      GpuOdysseyModel.flushPoses();
      expect(deferred.nodes.get("bone")!.quaternion.angleTo(turn)).toBeLessThan(1e-6);
      expect(deferred.posedThisFrame).toBe(true);
    } finally {
      GpuOdysseyModel.deferPoses = false;
    }
  });

  it("holds a deferred pose until its pose interval has passed in drawn frames", async () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const controller = {
      type: OdysseyModelControllerType.Orientation,
      frameCount: 1,
      data: [{ time: 0, x: turn.x, y: turn.y, z: turn.z, w: turn.w, value: 1 }],
      setFrame: jest.fn((manager: any, _anim: any, data: any) => {
        manager.modelNode.quaternion.set(data.x, data.y, data.z, data.w);
        manager.markNodeTransformDirty();
      }),
      animate: jest.fn(),
    };
    const clip = {
      type: "OdysseyModelAnimation", name: "turn", length: 1, transition: 0, events: [],
      ...clipBones(new Map([[OdysseyModelControllerType.Orientation, controller]]), "root", "bone"),
      _position: new Vector3(), _quaternion: new Quaternion(),
    } as unknown as OdysseyModelAnimation;
    const model = await GpuOdysseyModel.create(skinnedModel(), textures);
    model.bonesInitialized = true;
    model.animations.push(clip);
    model.animationMap.set("turn", clip);
    model.playAnimation("turn", true);
    model.poseInterval = 1 / 30;
    const bone = model.nodes.get("bone")!;
    GpuOdysseyModel.deferPoses = true;
    try {
      model.prepareFrame(0);
      const restWorld = bone.matrixWorld.clone();
      model.update(0.005);
      // One 60 Hz frame: not yet, and its matrices stay as they were.
      GpuOdysseyModel.flushPoses(1 / 60);
      expect(bone.quaternion.angleTo(turn)).toBeGreaterThan(1);
      model.prepareFrame(1 / 60);
      expect(bone.matrixWorld.equals(restWorld)).toBe(true);
      // The next one: 1/30 s has passed, so it poses and its matrices follow.
      model.update(0.005);
      GpuOdysseyModel.flushPoses(1 / 60);
      expect(bone.quaternion.angleTo(turn)).toBeLessThan(1e-6);
      model.prepareFrame(1 / 60);
      expect(bone.matrixWorld.equals(restWorld)).toBe(false);
      // Without an interval it poses on every frame.
      model.poseInterval = 0;
      bone.quaternion.identity();
      model.update(0.005);
      GpuOdysseyModel.flushPoses(1 / 240);
      expect(bone.quaternion.angleTo(turn)).toBeLessThan(1e-6);
    } finally {
      GpuOdysseyModel.deferPoses = false;
    }
  });

  it("skins vertices with their GatherBones slot", async () => {
    const model = await GpuOdysseyModel.create(skinnedModel(), textures);
    const bone = model.nodes.get("bone")!;
    let skinMesh: Mesh | undefined;
    model.traverse((n) => { if ((n as Mesh).skin) skinMesh = n as Mesh; });
    expect(skinMesh!.skin!.boneCount).toBe(1);

    // Rest pose: identity palette.
    model.update(0);
    model.prepareFrame(0);
    const rest = new Matrix4().fromArray(skinMesh!.skin!.palette);
    expect(rest.equals(new Matrix4())).toBe(true);

    // Turn the bone 90° about z: (2,0,0) swings around the pivot (1,0,0) to (1,1,0).
    bone.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    bone.updateMatrix();
    model.onNodesPosed();
    model.update(0);
    model.prepareFrame(0);
    const palette = new Matrix4().fromArray(skinMesh!.skin!.palette);
    const moved = new Vector3(2, 0, 0).applyMatrix4(palette);
    expect(moved.distanceTo(new Vector3(1, 1, 0))).toBeLessThan(1e-5);
    expect(skinMesh!.skin!.boundingSphere!.radius).toBeGreaterThan(0);
  });
});

describe("lightsabers", () => {
  function saberModel() {
    const blade = node("blade", 1, {
      nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Saber, flagRender: true,
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
      indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    });
    const root = node("w_lsabre", 0, {}, [blade]);
    return {
      rootNode: root, names: ["w_lsabre", "blade"], animations: [],
      geometryHeader: { modelName: "w_lsabre" }, modelHeader: { superModelName: "NULL" },
    } as unknown as OdysseyModel;
  }

  it("draws the blade unlit and additive, even on lit weapons", async () => {
    const saber = await GpuOdysseyModel.create(saberModel(), textures, { lighting: true, castShadow: true });
    const blade = saber.meshes[0];
    expect(blade).toBeDefined();
    expect(blade.material.defines.USE_LIGHTING).toBeUndefined();
    expect(blade.material.blending).toBe("additive");
    expect(blade.material.side).toBe("double");
    expect(blade.material.depthWrite).toBe(false);
    // Screen-space reflections pick the blade up from the glow layer.
    expect(blade.material.reflectedGlow).toBe(true);
  });

  it("powers up into a looping 'powered' and down into 'off'", async () => {
    const saber = await GpuOdysseyModel.create(saberModel(), textures);
    let current = "off";
    const played: string[] = [];
    jest.spyOn(saber, "getAnimationName").mockImplementation(() => current);
    jest.spyOn(saber, "playAnimation").mockImplementation(((name: string): undefined => { played.push(name); current = name; return undefined; }) as never);
    saber.setPowered(true);
    expect(played).toEqual(["powerup"]);
    saber.update(0.016);
    expect(played).toEqual(["powerup"]);
    current = "";
    saber.update(0.016);
    expect(played).toEqual(["powerup", "powered"]);
    saber.setPowered(true);
    saber.setPowered(false);
    expect(played).toEqual(["powerup", "powered", "powerdown"]);
  });
});
