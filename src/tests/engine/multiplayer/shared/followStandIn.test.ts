import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { GFFObject } from '@core/resource/GFFObject';
import { followStandIn } from '@engine/multiplayer/shared/followStandIn';
import { standInTopic } from '@engine/multiplayer/shared/partyTopics';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { SharedView } from '@engine/multiplayer/shared/SharedView';

const blade: any = { id: 70, charges: 0, upgrades: 0, properties: [] };
const creature = (id: number, npcId: number): any => ({ id, npcId, equipment: { RIGHTHAND: blade }, save: () => new GFFObject(), destroy: jest.fn() });
const droid = creature(471, 8);
const player = creature(1, -1);
const companion = creature(2, 2);
let manager: any;
let area: Map<number, any>;

beforeEach(() => {
  area = new Map();
  manager = {
    // On a guest someone else may lead than on the host.
    party: [companion, player], Player: player, NPCS: { 8: { template: undefined } },
    SwitchPlayerCharacter: jest.fn((npcId: number) => { if(!manager.NPCS[npcId].available) return undefined; manager.party[0] = manager.Player = creature(471, npcId); return manager.Player; }),
  };
  (GameState as any).PartyManager = manager;
  (GameState as any).GameObjectManager = { GetClientObjectById: (id: number) => area.get(id), RemoveObjectById: (id: number) => area.delete(id) };
});

const news = (view = new SharedView()) => {
  const sent: Uint8Array[] = [];
  view.update([standInTopic(droid)], (_kind, data) => sent.push(data));
  return sent.map((data) => decodeShared(SharedEvent.StandIn, data));
};

describe('a companion who plays the main character\'s part', () => {
  it('is described to a guest once, with what they wear', () => {
    const view = new SharedView();
    expect(news(view).map(({ id, npcId, data }) => [id, npcId, data.length > 0])).toEqual([[471, 8, true]]);
    expect(news(view)).toEqual([]);
    expect([...view.items.keys()]).toEqual([70]);
  });

  it('takes the place of the main character and of no one else', () => {
    expect(followStandIn(news()[0])?.id).toBe(471);
    expect(manager.party.map((c: any) => c.id)).toEqual([471, 2]);
    expect(manager.NPCS[8].template).toBeInstanceOf(GFFObject);
  });

  it('is there only once when they already stood in the area', () => {
    const before = creature(471, -1);
    area.set(471, before);
    followStandIn(news()[0]);
    expect(before.destroy).toHaveBeenCalled();
    expect(area.has(471)).toBe(false);
  });
});
