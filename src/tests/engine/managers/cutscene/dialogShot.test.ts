/**
 * Conversation close-ups, the side the camera takes, and blocked shots.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Node } from '@gpu/scene/Node';
import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { computeDialogCameraShot } from '@engine/managers/cutscene/dialogCamera';
import { DLGCameraAngle } from '@core/enums/dialog/DLGCameraAngle';
import { DialogShotHit, dialogShotHit, dialogShotHitDistance } from '@engine/managers/cutscene/dialogShotSight';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';

function shot(type: number, speaker: Vector3, listener: Vector3, opts: any = {}){
  const pos = new Vector3();
  const look = new Vector3();
  computeDialogCameraShot(type, speaker.clone(), listener.clone(), pos, look, { side: 2, ...opts });
  return { pos, look, flat: Math.hypot(pos.x - look.x, pos.y - look.y) };
}

describe('close-up', () => {
  const tall = new Vector3(0, 0, 2.4);
  const short = new Vector3(0, 3, 1.0);

  it('is level however tall the listener is', () => {
    const uneven = shot(1, tall, short);
    const even = shot(1, tall, new Vector3(0, 3, 2.4));
    expect(uneven.pos.distanceTo(even.pos)).toBeCloseTo(0, 5);
    expect(uneven.look.z).toBeCloseTo(2.36, 5);
    expect(uneven.pos.z).toBeCloseTo(2.36, 5);
    expect(uneven.flat).toBeCloseTo(0.5, 5);
  });

  it('moves back by the whole gesture range and drops only the look point', () => {
    const wide = shot(1, tall, short, { closeUpExtra: 2.6 });
    expect(wide.flat).toBeCloseTo(3.1, 5);
    expect(wide.look.z).toBeCloseTo(2.36 - 0.52, 5);
    expect(wide.pos.z).toBeCloseTo(2.36, 5);
  });

  it('ignores the gesture range when the shot was blocked', () => {
    expect(shot(3, tall, short, { collided: true, closeUpExtra: 2.6 }).flat).toBeCloseTo(0.5, 5);
  });

  it('replaces any shot of two people in the same place', () => {
    expect(shot(3, tall, tall).flat).toBeCloseTo(0.5, 5);
  });
});

/** A model with one triangle across y = 1, facing -y or +y. */
function wall(facing: 'near' | 'far', nodeType: number = OdysseyModelNodeType.Mesh){
  const model = new Node() as any;
  const node = new Node() as any;
  node.odysseyModelNode = {
    nodeType,
    vertices: [-5, 1, -5, 5, 1, -5, 0, 1, 10],
    faceIndices: facing === 'near' ? [0, 1, 2] : [0, 2, 1],
    boundingBox: { min: new Vector3(-5, 1, -5), max: new Vector3(5, 1, 10) },
  };
  model.add(node);
  return { model } as any;
}

describe('dialogShotHit', () => {
  const from = new Vector3(0, 0, 1);
  const to = new Vector3(0, 3, 1);
  const area = (over: any) => ({ rooms: [], doors: [], placeables: [], creatures: [], ...over }) as any;

  it('meets an object only from the front of its faces', () => {
    expect(dialogShotHit(area({ placeables: [wall('near')] }), [], from, to, [])).toBe(DialogShotHit.OBJECT);
    expect(dialogShotHit(area({ placeables: [wall('far')] }), [], from, to, [])).toBe(DialogShotHit.NONE);
  });

  it('leaves out the two talking, hidden models and skins', () => {
    const speaker = wall('near');
    const hidden = wall('near');
    hidden.model.visible = false;
    const skin = wall('near', OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin);
    expect(dialogShotHit(area({ creatures: [speaker, hidden, skin] }), [], from, to, [speaker])).toBe(DialogShotHit.NONE);
  });

  it('measures to the nearest thing in the way', () => {
    expect(dialogShotHitDistance(area({ doors: [wall('near')] }), [], from, to, [])).toBeCloseTo(1, 4);
    expect(dialogShotHitDistance(area({ doors: [wall('far')] }), [], from, to, [])).toBeUndefined();
  });

  it('does not reach past the camera', () => {
    expect(dialogShotHit(area({ doors: [wall('near')] }), [], from, new Vector3(0, 0.9, 1), [])).toBe(DialogShotHit.NONE);
  });
});

describe('framing a conversation', () => {
  const G = GameState as any;
  const person = (x: number, y: number) => {
    const position = new Vector3(x, y, 0);
    return {
      position, objectType: 0,
      getCameraHeight: () => 1.7,
      getCameraHookPosition: () => new Vector3(x, y, 1.7),
    } as any;
  };
  const a = person(0, 0);
  const b = person(0, 3);
  let saved: any;

  const frame = (speaker: any, listener: any, type: number) => {
    const state = CutsceneManager.cameraState as any;
    state.speaker.participant = speaker;
    state.listener.participant = listener;
    CutsceneManager.applyDialogCameraShot(type);
    return G.camera_dialog.position.clone() as Vector3;
  };
  const nextShot = () => { CutsceneManager.cameraState.shotBlocked = undefined; };

  beforeEach(() => {
    saved = { module: G.module, party: G.PartyManager, camera: G.camera_dialog, state: CutsceneManager.cameraState, dialog: CutsceneManager.dialog };
    G.module = { area: { rooms: [], doors: [], placeables: [], creatures: [] } };
    G.PartyManager = { party: [] };
    G.camera_dialog = new PerspectiveCamera(55, 1, 0.1, 100);
    CutsceneManager.dialog = {} as any;
    CutsceneManager.dialogCameraSides = [];
    CutsceneManager.cameraState = { speaker: {}, listener: {}, camHeightOffset: 0, tarHeightOffset: 0 } as any;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    G.module = saved.module;
    G.PartyManager = saved.party;
    G.camera_dialog = saved.camera;
    CutsceneManager.cameraState = saved.state;
    CutsceneManager.dialog = saved.dialog;
    CutsceneManager.dialogCameraSides = [];
  });

  it('keeps the side of a pair, and takes the other one when they swap', () => {
    const pick = jest.spyOn(CutsceneManager, 'pickDialogCameraSide').mockReturnValue(1);
    const at = new Vector3();
    expect(CutsceneManager.getDialogCameraSide(a, b, at, at)).toBe(1);
    expect(CutsceneManager.getDialogCameraSide(b, a, at, at)).toBe(2);
    expect(CutsceneManager.getDialogCameraSide(a, b, at, at)).toBe(1);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('remembers four pairs, then reuses the first place', () => {
    jest.spyOn(CutsceneManager, 'pickDialogCameraSide').mockReturnValue(2);
    const at = new Vector3();
    const others = [1, 2, 3, 4, 5].map((i) => person(i, 9));
    others.forEach((other) => CutsceneManager.getDialogCameraSide(a, other, at, at));
    expect(CutsceneManager.dialogCameraSides.map((p) => p.listener)).toEqual([others[4], others[1], others[2], others[3]]);
  });

  it('takes the side with less in the way', () => {
    jest.spyOn(CutsceneManager, 'countDialogCameraHits').mockImplementation((_type: any, camera: any) => camera.x > 0 ? 1 : 0);
    const side = CutsceneManager.pickDialogCameraSide(new Vector3(0, 0, 1.7), new Vector3(0, 3, 1.7));
    const { pos } = shot(3, new Vector3(0, 0, 1.7), new Vector3(0, 3, 1.7), { side });
    expect(pos.x).toBeLessThan(0);
  });

  it('a blocked two-shot is a close-up until the next shot', () => {
    const hits = jest.spyOn(CutsceneManager, 'countDialogCameraHits').mockReturnValue(1);
    const blocked = frame(a, b, 3);
    const closeUp = shot(1, new Vector3(0, 0, 1.7), new Vector3(0, 3, 1.7), { side: CutsceneManager.cameraState.dialogCamSide });
    expect(blocked.distanceTo(closeUp.pos)).toBeCloseTo(0, 5);

    hits.mockReturnValue(0);
    expect(frame(a, b, 3).distanceTo(blocked)).toBeCloseTo(0, 5);
    nextShot();
    expect(frame(a, b, 3).distanceTo(blocked)).toBeGreaterThan(0.5);
  });

  it('with OldHitCheck a blocked two-shot stays one, stopped short of what is in the way', () => {
    CutsceneManager.dialog = { oldHitCheck: true } as any;
    const clear = frame(a, b, 3);
    const look = shot(3, new Vector3(0, 0, 1.7), new Vector3(0, 3, 1.7)).look;
    expect(clear.distanceTo(look)).toBeGreaterThan(4);

    nextShot();
    const way = clear.clone().sub(look).normalize();
    // A wall across x on the camera's side, facing the two.
    const x = Math.sign(clear.x) * 2;
    const block = wall('near') as any;
    block.model.children[0].odysseyModelNode.vertices = [x, -9, -9, x, 9, -9, x, 0, 9];
    block.model.children[0].odysseyModelNode.faceIndices = x > 0 ? [0, 2, 1] : [0, 1, 2];
    block.model.children[0].odysseyModelNode.boundingBox = { min: new Vector3(x, -9, -9), max: new Vector3(x, 9, 9) };
    G.module.area.placeables = [block];
    const stopped = frame(a, b, 3);
    expect(CutsceneManager.cameraState.shotBlocked).toBe(true);
    expect(stopped.distanceTo(look)).toBeCloseTo(Math.abs(2 / way.x) - 0.1, 3);
  });

  it('with OldHitCheck a close-up lifts both by the speaker\'s height and ignores the gesture range', () => {
    const standingHeights = { speaker: 2.4, listener: 1 };
    const high = shot(1, new Vector3(0, 0, 0), new Vector3(0, 3, 0), { standingHeights, closeUpExtra: 2.6 });
    expect(high.flat).toBeCloseTo(0.5, 5);
    expect(high.pos.z).toBeCloseTo(2.36, 5);
    const slope = shot(1, new Vector3(0, 0, 0), new Vector3(0, 3, 3), { standingHeights });
    expect(slope.pos.z).toBeGreaterThan(slope.look.z + 0.3);
  });

  it('a two-shot after a two-shot keeps the first one', () => {
    const c = person(9, 9);
    const state = CutsceneManager.cameraState as any;
    const set = (speaker: any, listener: any, angle: DLGCameraAngle, height = 0) => {
      state.camHeightOffset = height;
      CutsceneManager.setDialogCamera(angle);
      return frame(speaker, listener, angle);
    };
    const first = set(a, b, DLGCameraAngle.ANGLE_SPEAKER_AND_PLAYER_SIDE);
    expect(set(a, c, DLGCameraAngle.ANGLE_SPEAKER_AND_PLAYER_SIDE, 2).distanceTo(first)).toBeCloseTo(0, 5);
    set(a, c, DLGCameraAngle.ANGLE_SPEAKER);
    expect(set(a, c, DLGCameraAngle.ANGLE_SPEAKER_AND_PLAYER_SIDE, 2).distanceTo(first)).toBeGreaterThan(1);
  });

  it('a clear shot stays when something later stands in the way', () => {
    const clear = frame(a, b, 3);
    jest.spyOn(CutsceneManager, 'countDialogCameraHits').mockReturnValue(3);
    expect(frame(a, b, 3).distanceTo(clear)).toBeCloseTo(0, 5);
  });
});
