/**
 * What carries over from one line of a conversation to the next: the click that
 * ended it, the full-screen look, the room a close-up leaves and the animations.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { DLGCameraAngle } from '@core/enums/dialog/DLGCameraAngle';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const cutscene = CutsceneManager as any;
let conversation: DLGConversationType;
let effects: { setByScript: boolean; SetVideoEffect: jest.Mock };

beforeEach(() => {
  conversation = DLGConversationType.CONVERSATION;
  state.GameKey = GameEngineType.KOTOR;
  effects = { setByScript: false, SetVideoEffect: jest.fn() };
  state.VideoEffectManager = effects;
  cutscene.dialog = { skippable: true, stuntActors: new Map(), getConversationType: () => conversation };
  cutscene.cutsceneMode = CutsceneMode.DIALOG;
  cutscene.acceptHeldUntil = 0;
  cutscene.dialogAnimParticipants = [];
  cutscene.listedAnimations.clear();
  cutscene.previousAnimations = [];
});
afterEach(() => { jest.restoreAllMocks(); });

describe('skipping right after a line starts or ends', () => {
  let now: number;
  let shown: jest.SpiedFunction<typeof CutsceneManager.showReplies>;

  const line = () => ({ skippable: true, checkList: { isSkipped: false }, resetLIP(){} });

  beforeEach(() => {
    now = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    shown = jest.spyOn(CutsceneManager, 'showReplies').mockImplementation(() => undefined);
    jest.spyOn(CutsceneManager, 'isWaitingForBars').mockReturnValue(false);
    cutscene.active = true;
    cutscene.isListening = true;
    cutscene.paused = false;
    cutscene.pendingReplyWait = undefined;
    cutscene.audioEmitter = { stop(){} };
    cutscene.currentEntry = line();
    cutscene.holdAccept();
  });

  it('Enter does nothing for three quarters of a second', () => {
    now += 749;
    cutscene.playerAccept();
    expect(shown).not.toHaveBeenCalled();
    now += 1;
    cutscene.playerAccept();
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('a click works at once, on one line after another', () => {
    cutscene.playerSkip();
    cutscene.currentEntry = line();
    cutscene.holdAccept();
    cutscene.playerSkip();
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it('one click does not skip the same line twice', () => {
    cutscene.playerSkip();
    cutscene.playerSkip();
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe('skipping the pause of a blank reply', () => {
  const next = { text: 'next' };
  let showEntry: jest.SpiedFunction<typeof CutsceneManager.showEntry>;

  beforeEach(() => {
    showEntry = jest.spyOn(CutsceneManager, 'showEntry').mockImplementation(() => undefined);
    jest.spyOn(CutsceneManager, 'isWaitingForBars').mockReturnValue(false);
    cutscene.active = true;
    cutscene.isListening = true;
    cutscene.paused = false;
    cutscene.currentEntry = undefined;
    cutscene.pendingReplyWait = { reply: { skippable: true, waitFlags: 0 }, entry: next, remainingMs: 2000 };
  });
  afterEach(() => { cutscene.pendingReplyWait = undefined; });

  it('goes straight to the next line, once', () => {
    cutscene.playerSkip();
    cutscene.playerSkip();
    cutscene.tickReplyWait(5);
    expect(showEntry.mock.calls).toEqual([[next]]);
  });

  it('is not possible in an unskippable conversation, on an unskippable reply, or while paused', () => {
    cutscene.dialog.skippable = false;
    cutscene.playerSkip();
    cutscene.dialog.skippable = true;
    cutscene.pendingReplyWait.reply.skippable = false;
    cutscene.playerSkip();
    cutscene.pendingReplyWait.reply.skippable = true;
    cutscene.paused = true;
    cutscene.playerSkip();
    expect(showEntry).not.toHaveBeenCalled();
    expect(cutscene.pendingReplyWait).toBeDefined();
  });
});

it('knows whether what is being said can be skipped', () => {
  cutscene.pendingReplyWait = undefined;
  cutscene.currentEntry = { skippable: true };
  expect(cutscene.isLineSkippable()).toBe(true);
  cutscene.currentEntry = { skippable: false };
  expect(cutscene.isLineSkippable()).toBe(false);
  cutscene.currentEntry = { skippable: true };
  cutscene.dialog.skippable = false;
  expect(cutscene.isLineSkippable()).toBe(false);
  cutscene.dialog.skippable = true;
  cutscene.currentEntry = undefined;
  expect(cutscene.isLineSkippable()).toBe(false);
});

describe('the full-screen look of a shot', () => {
  const shot = (angle: DLGCameraAngle, camVidEffect: number) => {
    effects.SetVideoEffect.mockClear();
    cutscene.applyShotVideoEffect({ camVidEffect }, angle);
    return effects.SetVideoEffect.mock.calls.map(([id]) => id);
  };

  it('is kept by a KotOR placed camera that names none, and cleared by every other shot', () => {
    expect(shot(DLGCameraAngle.ANGLE_PLACEABLE_CAMERA, -1)).toEqual([]);
    expect(shot(DLGCameraAngle.ANGLE_PLACEABLE_CAMERA, 2)).toEqual([2]);
    expect(shot(DLGCameraAngle.ANGLE_SPEAKER, 2)).toEqual([-1]);
  });

  it('can be named by any TSL shot, and stays when a script switched it on', () => {
    state.GameKey = GameEngineType.TSL;
    expect(shot(DLGCameraAngle.ANGLE_SPEAKER, 2)).toEqual([2]);
    expect(shot(DLGCameraAngle.ANGLE_PLACEABLE_CAMERA, -1)).toEqual([-1]);
    effects.setByScript = true;
    expect(shot(DLGCameraAngle.ANGLE_SPEAKER, -1)).toEqual([]);
  });
});

it('a close-up keeps the room of the one before until a line needs none', () => {
  const room = (range: number) => { cutscene.holdCloseUp(range); return cutscene.cameraState.closeUpExtra; };
  cutscene.cameraState = { closeUpExtra: 0 };
  expect([room(1.5), room(0.8), room(0), room(0.8)]).toEqual([1.5, 1.5, 0, 0.8]);
});

describe('an animation listed again', () => {
  const setup = () => {
    const actor: any = {
      objectType: GameObjectType.Creature, tag: 'carth', isDead: () => false, isDebilitated: () => false,
      animationConstantToAnimation: () => ({}), setAnimationState: jest.fn(),
    };
    jest.spyOn(CutsceneManager, 'resolveDialogParticipantObject').mockImplementation(() => actor);
    const line = (animation: number): any => ({ animations: [{ participant: 'carth', animation }] });
    const play = (animation: number) => {
      cutscene.currentEntry = line(animation);
      cutscene.setEntryAnimations(cutscene.currentEntry);
      return actor.setAnimationState.mock.calls.length;
    };
    return play;
  };

  it('carries on over the next line', () => {
    const play = setup();
    expect([play(10041), play(10041), play(10042)]).toEqual([1, 1, 2]);
  });

  it('plays again once the player has picked a reply', () => {
    const play = setup();
    play(10041);
    jest.spyOn(CutsceneManager, 'showEntry').mockImplementation(() => undefined);
    jest.spyOn(CutsceneManager, 'getNextEntry').mockReturnValue({} as any);
    state.MenuManager = { InGameDialog: { setDialogMode(){} } };
    cutscene.paused = false;
    cutscene.onReplySelect({ entries: [{}], animations: [], updateJournal(){}, runScripts(){}, getCompiledString: () => 'Yes.' });
    expect(play(10041)).toBe(2);
  });
});

it('a conversation keeps other screens shut until its last reply is handled', () => {
  state.MenuManager = { InGameDialog: { setDialogMode(){} } };
  jest.spyOn(CutsceneManager, 'getNextEntry').mockReturnValue(undefined as any);
  jest.spyOn(CutsceneManager, 'endConversation').mockImplementation(() => undefined);
  cutscene.active = true;
  cutscene.closing = false;
  cutscene.paused = false;
  expect(cutscene.holdsScreens()).toBe(true);
  let duringScript: boolean | undefined;
  cutscene.onReplySelect({
    entries: [], animations: [], updateJournal(){}, getCompiledString: () => 'Show me your wares.',
    runScripts(){ duringScript = cutscene.holdsScreens(); },
  });
  expect(duringScript).toBe(false);
});
