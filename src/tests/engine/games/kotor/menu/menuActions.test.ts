/**
 * Equipment, inventory, party selection and store screens: what a press on a
 * row or a button does, in both games.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { FeedbackOption } from '@engine/enums/engine/FeedbackOption';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { Item } from '@engine/module/Item';
import { GUIListBox } from '@engine/gui/GUIListBox';
import { GUIItemNone } from '@engine/gui/proto-item/GUIItemNone';
import { GUIItemEquipped } from '@engine/gui/proto-item/GUIItemEquipped';
import { Mouse } from '@engine/controls/Mouse';
import { PartyManager } from '@engine/managers/PartyManager';
import { getInventoryItemCanUse } from '@engine/games/inventoryMenu';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { MenuTop as TSLMenuTop } from '@engine/games/tsl/menu/MenuTop';
import { MenuInventory } from '@engine/games/kotor/menu/MenuInventory';
import { MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';
import { MenuPartySelection as TSLMenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';
import { MenuStore } from '@engine/games/kotor/menu/MenuStore';
import { MenuStore as TSLMenuStore } from '@engine/games/tsl/menu/MenuStore';

const gs = GameState as any;

const control = () => ({
  shown: true,
  text: '',
  color: [0, 0, 0],
  hover: false,
  disableSelection: false,
  defaultColor: { r: 0, g: 0.6, b: 1, setRGB(r: number, g: number, b: number){ Object.assign(this, { r, g, b }); } },
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  setText(text: string){ this.text = text; },
  setTextColor(...color: number[]){ this.color = color; },
  setItem(){},
  setBorderColor(){},
  addEventListener(){ return this; },
  isVisible(){ return this.shown; },
});

const item = (fields: any = {}) => {
  const it = Object.create(Item.prototype) as any;
  const { base, ...rest } = fields;
  Object.defineProperty(it, 'baseItem', { value: { equipableSlots: 0, itemType: 0, ...base } });
  return Object.assign(it, { objectType: GameObjectType.Item, properties: [], getPropertyDescription: () => 'about', getStackSize: () => 1, getTag: () => 'tag' }, rest);
};

let fromStringRef: jest.Mock;
let showConfirmDialog: jest.Mock;
let showConfirmString: jest.Mock;

beforeEach(() => {
  gs.GameKey = GameEngineType.KOTOR;
  gs.module = { filename: 'danm13' };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: id === 42020 || id === 41985 ? 'over <CUSTOM0>' : 'text' + id }) };
  fromStringRef = jest.fn();
  showConfirmDialog = jest.fn();
  showConfirmString = jest.fn();
  gs.MenuManager = { InGameConfirm: { fromStringRef, showConfirmDialog, showConfirmString } };
  gs.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => false };
  gs.PartyManager = PartyManager;
  PartyManager.party = [];
});

describe('double click on a list row', () => {
  const list = () => {
    const box = Object.create(GUIListBox.prototype) as any;
    box.bitFlags = {};
    box.protoClickSelects = true;
    box.children = [{ node: 'a' }, { node: 'b' }];
    box.select = function(row: any){ this.selectionIndex = this.children.indexOf(row); };
    box.onActivated = jest.fn();
    return box;
  };

  it('acts on the row, where a single click only selects it', () => {
    const box = list();
    Mouse.doubleClick = false;
    box.clickRow(box.children[1]);
    expect(box.onActivated).not.toHaveBeenCalled();
    Mouse.doubleClick = true;
    box.clickRow(box.children[1]);
    Mouse.doubleClick = false;
    expect(box.onActivated).toHaveBeenCalledWith('b', box.children[1], 1);
  });
});

describe('equipment screen', () => {
  const rowsWith = (hide: boolean) => {
    const usable = item({ name: 'usable' });
    const clash = item({ name: 'clash' });
    const refused = item({ name: 'refused' });
    const sword = item({ base: { weaponWield: 2, equipableSlots: 0x30 } });
    // Proficiency comes from the base item's feats.
    Object.assign(usable.baseItem, { equipableSlots: 0x30, weaponWield: 2 });
    Object.assign(clash.baseItem, { equipableSlots: 0x30, weaponWield: 4 });
    Object.assign(refused.baseItem, { equipableSlots: 0x30, weaponWield: 2, requiredFeat0: 43 });
    const hero = {
      GetItemInSlot: (slot: number) => slot === Slot.RIGHTHAND ? sword : undefined,
      getHasFeat: () => false, getRace: () => 6, classes: [] as any[], getGoodEvil: () => 50,
    };
    PartyManager.party = [hero] as any;
    gs.InventoryManager = { getInventory: () => [usable, clash, refused] };
    gs.FeedbackMessageManager = { GetFeedbackTypeEnabled: (type: number) => hide && type === FeedbackOption.HideUnequippable };
    const menu = new MenuEquipment() as any;
    const rows: any[] = [];
    menu.LB_ITEMS = { children: rows, mutate: (fn: any) => fn({ clear(){ rows.length = 0; }, add(node: any){ rows.push(node); } }) };
    menu.populateItemList(Slot.LEFTHAND, false);
    expect(rows[0]).toBeInstanceOf(GUIItemNone);
    return rows.slice(1).map((row) => [row.name, row.equipCanUse]);
  };

  it('lists what can\'t be equipped unless the option hides it; a clash with the other hand stays', () => {
    expect(rowsWith(false)).toEqual([['usable', 1], ['clash', 3], ['refused', 2]]);
    expect(rowsWith(true)).toEqual([['usable', 1], ['clash', 3]]);
  });

  it('ignores the change-character key while an item is chosen, off the ship too', () => {
    for(const Menu of [MenuEquipment, TSLMenuEquipment]){
      const menu = new Menu() as any;
      expect(menu.nextCrewMember()).toBe(false);
      menu.equipmentSelectionActive = true;
      expect(menu.nextCrewMember()).toBe(true);
    }
  });

  it('TSL: puts its arrows and the menu bar\'s change buttons away while an item is chosen', () => {
    gs.GameKey = GameEngineType.TSL;
    gs.module = { filename: '003EBO' };
    PartyManager.party = [{}, {}] as any;
    const top = new TSLMenuTop() as any;
    top.BTN_CHANGE2 = control();
    top.BTN_CHANGE3 = control();
    const menu = new TSLMenuEquipment() as any;
    menu.manager = { MenuTop: top };
    menu.BTN_PREVNPC = control();
    menu.BTN_NEXTNPC = control();
    const shown = () => [menu.BTN_PREVNPC, menu.BTN_NEXTNPC, top.BTN_CHANGE2, top.BTN_CHANGE3].map((b) => b.shown);

    menu.equipmentSelectionActive = true;
    menu.updatePartyMemberButtons();
    expect(shown()).toEqual([false, false, false, false]);
    menu.equipmentSelectionActive = false;
    menu.updatePartyMemberButtons();
    expect(shown()).toEqual([true, true, true, false]);
  });

  it('drops the character\'s orders for new equipment, and in a fight goes back to a plain attack', async () => {
    const foe = {};
    const hero: any = {
      GetItemInSlot: (): any => undefined, equipItem: jest.fn(async () => {}), attackCreature: jest.fn(),
      clearAllActions: jest.fn(), combatRound: { attackTarget: foe, clearActions: jest.fn() }, combatData: { combatState: false },
    };
    PartyManager.party = [hero];
    const menu = new MenuEquipment() as any;
    Object.assign(menu, { equipmentSelectionActive: true, slot: Slot.RIGHTHAND, showCantEquipMessage: jest.fn(), updateInventoryDisplay: jest.fn() });
    const pick = (equipCanUse: number) => menu.previewEquipSelection(Object.assign(item({ base: { weaponSize: 3 } }), { equipCanUse }));
    await pick(2);
    expect(hero.clearAllActions).not.toHaveBeenCalled();
    await pick(1);
    expect(hero.clearAllActions).toHaveBeenCalledWith(true);
    expect(hero.combatRound.clearActions).toHaveBeenCalledTimes(1);
    expect(hero.attackCreature).not.toHaveBeenCalled();
    hero.combatData.combatState = true;
    await pick(1);
    expect(hero.attackCreature.mock.calls).toEqual([[foe]]);

    // Backing out counts only when something had changed.
    hero.unequipSlot = jest.fn();
    await menu.revertPreview();
    expect(hero.attackCreature).toHaveBeenCalledTimes(1);
    hero.GetItemInSlot = () => ({});
    await menu.revertPreview();
    expect(hero.attackCreature).toHaveBeenCalledTimes(2);
  });

  it('TSL: refuses a two-handed weapon when the left hand is locked', async () => {
    const equipItem = jest.fn(async () => {});
    const hero: any = { GetItemInSlot: (): any => undefined, equipItem, clearAllActions: jest.fn(), creatureAppearance: { equipslotslocked: Slot.LEFTHAND } };
    PartyManager.party = [hero];
    const refusal = async (Menu: any, slot: number, weaponSize: number) => {
      const menu = new Menu() as any;
      menu.equipmentSelectionActive = true;
      menu.slot = slot;
      menu.showCantEquipMessage = jest.fn();
      menu.updateInventoryDisplay = jest.fn();
      const weapon = item({ base: { weaponSize } });
      weapon.equipCanUse = 1;
      await menu.previewEquipSelection(weapon);
      return menu.showCantEquipMessage.mock.calls[0];
    };
    expect(await refusal(TSLMenuEquipment, Slot.RIGHTHAND, 4)).toEqual([true, 125569]);
    expect(await refusal(TSLMenuEquipment, Slot.RIGHTHAND2, 4)).toEqual([true, 125569]);
    expect(equipItem).not.toHaveBeenCalled();
    expect(await refusal(TSLMenuEquipment, Slot.RIGHTHAND, 3)).toEqual([false]);
    expect(await refusal(MenuEquipment, Slot.RIGHTHAND, 4)).toEqual([false]);
    hero.creatureAppearance.equipslotslocked = -1;
    expect(await refusal(TSLMenuEquipment, Slot.RIGHTHAND, 4)).toEqual([false]);
  });
});

describe('inventory Use button', () => {
  it('is greyed for an item that can\'t be used, and pressing it still says why, even mid-round', () => {
    PartyManager.party = [{ isHostileCombatEngaged: () => true, instantItemCooldownMs: 500 }] as any;
    const menu = new MenuInventory() as any;
    menu.BTN_USEITEM = control();
    menu.selected = item({ inventoryCanUse: 0, inventoryDenyStrRef: 42485 });
    menu.UpdateSelected();
    expect(menu.BTN_USEITEM.disableSelection).toBe(false);
    expect(menu.BTN_USEITEM.color).toEqual([0.5, 0.5, 0.5]);
    menu.useSelectedItem();
    expect(fromStringRef).toHaveBeenLastCalledWith(42485);

    // One that can be used waits for the last one's turn to pass.
    menu.selected = item({ inventoryCanUse: 1 });
    menu.UpdateSelected();
    expect(menu.BTN_USEITEM.color).toEqual([0.5, 0.5, 0.5]);
    menu.useSelectedItem();
    expect(fromStringRef).toHaveBeenLastCalledWith(42409);
    PartyManager.party[0].instantItemCooldownMs = 0;
    menu.update(0);
    expect(menu.BTN_USEITEM.color).toEqual([0, 0.6, 1]);
  });

  it('has its own full-health text in TSL, where a droid may use a squad kit regardless', () => {
    const kit = item({ base: { itemType: 0x2f } });
    const member = (race: number): any => ({ getRace: () => race, getHP: () => 10, getMaxHP: () => 10, classes: [], getHasFeat: () => true });
    PartyManager.party = [member(6)];
    expect(getInventoryItemCanUse(member(6), kit, false, false).denyStrRef).toBe(48494);
    expect(getInventoryItemCanUse(member(6), kit, false, true).denyStrRef).toBe(48731);
    expect(getInventoryItemCanUse(member(5), kit, false, true).canUse).toBe(1);
  });
});

describe('party selection', () => {
  const companion = (npcId: number): any => ({ npcId, clearVisibleList(){} });
  const hero = (): any => ({ npcId: -1, isPlayer: true, clearVisibleList(){} });
  let menu: any;

  const open = (Menu: any) => {
    menu = new Menu();
    menu.slotState = [0, 1, 2].map((i) => ({ canToggle: true, pendingSelected: i === 0, forced: false, partyIndex: -1 }));
    for(const name of ['LBL_NPC_NAME', 'LBL_NPC_LEVEL', 'LBL_3D', 'BTN_ACCEPT']) menu[name] = control();
    menu.getControlByName = (): any => undefined;
    menu.updatePreview = jest.fn(async () => {});
    menu.getNPCCreatureForInfo = (id: number) => ({
      getName: () => 'npc' + id, getFullName: () => 'npc' + id, getMainClass: (): any => undefined, getTotalClassLevel: () => 4,
    });
  };

  beforeEach(() => {
    PartyManager.CurrentMembers = [];
    jest.spyOn(PartyManager, 'IsAvailable').mockImplementation((id: any) => id !== 2);
    jest.spyOn(PartyManager, 'UpdateLeader').mockImplementation(() => {});
    jest.spyOn(PartyManager, 'resetFollowPath').mockImplementation(() => {});
  });

  it('shows whoever is pointed at, and Add / Remove acts on them', () => {
    open(MenuPartySelection);
    menu.onHoverNpc(1);
    expect(menu.LBL_NPC_NAME.text).toBe('npc1');
    expect(menu.BTN_ACCEPT.text).toBe('text38455');
    menu.onHoverNpc(0);
    expect(menu.LBL_NPC_NAME.text).toBe('npc0');
    expect(menu.BTN_ACCEPT.text).toBe('text38456');
    menu.updateCount = jest.fn();
    menu.selectedCount = 1;
    menu.onToggleFocused();
    expect(menu.slotState[0].pendingSelected).toBe(false);
  });

  it('shows nobody for an unavailable portrait and leaves Add with nobody to act on', () => {
    open(MenuPartySelection);
    menu.onHoverNpc(1);
    menu.onHoverNpc(2);
    expect(menu.LBL_NPC_NAME.shown).toBe(false);
    expect(menu.BTN_ACCEPT.text).toBe('text38455');
    menu.onToggleNpc = jest.fn();
    menu.onToggleFocused();
    expect(menu.onToggleNpc).not.toHaveBeenCalled();
    // The pad picks up again from the first one there.
    menu.navigateNpcSlot('down');
    expect(menu.selectedNPC).toBe(0);
  });

  it('turns the party order until the player\'s character leads', () => {
    const [a, b, pc] = [companion(0), companion(1), hero()];
    PartyManager.party = [a, pc, b];
    PartyManager.HandLeadToPlayer();
    expect(PartyManager.party).toEqual([pc, b, a]);
    PartyManager.HandLeadToPlayer();
    expect(PartyManager.party[0]).toBe(pc);
  });

  it('KotOR hands over on opening; TSL when the first companion is taken out', async () => {
    const lead = jest.spyOn(PartyManager, 'HandLeadToPlayer').mockImplementation(() => {});
    const remove = jest.spyOn(PartyManager, 'RemoveNPCById').mockImplementation((): any => true);
    jest.spyOn(PartyManager, 'SaveSpawnedMembers').mockImplementation(async (): Promise<any> => {});
    const accept = async (Menu: any, picked: boolean) => {
      lead.mockClear();
      open(Menu);
      menu.close = jest.fn();
      menu.slotState.forEach((slot: any) => Object.assign(slot, { partyIndex: 0, pendingSelected: picked }));
      await menu.acceptParty();
      return lead.mock.calls.length;
    };
    expect(await accept(MenuPartySelection, false)).toBe(0);
    expect(await accept(TSLMenuPartySelection, true)).toBe(0);
    expect(await accept(TSLMenuPartySelection, false)).toBe(1);
    expect(lead.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder.slice(-3)[0]);

    for(const [Menu, times] of [[MenuPartySelection, 1], [TSLMenuPartySelection, 0]] as const){
      lead.mockClear();
      open(Menu);
      Object.getPrototypeOf(MenuPartySelection.prototype).show = () => {};
      menu.initSlotState = () => { throw new Error('far enough'); };
      await menu.show().catch(() => {});
      expect(lead).toHaveBeenCalledTimes(times);
    }
    lead.mockRestore();
  });
});

describe('store', () => {
  /** A list with room for two rows. */
  const list = () => ({
    children: [] as any[], topVisibleIndex: 0, selectionIndex: -1, selectedItem: undefined as any,
    fill(nodes: any[]){ this.children = nodes.map((node) => ({ node })); this.topVisibleIndex = 0; this.setSelectedIndex(0); },
    setTopVisible(top: number){ this.topVisibleIndex = Math.max(0, Math.min(top, this.children.length - 2)); },
    setSelectedIndex(i: number){ this.selectionIndex = i; this.selectedItem = this.children[i]; },
  });
  const goods = (n: number) => Array.from({ length: n }, (_, i) => item({ name: 'item' + i }));

  const store = (Menu: any, sellMode: boolean, price: number, stock: any[]) => {
    const menu = new Menu() as any;
    menu.storeObject = {};
    menu.sellMode = sellMode;
    const box = menu.LB_SHOPITEMS = menu.LB_INVITEMS = list();
    menu.getItemBuyPrice = menu.getItemSellPrice = () => price;
    menu.buyItem = menu.sellItem = jest.fn((sold: any) => {
      stock.splice(stock.indexOf(sold), 1);
      box.fill(stock);
    });
    box.fill(stock);
    return [menu, box] as const;
  };

  beforeEach(() => {
    PartyManager.Gold = 100000;
    PartyManager.party = [{ getTotalClassLevel: () => 4, getSkillLevel: () => 0 }] as any;
  });

  it('asks above 50 credits a level, never more than 250 when selling, and names the sum', () => {
    const [buying] = store(MenuStore, false, 200, goods(3));
    expect([buying.getExpensiveThreshold(false), buying.getExpensiveThreshold(true)]).toEqual([200, 200]);
    buying.onAccept();
    expect(showConfirmString).not.toHaveBeenCalled();
    buying.getItemBuyPrice = () => 201;
    buying.onAccept();
    expect(showConfirmString.mock.calls[0][0]).toBe('over 200');

    (PartyManager.party[0] as any).getTotalClassLevel = () => 10;
    expect([buying.getExpensiveThreshold(false), buying.getExpensiveThreshold(true)]).toEqual([500, 250]);
    PartyManager.party = [];
    expect([buying.getExpensiveThreshold(false), buying.getExpensiveThreshold(true)]).toEqual([50, 250]);
  });

  it('stays on the same row after a trade, or the last one; buying in TSL goes to the first row', () => {
    const trade = (Menu: any, sellMode: boolean, row: number) => {
      const [menu, box] = store(Menu, sellMode, 10, goods(6));
      box.setTopVisible(3);
      box.setSelectedIndex(row);
      menu.onAccept();
      expect(box.children.length).toBe(5);
      return [box.topVisibleIndex, box.selectionIndex];
    };
    expect(trade(MenuStore, false, 3)).toEqual([3, 3]);
    expect(trade(MenuStore, true, 5)).toEqual([3, 4]);
    gs.GameKey = GameEngineType.TSL;
    expect(trade(TSLMenuStore, true, 3)).toEqual([3, 3]);
    expect(trade(TSLMenuStore, false, 3)).toEqual([3, 0]);
  });

  describe('TSL: what the leader wears', () => {
    const armor = item({ name: 'armor' });
    const plot = item({ name: 'plot', plot: true });
    const claw = item({ name: 'claw' });
    const spare = item({ name: 'spare', isInfinite: () => false });
    let leader: any;

    beforeEach(() => {
      const worn: any = { [Slot.ARMOR]: armor, [Slot.HEAD]: plot, [Slot.CLAW1]: claw };
      const bag = [spare];
      leader = {
        getTotalClassLevel: () => 4,
        creatureAppearance: { equipslotslocked: -1 },
        GetItemInSlot: (slot: number) => worn[slot],
        unequipSlot: jest.fn((slot: number) => { bag.push(worn[slot]); delete worn[slot]; }),
      };
      PartyManager.party = [leader];
      gs.InventoryManager = { getInventory: () => bag, getSellableInventory: () => bag, getItemByTag: () => false };
    });

    it('is listed before the bag, without plot items and claws; KotOR lists the bag only', () => {
      const rows = (new TSLMenuStore() as any).getFilteredSellInventory();
      expect(rows.map((row: any) => row instanceof GUIItemEquipped ? ['worn', row.node.name] : ['bag', row.name]))
        .toEqual([['worn', 'armor'], ['bag', 'spare']]);
      expect((new MenuStore() as any).getFilteredSellInventory()).toEqual([spare]);
    });

    it('asks before it comes off and is sold', () => {
      const [menu, box] = store(TSLMenuStore, true, 1, []);
      menu.sellItem = jest.fn();
      box.fill([new GUIItemEquipped(armor)]);
      menu.onAccept();
      expect(showConfirmDialog.mock.calls[0][0]).toBe(105896);
      expect(leader.unequipSlot).not.toHaveBeenCalled();
      (showConfirmDialog.mock.calls[0][1] as () => void)();
      expect(leader.unequipSlot).toHaveBeenCalledWith(Slot.ARMOR);
      expect(menu.sellItem).toHaveBeenCalledWith(armor);
    });

    it('is sold from the stack it joined, not from an upgraded one of the same kind', () => {
      const upgraded = item({ name: 'upgraded', upgrades: 2 });
      const plain = item({ name: 'plain', upgrades: 0 });
      Object.assign(armor, { upgrades: 0 });
      leader.unequipSlot = jest.fn();
      gs.InventoryManager = { getInventory: () => [upgraded, plain], getItemByTag: () => upgraded };
      const [menu, box] = store(TSLMenuStore, true, 1, []);
      menu.sellItem = jest.fn();
      box.fill([new GUIItemEquipped(armor)]);
      menu.onAccept();
      (showConfirmDialog.mock.calls[0][1] as () => void)();
      expect(menu.sellItem).toHaveBeenCalledWith(plain);
    });

    it('can\'t be sold from a locked slot', () => {
      leader.creatureAppearance.equipslotslocked = Slot.ARMOR;
      const [menu, box] = store(TSLMenuStore, true, 1, []);
      box.fill([new GUIItemEquipped(armor)]);
      menu.onAccept();
      expect(fromStringRef).toHaveBeenCalledWith(125628);
      expect(showConfirmDialog).not.toHaveBeenCalled();
    });
  });
});
