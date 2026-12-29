/**
 * Who a conversation's speaker and listener tags mean, and which openings are
 * only a bark.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { DLGObject } from '@engine/dialog/DLGObject';
import { DLGNode } from '@engine/dialog/DLGNode';

const state = GameState as any;
const area = {
  gameObjects: [] as any[],
  ensureGameObjectsSorted(){ this.gameObjects.sort((a: any, b: any) => a.position.x - b.position.x); },
};

function place(tag: string, x: number, extra = {}){
  const object = { getTag: () => tag, position: new Vector3(x, 0, 0), area, ...extra } as any;
  area.gameObjects.push(object);
  return object;
}

function dialog(owner: any, type = DLGConversationType.CONVERSATION){
  const dlg = Object.create(DLGObject.prototype) as DLGObject;
  Object.assign(dlg, { owner, speakers: new Map(), conversationType: type, replyList: [], entryList: [] });
  return dlg;
}

const player = { name: 'player' };

beforeEach(() => {
  area.gameObjects = [];
  state.GameKey = GameEngineType.KOTOR;
  state.GameObjectManager = GameObjectManager;
  state.PartyManager = { party: [player] };
  state.CutsceneManager = { playerInTalk: player };
});

describe('objects a conversation names by tag', () => {
  it('takes the closest one, not the first one made', () => {
    const owner = place('owner_npc', 100);
    place('Guard', 0);
    const near = place('guard', 101);
    expect(dialog(owner).getSpeakerByTag('Guard')).toBe(near);
  });

  it('keeps an earlier match unless a later one is much closer', () => {
    const owner = place('owner_npc', 10);
    const first = place('guard', 0);
    place('guard', 14);
    // 10 m away against 4 m: 16 is over the 10 it is compared with.
    expect(dialog(owner).getSpeakerByTag('guard')).toBe(first);
  });

  it('means the owner by the owner\'s own tag', () => {
    place('guard', 1);
    const owner = place('Guard', 2);
    expect(dialog(owner).getSpeakerByTag('GUARD')).toBe(owner);
  });

  it('looks 1000 metres around the owner, but anywhere for an actor', () => {
    const owner = place('owner_npc', 0);
    const far = place('guard', 1500);
    expect(dialog(owner).getSpeakerByTag('guard')).toBeUndefined();
    expect(GameObjectManager.GetConversationObjectByTag('guard', owner)).toBe(far);
  });

  it('finds an always updated object at any distance in TSL only', () => {
    const owner = place('owner_npc', 0);
    const far = place('guard', 1500, { forceAlwaysUpdate: true });
    expect(dialog(owner).getSpeakerByTag('guard')).toBeUndefined();
    state.GameKey = GameEngineType.TSL;
    expect(dialog(owner).getSpeakerByTag('guard')).toBe(far);
  });

  it('looks again for a destroyed speaker in TSL only', () => {
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      area.gameObjects = [];
      state.GameKey = game;
      const owner = place('owner_npc', 0);
      const near = place('guard', 1);
      const dlg = dialog(owner);
      expect(dlg.getSpeakerByTag('guard')).toBe(near);
      near.destroyed = true;
      const other = place('guard', 3);
      expect(dlg.getSpeakerByTag('guard')).toBe(game === GameEngineType.TSL ? other : undefined);
    }
  });
});

describe('a line\'s listener', () => {
  function listener(tag: string){
    const owner = place('owner_npc', 0);
    const node = new DLGNode(dialog(owner));
    node.speakerTag = '';
    node.listenerTag = tag;
    node.initProperties();
    return { owner, heard: node.listener };
  }

  it('is the owner for OWNER and the player for PLAYER, in any case', () => {
    for(const tag of ['OWNER', 'owner']){
      const { owner, heard } = listener(tag);
      expect(heard).toBe(owner);
    }
    expect(listener('PLAYER').heard).toBe(player);
    expect(listener('Player').heard).toBe(player);
  });

  it('is the closest object with any other tag', () => {
    const guard = place('guard', 1);
    expect(listener('Guard').heard).toBe(guard);
  });
});

describe('openings that are only a bark', () => {
  function isBark(type: DLGConversationType, replies: { text: string; entries: any[] }[]){
    const dlg = dialog(undefined, type);
    dlg.replyList = replies as any;
    const node = new DLGNode(dlg);
    node.replies = replies.map((_, index) => ({ index })) as any;
    return node.isBarkDialog();
  }
  const { CONVERSATION, COMPUTER, BARK } = DLGConversationType;
  const closing = [{ text: 'Goodbye.', entries: [] as any[] }];

  it('barks with no reply, or one that leads nowhere, whatever it says', () => {
    expect(isBark(CONVERSATION, [])).toBe(true);
    expect(isBark(CONVERSATION, closing)).toBe(true);
    expect(isBark(CONVERSATION, [{ text: '', entries: [{ index: 0 }] }])).toBe(false);
    expect(isBark(CONVERSATION, [...closing, ...closing])).toBe(false);
  });

  it('opens type 2 in full, and a computer in TSL', () => {
    expect(isBark(BARK, [])).toBe(false);
    expect(isBark(COMPUTER, closing)).toBe(true);
    state.GameKey = GameEngineType.TSL;
    expect(isBark(BARK, closing)).toBe(false);
    expect(isBark(COMPUTER, closing)).toBe(false);
    expect(isBark(CONVERSATION, closing)).toBe(true);
  });
});
