/**
 * Credits in the log, and which item leaves an inventory.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.equipment }));

import { FEEDBACK_CREDITS_GAINED, FEEDBACK_CREDITS_LOST } from '@engine/items/creditsLog';
import { GameObjectInventoryService } from '@engine/module/game-object/GameObjectInventoryService';
import { GameState } from '@engine/runtime/GameState';

const log = jest.fn();
let credits = 0;
let gameKey = 'k1';
let party: any[] = [];
const bag: any[] = [];

function makeHost(inParty: boolean): any {
  const inventory = inParty ? bag : [];
  const host: any = {
    equipment: {}, gold: 0, inventory, isPartyMember: () => inParty, getInventory: () => inventory,
    unequipItem: jest.fn((item: any) => {
      for(const slot of Object.keys(host.equipment)) if(host.equipment[slot] === item) delete host.equipment[slot];
    }),
  };
  host.service = new GameObjectInventoryService(host, {
    getGold: () => credits, addGold: (n: number) => { credits = Math.max(0, credits + n); },
    getGameKey: () => gameKey, getParty: () => party,
  } as any);
  return host;
}

const makeItem = (tag: string): any => ({ getTag: () => tag, getStackSize: () => 1 });

beforeEach(() => {
  log.mockClear();
  credits = 0;
  gameKey = 'k1';
  bag.length = 0;
  Object.assign(GameState as any, {
    FeedbackMessageManager: { SendFeedbackMessage: log },
    PartyManager: { getCurrentPlayer: () => party[0] },
  });
});

describe('credits', () => {
  it('are logged for the player, as much as really changed hands', () => {
    const player = makeHost(true);
    party = [player];
    player.service.addGold(50);
    expect(log).toHaveBeenLastCalledWith(FEEDBACK_CREDITS_GAINED, ['50']);
    player.service.removeGold(80);
    expect(log).toHaveBeenLastCalledWith(FEEDBACK_CREDITS_LOST, ['50']);
    player.service.removeGold(10);
    player.service.addGold(5, false);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('are not logged for anyone else', () => {
    party = [makeHost(true)];
    const thug = makeHost(false);
    thug.service.addGold(20);
    expect(thug.gold).toBe(20);
    expect(log).not.toHaveBeenCalled();
  });
});

describe('taking an item out', () => {
  it('never takes another with the same tag', () => {
    const host = makeHost(false);
    const other = makeItem('medpac');
    host.inventory.push(other);
    expect(host.service.removeItem(makeItem('medpac'))).toBeUndefined();
    expect(host.inventory).toEqual([other]);
  });

  it('takes off what is worn', () => {
    const host = makeHost(false);
    const sword = makeItem('sword');
    host.equipment.RIGHTHAND = sword;
    expect(host.service.removeItem(sword)).toBe(sword);
    expect(host.equipment.RIGHTHAND).toBeUndefined();
    expect(sword.removingFromPossessor).toBe(false);
  });

  it("finds what another party member wears in TSL only", () => {
    const [player, friend] = party = [makeHost(true), makeHost(true)];
    const sword = makeItem('sword');
    friend.equipment.RIGHTHAND = sword;
    expect(player.service.removeItem(sword)).toBeUndefined();
    gameKey = 'k2';
    expect(player.service.removeItem(sword)).toBe(sword);
    expect(friend.unequipItem).toHaveBeenCalledWith(sword);
  });
});
