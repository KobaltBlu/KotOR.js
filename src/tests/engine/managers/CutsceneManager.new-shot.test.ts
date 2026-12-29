/**
 * A new line's camera shows in the same frame as its poses, not one frame later.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { CameraMode } from '@core/enums/dialog/CameraMode';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { DLGCameraAngle } from '@core/enums/dialog/DLGCameraAngle';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameState } from '@engine/runtime/GameState';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Vector3 } from '@math';

const state = GameState as any;
const cutscene = CutsceneManager as any;
const person = (x: number) => ({ position: new Vector3(x, 0, 0), rotation: new Vector3() });

beforeEach(() => {
  state.camera_animated = new PerspectiveCamera();
  state.camera_dialog = new PerspectiveCamera();
  cutscene.active = true;
  cutscene.cutsceneMode = CutsceneMode.DIALOG;
  cutscene.dialog = { stuntActors: new Map(), getConversationType: () => DLGConversationType.CONVERSATION };
  cutscene.cameraState = { mode: CameraMode.DIALOG, cameraAngle: DLGCameraAngle.ANGLE_SPEAKER, speaker: {}, listener: {} };
  cutscene.dialogCameraSides = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  cutscene.active = false;
  cutscene.dialog = undefined;
});

describe('a shot just set', () => {
  it('poses an animated camera without playing any of its animation', () => {
    const update = jest.fn();
    cutscene.cameraState.mode = CameraMode.ANIMATED;
    cutscene.dialog.animatedCamera = {
      animationManager: { currentAnimation: {}, update },
      getNodeWorldPose: (_: string, position: Vector3) => position.set(4, 5, 6),
    };
    CutsceneManager.frameNewShot();
    expect(update.mock.calls).toEqual([[0]]);
    expect(state.camera_animated.position.toArray()).toEqual([4, 5, 6]);
    expect(state.currentCamera).toBe(state.camera_animated);
  });

  it('frames a conversation angle, and leaves its obstacle check to the next update', () => {
    cutscene.cameraState.speaker.participant = person(0);
    cutscene.cameraState.listener.participant = person(3);
    const framed = jest.spyOn(CutsceneManager, 'applyDialogCameraShot').mockImplementation(() => {
      Object.assign(cutscene.cameraState, { shot: {}, shotBlocked: true, dialogCamSide: 1 });
      cutscene.dialogCameraSides.push({ side: 1 });
    });
    CutsceneManager.frameNewShot();
    expect(framed).toHaveBeenCalledTimes(1);
    expect(cutscene.cameraState.shot).toBeUndefined();
    expect(cutscene.cameraState.shotBlocked).toBeUndefined();
    expect(cutscene.cameraState.dialogCamSide).toBeUndefined();
    expect(cutscene.dialogCameraSides).toEqual([]);
  });

  it('is left alone once the conversation is over', () => {
    const framed = jest.spyOn(CutsceneManager, 'updateDialogShot').mockImplementation(() => undefined);
    cutscene.active = false;
    CutsceneManager.frameNewShot();
    cutscene.active = true;
    cutscene.dialog = undefined;
    CutsceneManager.frameNewShot();
    expect(framed).not.toHaveBeenCalled();
  });
});

it('a line frames its shot after its poses, camera and scripts are set', () => {
  const order: string[] = [];
  const step = (name: string) => () => { order.push(name); };
  state.Mode = EngineMode.DIALOG;
  state.VideoManager = undefined;
  state.PartyManager = { party: [] };
  state.MenuManager = { InGameDialog: { setDialogMode() {} } };
  state.holdWorldFadeInForDialog = false;
  Object.assign(cutscene, { paused: false, dialogSendAllowed: true, dialogAlienVOPrng: undefined, computerCameraPanel: false });
  jest.spyOn(CutsceneManager, 'tryBeginEntryParticipants').mockReturnValue(true);
  jest.spyOn(CutsceneManager, 'applyDialogUnequipFlags').mockImplementation(() => undefined);
  jest.spyOn(CutsceneManager, 'clearDialogLooks').mockImplementation(() => undefined);
  jest.spyOn(CutsceneManager, 'faceConversationPartners').mockImplementation(() => undefined);
  jest.spyOn(CutsceneManager, 'computeEntryDelaySeconds').mockReturnValue(0);
  jest.spyOn(CutsceneManager, 'setEntryAnimations').mockImplementation(step('poses'));
  jest.spyOn(CutsceneManager, 'setEntryCamera').mockImplementation(step('camera'));
  jest.spyOn(CutsceneManager, 'frameNewShot').mockImplementation(step('framed'));
  const entry: any = {
    initProperties() {}, getCompiledString: () => '', updateJournal() {}, setNodeDelay() {},
    runScripts: step('scripts'), playVoiceOver() {},
  };
  CutsceneManager.showEntry(entry);
  expect(order).toEqual(['poses', 'camera', 'scripts', 'framed']);
});
