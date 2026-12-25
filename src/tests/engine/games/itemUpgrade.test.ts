/**
 * @jest-environment node
 *
 * Workbench upgrade rules on K1 upgrade.2da / upcrystals.2da rows.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";

function table(rows: Record<number, Record<string, unknown>>) {
  const withIndex: Record<number, Record<string, unknown>> = {};
  for(const [key, row] of Object.entries(rows)) withIndex[Number(key)] = { ...row, __index: Number(key) };
  return { rows: withIndex, getRowByIndex: (i: number) => withIndex[i] };
}

const upgrade = table({
  0: { template: 'g_w_sbrcrstl01', upgradetype: 0 },
  13: { template: 'g_i_upgrade007', upgradetype: 1 },
  16: { template: 'g_i_upgrade001', upgradetype: 4 },
  17: { template: 'g_i_upgrade002', upgradetype: 5 },
});
const upcrystals = table({
  0: { template: 'g_w_sbrcrstl14', longmdlvar: 'g_w_lghtsbr01' },
  4: { template: 'g_w_sbrcrstl18', longmdlvar: 'g_w_lghtsbr02' },
});

const inventory: any[] = [];
const game = { key: 'KOTOR' };
const party: any[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    get GameKey() { return game.key; },
    TwoDAManager: { datatables: new Map<string, unknown>([['upgrade', upgrade], ['upcrystals', upcrystals]]) },
    InventoryManager: { getInventory: () => inventory },
    PartyManager: {
      get party() { return party; },
      get Player() { return party[1]; },
    },
    Module: undefined as unknown,
  },
}));

import {
  UpgradeCategory,
  collectUpgradableItems,
  findUpgradeRowForType,
  getUpcrystalItemTemplate,
  listCompatibleComponents,
} from "@engine/games/itemUpgrade";

import { setMultiplayerRole, setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";

/** An item whose upgrade property maps it into a category, with a tag. */
function item(tag: string, upgradeRow: number): any {
  return { getTag: () => tag, properties: [{ upgradeType: upgradeRow }], getName: () => tag };
}

function creature(equipped: Record<number, any>): any {
  return { getItemInSlot: (slot: number) => equipped[slot] };
}

describe('item upgrade rules', () => {
  it('finds the single upgrade row of a slot type', () => {
    expect(findUpgradeRowForType(4)).toBe(16);
    expect(findUpgradeRowForType(1)).toBe(13);
    expect(findUpgradeRowForType(9)).toBe(-1);
  });

  it('reads the colour crystal item a crystal row stands for', () => {
    expect(getUpcrystalItemTemplate(4)).toBe('g_w_sbrcrstl18');
    expect(getUpcrystalItemTemplate(-1)).toBe('');
  });

  it('lists equipped items first, the player before the party, then the inventory', () => {
    const blaster = item('g_w_blstrpstl01', 16);
    const pcRifle = item('g_w_blstrrfl01', 16);
    const npcPistol = item('g_w_hvyblstr01', 17);
    const sword = item('g_w_lngswrd01', 13);
    inventory.splice(0, inventory.length, blaster, sword);
    party.splice(0, party.length, creature({ 16: npcPistol }), creature({ 16: pcRifle }));

    const ranged = collectUpgradableItems(UpgradeCategory.RANGED);
    expect(ranged.map((s) => s.item)).toEqual([pcRifle, npcPistol, blaster]);
    expect(ranged[0].equipped).toBe(true);
    expect(ranged[0].equipSlot).toBe(16);
    expect(ranged[2].equipped).toBe(false);
  });

  it('lists only what this player\'s own characters wear when others play too', () => {
    const mine = item('g_w_blstrpstl01', 16);
    const theirs = item('g_w_blstrrfl01', 16);
    const companions = item('g_w_hvyblstr01', 17);
    const hostHero = { ...creature({ 16: mine }), id: 1, npcId: -1 };
    const guestHero = { ...creature({ 16: theirs }), id: 2, npcId: 1000 };
    const companion = { ...creature({ 16: companions }), id: 3, npcId: 0 };
    const listed = () => collectUpgradableItems(UpgradeCategory.RANGED).map((s) => s.item);
    inventory.splice(0, inventory.length);
    try{
      setMultiplayerRole('host');
      party.splice(0, party.length, hostHero, companion, guestHero);
      expect(listed()).toEqual([companions, mine]);
      setRemoteCreatures([3]);
      expect(listed()).toEqual([mine]);
      setMultiplayerRole('guest');
      party.splice(0, party.length, guestHero, hostHero, companion);
      expect(listed()).toEqual([theirs]);
    }finally{
      setMultiplayerRole('single');
    }
  });

  it('opens the K1 colour crystal list on the installed crystal, with no empty row', () => {
    const saber: any = { getTag: () => 'g_w_lghtsbr01', getName: () => 'Lightsaber', baseItemId: 8, upgradeLevel: 0 };
    const installed: any = { getTag: () => 'g_w_sbrcrstl14', getName: () => 'Blue crystal' };
    const red: any = { getTag: () => 'g_w_sbrcrstl18', getName: () => 'Red crystal' };
    inventory.splice(0, inventory.length, red);
    const slots: any[] = [
      { info: {}, upgradeRow: -1, templateTag: '' },
      { info: { isCrystal: true }, upgradeRow: 0, templateTag: 'g_w_sbrcrstl14', component: installed },
      { info: {}, upgradeRow: -1, templateTag: '' },
    ];
    const choices = listCompatibleComponents(saber, UpgradeCategory.LIGHTSABER, 1, slots);
    expect(choices.map((c) => [c.item, c.rowIndex, c.isRemove])).toEqual([
      [installed, 0, false],
      [red, 4, false],
    ]);
  });

  describe('TSL', () => {
    afterEach(() => { game.key = 'KOTOR'; });

    it('lists the colour crystals with no empty row, skipping the installed one', () => {
      game.key = 'TSL';
      const saber: any = { getTag: () => 'g_w_lghtsbr01', getName: () => 'Lightsaber', baseItemId: 8, upgradeLevel: 1 };
      const installed: any = { getTag: () => 'g_w_sbrcrstl14', getName: () => 'Blue crystal' };
      const blue: any = { getTag: () => 'g_w_sbrcrstl14', getName: () => 'Blue crystal' };
      const red: any = { getTag: () => 'g_w_sbrcrstl18', getName: () => 'Red crystal' };
      inventory.splice(0, inventory.length, blue, red);
      const slots: any[] = [
        { info: {}, upgradeRow: -1, templateTag: '' },
        { info: { isCrystal: true }, upgradeRow: -1, templateTag: '', component: installed },
      ];
      const choices = listCompatibleComponents(saber, UpgradeCategory.LIGHTSABER, 1, slots);
      expect(choices.map((c) => [c.item, c.isRemove])).toEqual([
        [installed, false],
        [red, false],
      ]);
    });

    it('lists weapon components above the item level greyed instead of hiding them', () => {
      game.key = 'TSL';
      const rifle: any = { getTag: () => 'w_blstrrfl', getName: () => 'Rifle', upgradeLevel: 1 };
      const scope: any = { getTag: () => 'g_i_upgrade001', getName: () => 'Scope', upgradeLevel: 3 };
      inventory.splice(0, inventory.length, scope);
      const slots: any[] = [{ info: {}, upgradeRow: -1, templateTag: '' }];
      const choices = listCompatibleComponents(rifle, UpgradeCategory.RANGED, 0, slots);
      expect(choices.map((c) => [c.item, c.isRemove, !!c.locked])).toEqual([
        [undefined, true, false],
        [scope, false, true],
      ]);
    });
  });
});
