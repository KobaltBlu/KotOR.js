/**
 * @jest-environment node
 *
 * Workbench upgrade rules on K1 upgrade.2da / upcrystals.2da rows.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

function table(rows: Record<number, Record<string, unknown>>) {
  const withIndex: Record<number, Record<string, unknown>> = {};
  for(const [key, row] of Object.entries(rows)) withIndex[Number(key)] = { ...row, __index: Number(key) };
  return { rows: withIndex, getRowByIndex: (i: number) => withIndex[i] };
}

const upgrade = table({
  0: { template: 'g_w_sbrcrstl01', upgradetype: 0 },
  2: { template: 'g_w_sbrcrstl03', upgradetype: 0 },
  5: { template: 'g_w_sbrcrstl06', upgradetype: 0 },
  13: { template: 'g_i_upgrade007', upgradetype: 1 },
  16: { template: 'g_i_upgrade001', upgradetype: 4 },
  17: { template: 'g_i_upgrade002', upgradetype: 5 },
});
const tslUpgrade = table({
  23: { template: 'kas25_wookcrysta', upgradetype: 0 },
  66: { template: 'um_counter_2', upgradetype: 7 },
  99: { template: 'qcrystal_3_0', upgradetype: 0 },
  184: { template: 'u_a_over_13', upgradetype: 10 },
  279: { template: 'u_r_targ_03', upgradetype: 4 },
  322: { template: 'u_m_grip_01', upgradetype: 7 },
  355: { template: 'u_m_cell_04', upgradetype: 9 },
});
/** Named in the table, but without an item file. */
const noItem = ['kas25_wookcrysta', 'um_counter_2'];
const upcrystals = table({
  0: { template: 'g_w_sbrcrstl14', longmdlvar: 'g_w_lghtsbr01' },
  4: { template: 'g_w_sbrcrstl18', longmdlvar: 'g_w_lghtsbr02' },
});

const inventory: any[] = [];
const game = { key: 'KOTOR' };
const party: any[] = [];
/** Recruited companions by number. */
const npcs: Record<number, any> = {};
const switchedPlayer = { npc: -1 };
const exported: any[] = [];
const FromResRef = (resRef: string) => noItem.includes(resRef) ? undefined : ({ getTag: () => resRef, getName: () => resRef, setUpgradeSlot: () => {} });

/** A companion built from a stored template: wears what the template lists. */
class StoredCreature {
  npcId = -1;
  equipment: Record<number, any> = {};
  constructor(public template: any){}
  load(){ this.equipment = { ...this.template.equipped }; }
  save(){ return { equipped: { ...this.equipment } }; }
  getItemInSlot(slot: number){ return this.equipment[slot]; }
}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    get GameKey() { return game.key; },
    TwoDAManager: { datatables: new Map<string, unknown>([['upgrade', upgrade], ['upcrystals', upcrystals]]) },
    InventoryManager: { getInventory: () => inventory },
    PartyManager: {
      get party() { return party; },
      get Player() { return party[1]; },
      NPCS: npcs,
      get SwitchedPlayerNPC() { return switchedPlayer.npc; },
      GetLiveNPCObject: (): undefined => undefined,
      findSpawnedNPC: (): undefined => undefined,
      TemplateWithoutObjectIds: (template: any) => template,
      ExportPartyMemberTemplate: (npcId: number, template: any) => { exported.push([npcId, template]); },
    },
    Module: { Area: { get Creature(){ return StoredCreature; }, Item: { FromResRef } } },
  },
}));

import { GameState } from "@engine/runtime/GameState";
import {
  UpgradeCategory,
  buildSessionSlots,
  collectUpgradableItems,
  findUpgradeRowForType,
  getUpcrystalItemTemplate,
  getSlotInfos,
  listCompatibleComponents,
} from "@engine/games/itemUpgrade";
import { releaseStoredCompanions, storeCompanionGear } from "@engine/games/companionGear";

import { setMultiplayerRole, setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";

/** An item whose upgrade property maps it into a category, with a tag. */
function item(tag: string, upgradeRow: number): any {
  return { getTag: () => tag, properties: [{ upgradeType: upgradeRow }], getName: () => tag, upgradeLevel: 1, baseItem: { itemType: 4 } };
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

  it('puts each installed power crystal in a slot of its own', () => {
    const lightsaber = (...rows: number[]): any => ({
      ...item('g_w_lghtsbr01', 0),
      hasUpgradeBit: (row: number) => rows.includes(row),
    });
    const powerRows = (saber: any) => buildSessionSlots(saber, UpgradeCategory.LIGHTSABER)
      .filter((s) => !s.info.isCrystal).map((s) => s.upgradeRow);
    expect(powerRows(lightsaber(2, 5))).toEqual([2, 5]);
    expect(powerRows(lightsaber(5))).toEqual([5, -1]);
    expect(powerRows(lightsaber())).toEqual([-1, -1]);
  });

  it('shows the crystal picture in the three empty crystal slots of a TSL saber', () => {
    game.key = 'TSL';
    const icons = getSlotInfos(UpgradeCategory.LIGHTSABER).map((slot) => slot.emptyIcon);
    game.key = 'KOTOR';
    expect(icons).toEqual(['i_powerc', 'i_powerc', 'i_powerc', 'i_lens', 'i_emitter', 'i_lsenergy']);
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
    party.splice(0, party.length, Object.assign(creature({ 16: npcPistol }), { npcId: 0 }), creature({ 16: pcRifle }));
    npcs[0] = { available: true, canSelect: true };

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
    npcs[0] = { available: true, canSelect: true };
    try{
      setMultiplayerRole('host');
      party.splice(0, party.length, companion, hostHero, guestHero);
      expect(listed()).toEqual([mine, companions]);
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

  describe('companions left behind', () => {
    const pistol = item('g_w_hvyblstr01', 17);
    const rifle = item('g_w_blstrrfl01', 16);

    beforeEach(() => {
      inventory.splice(0);
      party.splice(0, party.length, Object.assign(creature({}), { npcId: 0 }), creature({}));
      for(const key of Object.keys(npcs)) delete npcs[Number(key)];
      npcs[3] = { available: true, canSelect: false, template: { equipped: { 16: pistol } } };
      npcs[5] = { available: true, canSelect: true, template: { equipped: { 16: rifle } } };
      npcs[6] = { available: false, canSelect: true, template: { equipped: { 16: item('g_w_blstrpstl01', 16) } } };
      releaseStoredCompanions();
      exported.length = 0;
    });
    afterEach(() => { game.key = 'KOTOR'; switchedPlayer.npc = -1; });

    const listed = () => collectUpgradableItems(UpgradeCategory.RANGED).map((s) => s.item);

    it('offers their gear: K1 only from those who can be picked, TSL from all recruited', () => {
      expect(listed()).toEqual([rifle]);
      game.key = 'TSL';
      expect(listed()).toEqual([pistol, rifle]);
    });

    it('offers only the active party in TSL while a companion is played', () => {
      game.key = 'TSL';
      switchedPlayer.npc = 3;
      expect(listed()).toEqual([]);
      game.key = 'KOTOR';
      expect(listed()).toEqual([rifle]);
    });

    it('keeps the changed gear in their stored template', () => {
      const wearer: any = collectUpgradableItems(UpgradeCategory.RANGED)[0].creature;
      const upgraded = item('g_w_blstrrfl01', 16);
      wearer.equipment[16] = upgraded;
      storeCompanionGear(wearer);
      expect(npcs[5].template.equipped[16]).toBe(upgraded);
      expect(exported).toEqual([[5, npcs[5].template]]);
      releaseStoredCompanions();
      expect(listed()).toEqual([upgraded]);
    });
  });

  it('looks in the second weapon set and skips claws and hide in TSL only', () => {
    const inSlots = Object.fromEntries([0x10, 0x4000, 0x20000, 0x40000, 0x80000].map((slot) => [slot, item('s' + slot, 16)]));
    inventory.splice(0);
    for(const key of Object.keys(npcs)) delete npcs[Number(key)];
    party.splice(0, party.length, undefined, creature(inSlots));
    const slots = () => collectUpgradableItems(UpgradeCategory.RANGED).map((s) => s.equipSlot);
    expect(slots()).toEqual([0x10, 0x4000, 0x20000]);
    game.key = 'TSL';
    expect(slots()).toEqual([0x10, 0x40000, 0x80000]);
    game.key = 'KOTOR';
  });

  describe('TSL', () => {
    afterEach(() => { game.key = 'KOTOR'; });

    it('puts the installed colour crystal in the lightsaber crystal slot', () => {
      game.key = 'TSL';
      const saber: any = { getTag: () => 'g_w_lghtsbr02', getName: () => 'Lightsaber', baseItemId: 8, getUpgradeSlot: () => -1 };
      const slots = buildSessionSlots(saber, UpgradeCategory.LIGHTSABER);
      const crystal = slots.find((s) => s.info.isCrystal);
      expect(crystal?.component?.getTag()).toBe('g_w_sbrcrstl18');
      const choices = listCompatibleComponents(saber, UpgradeCategory.LIGHTSABER, slots.indexOf(crystal!), slots);
      expect(choices[0].item).toBe(crystal!.component);
      expect(choices[0].label).toBe('g_w_sbrcrstl18');
    });

    describe('an item from a save that kept only the low byte of its upgrades', () => {
      const tables = GameState.TwoDAManager.datatables as Map<string, unknown>;
      beforeEach(() => { tables.set('upgrade', tslUpgrade); });
      afterEach(() => { tables.set('upgrade', upgrade); });

      const fitted = (rows: number[], category: UpgradeCategory) => {
        game.key = 'TSL';
        const upgraded: any = {
          getTag: () => 'item',
          getUpgradeSlot: (i: number) => rows[i] ?? -1,
          setUpgradeSlot: (i: number, row: number) => { rows[i] = row; },
        };
        return buildSessionSlots(upgraded, category).map((s) => s.component?.getTag());
      };

      it('shows the components that were fitted', () => {
        const blaster = [23, -1, -1];
        expect(fitted(blaster, UpgradeCategory.RANGED)).toEqual(['u_r_targ_03', undefined, undefined]);
        expect(blaster[0]).toBe(279);

        const sword = [66, -1, 99];
        expect(fitted(sword, UpgradeCategory.MELEE)).toEqual(['u_m_grip_01', undefined, 'u_m_cell_04']);
        expect(sword).toEqual([322, -1, 355]);
      });

      it('leaves components alone whose row was kept whole', () => {
        const armour = [184, -1];
        expect(fitted(armour, UpgradeCategory.ARMOR)).toEqual(['u_a_over_13', undefined]);
        expect(armour).toEqual([184, -1]);
        const blaster = [279, -1, -1];
        expect(fitted(blaster, UpgradeCategory.RANGED)[0]).toBe('u_r_targ_03');
        expect(blaster[0]).toBe(279);
      });
    });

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
