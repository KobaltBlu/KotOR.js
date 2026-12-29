/**
 * @jest-environment node
 *
 * What everyone in a conversation is doing from line to line, with real
 * creatures and real lines: who talks, who listens, who goes back to idling,
 * and how long a line waits for its gestures.
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { DLGNode } from '@engine/dialog/DLGNode';
import { Vector3 } from '@math';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { OdysseyModelAnimation } from '@engine/odyssey';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { GameState } from '@engine/runtime/GameState';
import { getDefaultRuntimeContext } from '@engine/runtime/context/defaultRuntimeContext';

const G = GameState as any;
const PAUSE = ModuleCreatureAnimState.PAUSE;
const TALK = ModuleCreatureAnimState.TALK_NORMAL;
const LISTEN = ModuleCreatureAnimState.LISTEN;
const GREETING = ModuleCreatureAnimState.GREETING;
const WORSHIP = ModuleCreatureAnimState.WORSHIP;
const FLIRT = ModuleCreatureAnimState.FLIRT;
/** Rows of animations.2da, which mark none of these as dialog animations. */
const CLIPS: Record<number, any> = {
  [PAUSE]: { name: 'pause1', looping: true, fireforget: false, stationary: true, pause: true },
  [TALK]: { name: 'tlknorm', looping: true, fireforget: false, stationary: true },
  [LISTEN]: { name: 'listen', looping: true, fireforget: false, stationary: true },
  [GREETING]: { name: 'greeting', looping: false, fireforget: true, stationary: true },
  // Plays once in a conversation, whatever this table says.
  [WORSHIP]: { name: 'meditate', looping: true, fireforget: false, stationary: true },
  [FLIRT]: { name: 'flirt', looping: true, fireforget: false, stationary: true },
};
/** The same in dialoganimations.2da. */
const DIALOG_ROWS: Record<number, any> = {
  28: { looping: '0', fireforget: '1', dialog: '1' },
  29: { looping: '0', fireforget: '1', dialog: '1' },
  30: { looping: '1', fireforget: '0', dialog: '1' },
  33: { looping: '0', fireforget: '1', dialog: '1' },
  38: { looping: '1', fireforget: '0', dialog: '1' },
  120: { looping: '1', fireforget: '0', dialog: '1' },
};
const FRAMES: Record<string, number> = { greeting: 5, meditate: 10, cut003: 5 };

function makeCreature(tag: string): any {
  const clips = new Map<string, OdysseyModelAnimation>();
  for(const name of ['cut003', ...Object.values(CLIPS).map((c) => c.name)]){
    const clip = Object.create(OdysseyModelAnimation.prototype);
    clip.name = name;
    clip.length = (FRAMES[name] || 30) / 10;
    clips.set(name, clip);
  }
  const model: any = Object.create(GpuOdysseyModel.prototype);
  let current: any;
  let left = 0;
  Object.defineProperty(model, 'animationManager', {
    value: {
      get currentAnimation(){ return current; },
      isLeadingBaseNamed: (name: string) => current?.name === name,
    },
  });
  Object.defineProperty(model, 'odysseyAnimationMap', { value: clips });
  model.getAnimationName = () => current?.name;
  model.playAnimation = (clip: any, loop: boolean) => {
    current = typeof clip === 'string' ? clips.get(clip) : clip;
    left = loop ? Infinity : FRAMES[current.name];
  };
  const creature: any = Object.create(Creature.prototype);
  Object.assign(creature, {
    objectType: GameObjectType.Creature, tag, model, position: new Vector3(),
    combatData: { combatState: false }, speed: 0,
    animationState: { index: PAUSE, animation: CLIPS[PAUSE], started: false, speed: 1 },
  });
  creature.isDead = () => false;
  creature.isSimpleCreature = () => false;
  creature.isDebilitated = () => false;
  creature.isInjured = () => false;
  creature.FacePoint = () => {};
  creature.animationConstantToAnimation = (id: number) => CLIPS[id];
  creature.syncAnimationFlagSideEffects = () => {};
  creature.animationService = new CreatureAnimationService(creature);
  creature.resetOverlayAnimationState();
  creature.frame = () => {
    if(current && --left <= 0) current = undefined;
    creature.animationService.updateDialogAnimation();
    creature.animationService.updateAnimationState();
  };
  return creature;
}

describe('poses from line to line', () => {
  let carth: any, bastila: any, mission: any, player: any, everyone: any[];
  let saved: any;
  let linesOver: DLGNode[];

  const line = (speaker: any, listener: any, list: [any, number][] = [], waitFlags = 0): DLGNode => {
    const node = new DLGNode();
    node.dialog = CutsceneManager.dialog;
    node.speakerTag = speaker === carth ? '' : speaker.tag;
    node.listenerTag = listener === player ? '' : listener.tag;
    node.animations = list.map(([who, animation]) => ({ participant: who.tag, animation })) as any;
    node.waitFlags = waitFlags;
    node.noReadingTime = true;
    node.playVoiceOver = (() => {}) as any;
    return node;
  };
  const frames = (count: number) => {
    for(let i = 0; i < count; i++){
      everyone.forEach((c) => c.frame());
      CutsceneManager.update(0.1);
    }
  };
  const poses = () => everyone.map((c) => c.animationState.index);
  const waiting = () => !linesOver.length;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const { CutsceneManager: before, GameKey, Mode, MenuManager, PartyManager, TwoDAManager, VideoEffectManager } = G;
    saved = { CutsceneManager: before, GameKey, Mode, MenuManager, PartyManager, TwoDAManager, VideoEffectManager };
    everyone = [carth, bastila, mission, player] = ['carth', 'bastila', 'mission', 'player'].map(makeCreature);
    G.GameKey = GameEngineType.KOTOR;
    G.Mode = EngineMode.DIALOG;
    jest.spyOn(getDefaultRuntimeContext(), 'getMode').mockReturnValue(EngineMode.DIALOG);
    G.PartyManager = { party: [player] };
    G.CutsceneManager = CutsceneManager;
    G.MenuManager = { InGameDialog: { setDialogMode: () => {}, setReplies: () => {} } };
    G.VideoEffectManager = { SetVideoEffect: () => {} };
    G.TwoDAManager = { datatables: new Map([['dialoganimations', { getByID: (id: number) => DIALOG_ROWS[id] }]]) };
    const byTag = (tag: string) => everyone.find((c) => c.tag === tag.toLowerCase());
    jest.spyOn(CutsceneManager, 'resolveDialogParticipantObject').mockImplementation(((tag: string) => byTag(tag)) as any);
    jest.spyOn(CutsceneManager, 'setEntryCamera').mockImplementation(() => {});
    jest.spyOn(CutsceneManager, 'updateCamera').mockImplementation(() => {});
    linesOver = [];
    jest.spyOn(CutsceneManager, 'showReplies').mockImplementation((entry) => { linesOver.push(entry); });
    CutsceneManager.dialog = {
      owner: carth, listener: player, stuntActors: new Map(), scripts: {},
      getConversationType: () => DLGConversationType.CONVERSATION,
      getSpeakerByTag: byTag, getAvailableReplies: () => [] as any[],
    } as any;
    CutsceneManager.owner = carth;
    CutsceneManager.listener = player;
    CutsceneManager.cutsceneMode = CutsceneMode.DIALOG;
    CutsceneManager.dialogSendAllowed = true;
    CutsceneManager.paused = false;
    CutsceneManager.lastDialogEntry = undefined;
    CutsceneManager.dialogAnimParticipants = [];
    CutsceneManager.listedAnimations.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    CutsceneManager.clearOnModuleUnload();
    CutsceneManager.cutsceneMode = CutsceneMode.DIALOG;
    Object.assign(G, saved);
  });

  test('the last speaker and listener idle and look away once others talk', () => {
    CutsceneManager.showEntry(line(carth, bastila));
    frames(3);
    expect(poses()).toEqual([TALK, LISTEN, PAUSE, PAUSE]);
    expect(carth.lookAtObject).toBe(bastila);

    CutsceneManager.showEntry(line(mission, player));
    frames(3);
    expect(poses()).toEqual([PAUSE, PAUSE, TALK, LISTEN]);
    expect(carth.model.getAnimationName()).toBe('pause1');
    expect(carth.lookAtObject).toBeUndefined();
    expect(bastila.lookAtObject).toBeUndefined();
    expect(mission.lookAtObject).toBe(player);
  });

  test('a listed bystander keeps the pose only while lines list them', () => {
    CutsceneManager.showEntry(line(carth, player, [[mission, FLIRT]]));
    frames(3);
    CutsceneManager.showEntry(line(carth, player, [[mission, FLIRT]]));
    frames(3);
    expect(mission.animationState.index).toBe(FLIRT);
    CutsceneManager.showEntry(line(carth, player));
    frames(3);
    expect(poses()).toEqual([TALK, PAUSE, PAUSE, LISTEN]);
  });

  test('a listed speaker does not get the talk animation as well', () => {
    CutsceneManager.showEntry(line(carth, player, [[carth, 1002]]));
    frames(3);
    expect(carth.dialogAnimation).toBeTruthy();
    frames(10);
    expect(carth.model.getAnimationName()).toBe('pause1');
    expect(carth.animationState.index).toBe(PAUSE);
  });

  test('an animated cutscene gives an unlisted speaker and listener talk and listen', () => {
    CutsceneManager.cutsceneMode = CutsceneMode.ANIMATED;
    CutsceneManager.showEntry(line(bastila, player, [[mission, FLIRT]]));
    frames(3);
    expect(poses()).toEqual([PAUSE, TALK, FLIRT, LISTEN]);
    bastila.isInjured = () => true;
    CutsceneManager.showEntry(line(bastila, player));
    expect(bastila.animationState.index).toBe(ModuleCreatureAnimState.TALK_INJURED);
  });

  test.each([GameEngineType.KOTOR, GameEngineType.TSL])('%s: a line waits for its gesture, once', (game) => {
    G.GameKey = game;
    CutsceneManager.showEntry(line(carth, player, [[carth, GREETING]], DLGNode.WAIT_ANIM));
    frames(3);
    expect(waiting()).toBe(true);
    frames(6);
    expect(waiting()).toBe(false);
  });

  test('a line that lists nobody does not wait', () => {
    CutsceneManager.showEntry(line(carth, player, [], DLGNode.WAIT_ANIM));
    frames(2);
    expect(waiting()).toBe(false);
  });

  test.each([
    [GameEngineType.KOTOR, 'longer', true],
    [GameEngineType.TSL, 'shorter', false],
  ])('of two gestures %s waits for the %s', (game, _which, stillWaiting) => {
    G.GameKey = game;
    CutsceneManager.showEntry(line(carth, player, [[carth, GREETING], [mission, WORSHIP]], DLGNode.WAIT_ANIM));
    frames(3);
    expect(waiting()).toBe(true);
    frames(5);
    expect(waiting()).toBe(stillWaiting);
    frames(6);
    expect(waiting()).toBe(false);
  });

  test('a looping pose beside a clip that plays once does not hold a TSL line', () => {
    G.GameKey = GameEngineType.TSL;
    CutsceneManager.showEntry(line(carth, player, [[carth, 1002], [mission, FLIRT]], DLGNode.WAIT_ANIM));
    frames(3);
    expect(waiting()).toBe(true);
    frames(6);
    expect(waiting()).toBe(false);
    expect(mission.animationState.index).toBe(FLIRT);
  });
});
