/**
 * Party members count as the Player faction for reputation, and the Player
 * faction shares one value with each other faction. On Tatooine the Sand
 * People disguise raises that value; HK-47 (template faction Friendly_1) must
 * be covered by it, and a loaded save must not split it in two.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { FactionManager } from '@engine/managers/FactionManager';
import { Faction } from '@engine/world/Faction';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const PLAYER = 0, FRIENDLY_1 = 2, TUSKAN = 7, COUNT = 8;

function faction(id: number){
  const f = new Faction();
  f.id = id;
  f.initReputations(COUNT, 100);
  return f;
}

function creature(factionId: number, inParty = false): any {
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    faction: FactionManager.factions.get(factionId),
    isPartyMember: () => inParty,
  };
}

function placeable(factionId: number): any {
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable,
    faction: FactionManager.factions.get(factionId),
  };
}

beforeEach(() => {
  FactionManager.factions.clear();
  for(let i = 0; i < COUNT; i++) FactionManager.factions.set(i, faction(i));
  FactionManager.FACTION_COUNT = COUNT;
  // Sand People hate the player side and Friendly_1 alike.
  FactionManager.factions.get(TUSKAN)!.setReputation(PLAYER, 0);
  FactionManager.factions.get(TUSKAN)!.setReputation(FRIENDLY_1, 0);
  FactionManager.factions.get(PLAYER)!.setReputation(TUSKAN, 0);
});

describe('FactionManager.GetReputation', () => {
  it('reads a party member as the Player faction', () => {
    const tusken = creature(TUSKAN);
    const hk = creature(FRIENDLY_1, true);
    FactionManager.factions.get(TUSKAN)!.setReputation(PLAYER, 50);
    expect(FactionManager.GetReputation(tusken, hk)).toBe(50);
    FactionManager.factions.get(PLAYER)!.setReputation(TUSKAN, 50);
    expect(FactionManager.GetReputation(hk, tusken)).toBe(50);
  });

  it('keeps the template faction for creatures outside the party', () => {
    const tusken = creature(TUSKAN);
    const droid = creature(FRIENDLY_1, false);
    FactionManager.factions.get(TUSKAN)!.setReputation(PLAYER, 50);
    expect(FactionManager.GetReputation(tusken, droid)).toBe(0);
  });

  it('party members always like each other', () => {
    const pc = creature(PLAYER, true);
    const hk = creature(FRIENDLY_1, true);
    FactionManager.factions.get(PLAYER)!.setReputation(FRIENDLY_1, 0);
    expect(FactionManager.GetReputation(pc, hk)).toBe(100);
  });

  it('only a creature looking at a party member sees the Player faction', () => {
    const door = placeable(TUSKAN);
    const hk = creature(FRIENDLY_1, true);
    FactionManager.factions.get(TUSKAN)!.setReputation(PLAYER, 50);
    expect(FactionManager.GetReputation(door, hk)).toBe(0);
  });

  it('an object always likes itself', () => {
    const tusken = creature(TUSKAN);
    FactionManager.factions.get(TUSKAN)!.setReputation(TUSKAN, 0);
    expect(FactionManager.GetReputation(tusken, tusken)).toBe(100);
  });
});

describe('FactionManager.linkPlayerReputations', () => {
  it('makes each faction share the Player faction value', () => {
    FactionManager.factions.get(PLAYER)!.setReputation(TUSKAN, 50);
    FactionManager.linkPlayerReputations();
    expect(FactionManager.factions.get(TUSKAN)!.getReputation(PLAYER)).toBe(50);
    FactionManager.factions.get(TUSKAN)!.adjustReputation(PLAYER, -50);
    expect(FactionManager.factions.get(PLAYER)!.getReputation(TUSKAN)).toBe(0);
  });
});
