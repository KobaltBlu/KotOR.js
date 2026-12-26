import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GFFObject } from '@core/resource/GFFObject';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { followParty, followRoster } from '@engine/multiplayer/shared/followParty';
import { partyTopics } from '@engine/multiplayer/shared/partyTopics';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import type { SharedBody } from '@engine/multiplayer/shared/sharedEvents';
import { SharedView } from '@engine/multiplayer/shared/SharedView';
import { GameState } from '@engine/runtime/GameState';

const sword: any = { id: 70, charges: 0, upgrades: 0, properties: [] };
const creature = (id: number, npcId: number): any => ({ id, npcId, equipment: { RIGHTHAND: sword }, save: jest.fn(() => new GFFObject()) });
const player = creature(1, -1);
const hero = creature(9, FIRST_HERO_NUMBER);
let carth: any, juhani: any, manager: any;
let area: Map<number, any>;

beforeEach(() => {
  [carth, juhani] = [creature(2, 2), creature(5, 5)];
  area = new Map();
  manager = {
    party: [player, carth, hero], Player: player, CurrentMembers: [{ memberID: 2 }], MaxPartyCount: 9,
    NPCS: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, { available: i === 2 || i === 5, canSelect: true, template: new GFFObject() }])),
    IsAvailable: (i: number) => manager.NPCS[i].available,
    IsSelectable: (i: number) => manager.NPCS[i].canSelect,
    IsNPCInParty: (i: number) => manager.party.some((c: any) => c.npcId === i),
    GetPartyMemberByNPCId: (i: number) => manager.party.find((c: any) => c.npcId === i),
    RebuildPortraitOrder: () => {},
    RemoveNPCById: jest.fn((i: number) => {
      manager.party = manager.party.filter((c: any) => c.npcId !== i);
      manager.CurrentMembers = manager.CurrentMembers.filter((m: any) => m.memberID !== i);
    }),
    LoadPartyMember: jest.fn(async (index: number) => {
      const { memberID } = manager.CurrentMembers[index];
      manager.party.splice(1, 0, manager.NPCS[memberID].gameObject ?? creature(memberID, memberID));
    }),
  };
  (GameState as any).PartyManager = manager;
  (GameState as any).GameObjectManager = { GetClientObjectById: (id: number) => area.get(id) };
});

const told = (view: SharedView): SharedBody<SharedEvent.Party> | undefined => {
  let body: SharedBody<SharedEvent.Party> | undefined;
  view.update(partyTopics(), (kind, data) => { if(kind === SharedEvent.Party) body = decodeShared(SharedEvent.Party, data); });
  return body;
};
const numbers = () => manager.party.map((c: any) => c.id);

describe('partyTopics', () => {
  it('describes only companions the guest doesn\'t have, with what they wear', () => {
    const view = new SharedView();
    told(view);
    expect(told(view)).toBeUndefined();
    view.items.clear();
    manager.party.push(juhani);
    expect(told(view)!.members.map((m) => [m.id, m.npcId, m.data.length > 0])).toEqual([[2, 2, false], [5, 5, true]]);
    expect([...view.items.keys()]).toEqual([70]);
    expect([...view.companions]).toEqual([2, 5]);
  });

  it('describes one who comes back again, and everyone when the guest has lost track', () => {
    const view = new SharedView();
    told(view);
    manager.party = [player, hero];
    expect(told(view)!.members).toEqual([]);
    manager.party = [player, carth, hero];
    expect(told(view)!.members[0].data.length).toBeGreaterThan(0);
    view.forget('', true);
    expect(told(view)!.members[0].data.length).toBeGreaterThan(0);
  });
});

describe('followParty', () => {
  const file = new GFFObject().getExportBuffer();

  it('brings in who joined and lets go of who left', () => {
    const { joined, isMissing } = followParty({ members: [{ id: 5, npcId: 5, data: file }] });
    expect(numbers()).toEqual([1, 5, 9]);
    expect(joined.map((c) => c.id)).toEqual([5]);
    expect(isMissing).toBe(false);
    expect(manager.RemoveNPCById).toHaveBeenCalledWith(2, true);
    expect(manager.NPCS[2].template).toBe(carth.save.mock.results[0].value);
  });

  it('keeps the one who already stands in the area', () => {
    area.set(5, juhani);
    followParty({ members: [{ id: 2, npcId: 2, data: new Uint8Array(0) }, { id: 5, npcId: 5, data: file }] });
    expect(manager.party).toContain(juhani);
    expect(manager.party).toContain(carth);
    expect(manager.RemoveNPCById).not.toHaveBeenCalled();
  });

  it('says so when it knows nothing about someone', () => {
    expect(followParty({ members: [{ id: 5, npcId: 5, data: new Uint8Array(0) }] }).isMissing).toBe(true);
    expect(numbers()).toEqual([1, 9]);
  });

  it('doesn\'t bring back one who is gone from the area', () => {
    carth.destroyed = true;
    followParty({ members: [] });
    expect(carth.save).not.toHaveBeenCalled();
    expect(manager.RemoveNPCById).toHaveBeenCalledWith(2, false);
  });

  it('knows who can be picked', () => {
    followRoster({ npcId: 7, isAvailable: true, isSelectable: false, data: file });
    expect(manager.NPCS[7]).toMatchObject({ available: true, canSelect: false });
  });
});
