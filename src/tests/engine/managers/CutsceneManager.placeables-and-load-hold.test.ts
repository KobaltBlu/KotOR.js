/**
 * Placeables a conversation lists play its stunt clips and go back to their
 * own pose, and a conversation a module opens with waits a second.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { updatePlaceableDialogAnimation } from '@engine/module/animation/placeableDialogAnimation';
import { Node } from '@gpu/scene/Node';
import { Quaternion, Vector3 } from '@math';

const CM = CutsceneManager as any;

function chair(){
  const model: any = new Node();
  model.position.set(0, 0, 0.5);
  model.animationManager = { currentAnimation: undefined, completeBaseBlend: jest.fn(), resetNodesKeyedBy: jest.fn() };
  model.playAnimation = jest.fn((animation: unknown) => { model.animationManager.currentAnimation = animation; });
  const container = new Node();
  container.position.set(10, 20, 1);
  container.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  container.add(model);
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable, model, container,
    dialogAnimation: null as any, animStateInfo: { started: true }, setCutsceneMode: jest.fn(),
  } as any;
}

const line = (...animations: any[]) => ({ animations, speaker: undefined, listener: undefined } as any);

beforeEach(() => {
  CM.clearOnModuleUnload();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('placeables in conversations', () => {
  const clip = { name: 'CUT001W' };
  let object: any;
  const tick = (mode = EngineMode.DIALOG) => updatePlaceableDialogAnimation(object, mode);

  beforeEach(() => {
    object = chair();
    CM.dialog = { stuntActors: new Map([['chair1', { gameObject: object, animations: [clip] }]]) };
    CM.currentEntry = line({ participant: 'Chair1', animation: 1200 });
    CM.setEntryAnimations(CM.currentEntry);
  });

  it('play the stunt clip once, drawn from the world origin', () => {
    expect(tick()).toBe(true);
    expect(tick()).toBe(true);
    expect(object.model.playAnimation.mock.calls).toEqual([[clip, false]]);
    object.container.updateMatrixWorld(true);
    const position = new Vector3(), quaternion = new Quaternion();
    object.model.matrixWorld.decompose(position, quaternion, new Vector3());
    expect(position.length()).toBeCloseTo(0, 5);
    expect(Math.abs(quaternion.w)).toBeCloseTo(1, 5);
  });

  it('go back to their own pose when the next line leaves them out', () => {
    tick();
    CM.currentEntry = line();
    CM.setEntryAnimations(CM.currentEntry);
    expect(tick()).toBe(false);
    expect(object.model.position.toArray()).toEqual([0, 0, 0.5]);
    expect(object.model.animationManager.resetNodesKeyedBy).toHaveBeenCalledWith(clip);
    expect(object.animStateInfo.started).toBe(false);
  });

  it('and when the clip ends or the conversation does', () => {
    tick();
    object.model.animationManager.currentAnimation = undefined;
    expect(tick()).toBe(false);
    expect(object.dialogAnimation).toBeNull();

    CM.playStuntParticipantAnimation({ participant: 'Chair1', animation: 1400 });
    tick();
    expect(object.model.playAnimation).toHaveBeenCalledTimes(1);
  });

  it('leave them alone out of a conversation', () => {
    tick();
    expect(tick(EngineMode.INGAME)).toBe(false);
    expect(object.model.position.toArray()).toEqual([0, 0, 0.5]);
  });
});

describe('the conversation a module opens with', () => {
  it('waits until the module has been up a second', () => {
    const flush = jest.spyOn(CutsceneManager, 'flushPendingDialog').mockImplementation(() => {});
    CutsceneManager.allowDialogSendSoon();
    CutsceneManager.updateDialogSendHold(0.9);
    expect([CutsceneManager.dialogSendAllowed, flush.mock.calls.length]).toEqual([false, 0]);
    CutsceneManager.updateDialogSendHold(0.2);
    CutsceneManager.updateDialogSendHold(5);
    expect([CutsceneManager.dialogSendAllowed, flush.mock.calls.length]).toEqual([true, 1]);
  });

  it('is dropped with the module', () => {
    CutsceneManager.allowDialogSendSoon();
    CM.clearOnModuleUnload();
    CutsceneManager.updateDialogSendHold(5);
    expect(CutsceneManager.dialogSendAllowed).toBe(false);
  });
});
