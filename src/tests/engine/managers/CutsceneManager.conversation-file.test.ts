/**
 * Conversations written out as files, read back and played: when scripts and
 * conditions run, who puts their weapons away, and which angles random shots get.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { DLGCameraAngle } from '@core/enums/dialog/DLGCameraAngle';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { DLGObject } from '@engine/dialog/DLGObject';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { createDialogPseudoRandomState } from '@engine/managers/cutscene/dialogCamera';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { Creature } from '@engine/module/creature/Creature';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const G = GameState as any;
const { RESREF, INT, BYTE, DWORD, CEXOSTRING, CEXOLOCSTRING, LIST } = GFFDataType;

type Fields = [GFFDataType, string, any][];
type Link = { index: number; active?: string };
type Line = { text?: string; script?: string; links?: Link[]; fields?: Fields; anims?: string[] };

function struct(id: number, fields: Fields = []){
  const made = new GFFStruct(id);
  for(const [type, label, value] of fields){ made.addField(new GFFField(type, label)).setValue(value); }
  return made;
}

function list(parent: GFFStruct, label: string, structs: GFFStruct[]){
  const field = parent.addField(new GFFField(LIST, label));
  structs.forEach((child) => field.addChildStruct(child));
}

const link = ({ index, active }: Link, i: number) => struct(i, [[DWORD, 'Index', index], [RESREF, 'Active', active ?? '']]);

function load(file: { root?: Fields; entries: Line[]; replies?: Line[] }): DLGObject {
  const gff = new GFFObject();
  gff.FileType = 'DLG ';
  for(const [type, label, value] of file.root ?? []){ gff.RootNode.addField(new GFFField(type, label)).setValue(value); }
  const lines = (from: Line[], links: string) => from.map((line, i) => {
    const node = struct(i, [[RESREF, 'Script', line.script ?? ''], ...(line.fields ?? [])]);
    list(node, links, (line.links ?? []).map(link));
    list(node, 'AnimList', (line.anims ?? []).map((who, n) => struct(n, [[CEXOSTRING, 'Participant', who], [GFFDataType.WORD, 'Animation', 0]])));
    return node;
  });
  list(gff.RootNode, 'EntryList', lines(file.entries, 'RepliesList'));
  list(gff.RootNode, 'ReplyList', lines(file.replies ?? [], 'EntriesList'));
  list(gff.RootNode, 'StartingList', [link({ index: 0 }, 0)]);
  const dialog = DLGObject.FromBuffer(gff.getExportBuffer(), 'test');
  // The words themselves live in the talk table.
  file.entries.forEach((line, i) => { dialog.entryList[i].getCompiledString = () => line.text ?? ''; });
  (file.replies ?? []).forEach((line, i) => {
    dialog.replyList[i].getCompiledString = () => line.text ?? '';
    dialog.replyList[i].text = line.text ?? '';
  });
  return dialog;
}

let log: string[];
let saved: any;
let owner: any, player: any, guard: any;

function person(tag: string){
  const creature: any = Object.create(Creature.prototype);
  Object.assign(creature, {
    objectType: GameObjectType.Creature, tag, model: {}, position: new Vector3(), combatData: {}, animationState: { index: 0 },
    hideEquippedItemsForDialog: () => log.push(`${tag} disarms`),
    showEquippedItemsAfterDialog(){}, stopOverlayAnimation(){}, FacePoint(){}, lookAt(){}, onEndDialog: () => log.push(`${tag} is told`),
  });
  return creature;
}

beforeEach(() => {
  log = [];
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  saved = { ...['GameKey', 'Mode', 'MenuManager', 'PartyManager', 'NWScript', 'GameObjectManager', 'VideoEffectManager', 'FadeOverlayManager']
    .reduce((all, key) => ({ ...all, [key]: G[key] }), {}) };
  [owner, player, guard] = ['owner', 'player', 'guard'].map(person);
  const menu = { setDialogMode(){}, setEntry(){}, close(){}, setReplies: (r: any[]) => { if(r.length) log.push(`${r.length} replies`); } };
  Object.assign(G, {
    GameKey: GameEngineType.KOTOR, Mode: EngineMode.DIALOG,
    MenuManager: { InGameDialog: menu, InGameComputer: menu, InGameBark: { bark: () => log.push('bubble') } },
    CutsceneManager,
    PartyManager: { party: [player], Player: player, IsPlayerPartyLeader: () => true },
    NWScript: { Load: (name: string): any => ({ name, run: () => { log.push(name); return true; }, setScriptParam(){}, setScriptStringParam(){} }) },
    GameObjectManager: { GetConversationObjectByTag: (tag: string) => [owner, player, guard].find((c) => c.tag === tag) },
    VideoEffectManager: { SetVideoEffect(){} },
    FadeOverlayManager: { FadeIn(){}, EndDialogFade(){} },
  });
  jest.spyOn(EngineModeController, 'SetEngineMode').mockImplementation(() => {});
  jest.spyOn(EngineModeController, 'RestoreEnginePlayMode').mockImplementation(() => {});
  jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ stopDuckingMusicAndAmbientSounds(){} } as any);
  for(const skipped of ['setEntryCamera', 'updateCamera', 'setEntryAnimations', 'setReplyCamera', 'resetDialogIdleAnimations', 'restorePostDialogLeader', 'startReplyFade']){
    jest.spyOn(CutsceneManager as any, skipped).mockImplementation(() => {});
  }
  (CutsceneManager as any).audioEmitter = { stop(){} };
  CutsceneManager.dialogSendAllowed = true;
  CutsceneManager.paused = false;
});

afterEach(() => {
  CutsceneManager.clearOnModuleUnload();
  jest.restoreAllMocks();
  Object.assign(G, saved);
});

function open(dialog: DLGObject){
  dialog.owner = owner;
  dialog.listener = player;
  dialog.speakers = new Map();
  CutsceneManager.dialog = dialog;
  CutsceneManager.owner = owner;
  CutsceneManager.listener = player;
  CutsceneManager.unequipItems = !!dialog.unequipItems;
  CutsceneManager.unequipHeadItem = !!dialog.unequipHeadItem;
  CutsceneManager.dialogUnequippedCreatures = [];
  for(const node of [...dialog.entryList, ...dialog.replyList]){ node.playVoiceOver = (() => {}) as any; }
  return dialog;
}

describe('a bark', () => {
  const bark = (text: string) => open(load({
    root: [[RESREF, 'EndConversation', 'at_end']],
    entries: [{ text, script: 'on_line', links: [{ index: 0 }] }],
    replies: [{ script: 'on_reply' }],
  }));

  it('is over before its own scripts run', () => {
    CutsceneManager.playBarkEntry(bark('Hello').entryList[0]);
    expect(log.filter((l) => !l.includes('told'))).toEqual(['bubble', 'at_end', 'on_line', 'on_reply']);
  });

  it('with nothing to say runs only its own scripts', () => {
    CutsceneManager.playBarkEntry(bark('').entryList[0]);
    expect(log).toEqual(['on_line', 'on_reply']);
  });
});

describe('a line and its replies', () => {
  it('asks which replies there are once, when the line is over', () => {
    const dialog = open(load({
      entries: [{ text: 'Well?', script: 'on_line', links: [{ index: 0, active: 'may_ask' }] }],
      replies: [{ text: 'Yes.', links: [{ index: 0 }] }],
    }));
    CutsceneManager.showEntry(dialog.entryList[0]);
    expect(log).toEqual(['on_line']);
    CutsceneManager.showReplies(dialog.entryList[0]);
    expect(log).toEqual(['on_line', 'may_ask', '1 replies']);
  });

  it('does the same for a blank computer line', () => {
    const dialog = open(load({
      root: [[INT, 'ConversationType', DLGConversationType.COMPUTER]],
      entries: [{ script: 'on_line', links: [{ index: 0, active: 'may_ask' }] }],
      replies: [{ text: 'Log in', links: [{ index: 0 }] }],
    }));
    CutsceneManager.showEntry(dialog.entryList[0]);
    expect(log).toEqual(['on_line']);
    CutsceneManager.showReplies(dialog.entryList[0]);
    expect(log).toEqual(['on_line', 'may_ask', '1 replies']);
  });

  it('disarms people as they take part, once each', () => {
    const dialog = open(load({
      root: [[BYTE, 'UnequipItems', 1]],
      entries: [
        { text: 'One', links: [{ index: 0 }] },
        { text: 'Two', anims: ['guard'], links: [{ index: 0 }] },
      ],
      replies: [{ text: 'Yes.', links: [{ index: 1 }] }],
    }));
    CutsceneManager.showEntry(dialog.entryList[0]);
    expect(log.sort()).toEqual(['owner disarms', 'player disarms']);
    log = [];
    CutsceneManager.showEntry(dialog.entryList[1]);
    expect(log).toEqual(['guard disarms']);
    log = [];
    CutsceneManager.showEntry(dialog.entryList[1]);
    expect(log).toEqual([]);
  });

  it('waits for a missing tag, but not for a missing party member', () => {
    const dialog = open(load({ entries: [{ text: 'One', anims: ['npc1'] }, { text: 'Two', anims: ['nobody'] }] }));
    expect(CutsceneManager.tryBeginEntryParticipants(dialog.entryList[0], false)).toBe(true);
    expect(CutsceneManager.tryBeginEntryParticipants(dialog.entryList[1], false)).toBe(false);
  });

  it('keeps the angle a random reply was first given', () => {
    const random: Fields = [[DWORD, 'CameraAngle', DLGCameraAngle.ANGLE_RANDOM]];
    const dialog = open(load({
      entries: [{ text: 'Well?', links: [{ index: 0 }, { index: 1 }] }],
      replies: [{ text: 'Yes.', fields: random, links: [{ index: 0 }] }, { text: 'No.', fields: [[DWORD, 'CameraAngle', DLGCameraAngle.ANGLE_SPEAKER]], links: [{ index: 0 }] }],
    }));
    CutsceneManager.randomAngles.clear();
    CutsceneManager.dialogCameraPrng = createDialogPseudoRandomState('test');
    CutsceneManager.showReplies(dialog.entryList[0]);
    const first = CutsceneManager.randomAngles.get(dialog.replyList[0]);
    expect(first).toBeDefined();
    expect(CutsceneManager.randomAngles.has(dialog.replyList[1])).toBe(false);
    for(let i = 0; i < 5; i++){ CutsceneManager.showReplies(dialog.entryList[0]); }
    expect(CutsceneManager.randomAngles.get(dialog.replyList[0])).toBe(first);
  });
});
