/**
 * The target menu remembers the chosen action of each slot for each kind of target.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import * as Area from '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { ActionMenuPanel } from '@engine/menu/ActionMenuPanel';
import { MobileHud } from '@engine/games/mobile-hud/MobileHud';

const gs = GameState as any;
const { Creature, Placeable } = Area as any;

const POWER_ATTACK = 28;
const FLURRY = 11;

const being = (Type: any, over: any = {}) => {
  const object = Object.create(Type.prototype);
  for(const [key, value] of Object.entries({ position: { x: 0, y: 0, z: 0 }, ...over })) Object.defineProperty(object, key, { value, writable: true, configurable: true });
  return object;
};
const enemy = () => being(Creature, { objectType: GameObjectType.Creature, isHostile: () => true, getAppearance: () => ({ racialtype: 0 }), hasActiveSpellCast: () => false, isDead: () => false, combatRound: undefined });
const container = () => being(Placeable, { objectType: GameObjectType.Placeable, isLocked: () => true, plot: false });

describe.each([['KotOR', GameEngineType.KOTOR], ['TSL', GameEngineType.TSL]])('%s: chosen target actions', (_name, key) => {
  let feats: number[];
  let grenades: any[];

  const point = (target: any) => {
    ActionMenuManager.SetTarget(target);
    ActionMenuManager.UpdateMenuActions();
  };
  const slot = (nth: number) => ActionMenuManager.ActionPanels.targetPanels[nth];
  const shown = (nth = 0) => slot(nth).getSelectedAction()?.name;

  beforeEach(() => {
    gs.GameKey = key;
    gs.Module = { Area };
    gs.ActionFactory = {};
    gs.ActionMenuManager = ActionMenuManager;
    gs.PartyManager = { Player: undefined };
    gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
    feats = [POWER_ATTACK, FLURRY];
    grenades = [];
    ActionMenuManager.InitActionMenuPanels();
    ActionMenuManager.oTarget = undefined;
    for(const name of ['populateSelfForcePowers', 'populateUsableItems', 'populateBehaviors', 'populateStances', 'populateHostileForcePowers', 'revertActionBarStates'] as const){
      jest.spyOn(ActionMenuManager, name).mockImplementation(() => {});
    }
    ActionMenuManager.SetPC(being(Creature, {
      skills: [], area: { restrictMode: 0 }, getCanUseSkill: () => false, isRangedEquipped: () => false,
      getHasFeat: (id: number) => feats.includes(id),
      getFeat: (id: number) => ({ id, icon: '', name: 'feat' + id }),
      getInventory: () => grenades, isDead: () => false,
    }));
  });

  it('opens on the first entry, a feat for someone who has one', () => {
    point(enemy());
    expect(shown()).toBe('feat' + FLURRY);
    feats = [];
    point(enemy());
    expect(shown()).toBe('text375');
  });

  it('keeps the choice from one enemy to the next', () => {
    point(enemy());
    slot(0).nextAction();
    expect(shown()).toBe('feat' + POWER_ATTACK);
    point(enemy());
    expect(shown()).toBe('feat' + POWER_ATTACK);
    slot(0).nextAction();
    point(enemy());
    expect(shown()).toBe('text375');
  });

  it('keeps the choice for enemies apart from the one for locked things', () => {
    point(enemy());
    slot(0).nextAction();
    point(container());
    expect(shown()).toBe('text368');
    expect(slot(0).selectedId).not.toBe(POWER_ATTACK | 0x10000000);
    point(undefined);
    point(enemy());
    expect(shown()).toBe('feat' + POWER_ATTACK);
  });

  it('shows the first entry to someone without the chosen feat, and the choice again to someone with it', () => {
    point(enemy());
    slot(0).nextAction();
    feats = [FLURRY];
    point(enemy());
    expect(shown()).toBe('feat' + FLURRY);
    feats = [FLURRY, POWER_ATTACK];
    point(enemy());
    expect(shown()).toBe('feat' + POWER_ATTACK);
  });

  it('gives every entry in a list its own id', () => {
    point(enemy());
    const ids = slot(0).actions.map((action) => action.id);
    expect(ids.every((id) => typeof id === 'number')).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });

  it('a tap in the touch HUD\'s list chooses for the slot', () => {
    point(enemy());
    const used = jest.spyOn(ActionMenuManager, 'onTargetMenuAction').mockImplementation(() => {});
    const hud = Object.create(MobileHud.prototype) as any;
    Object.assign(hud, { host: {}, closePopup(){}, popupKind: 'target', popupSlot: 0 });
    hud.popupEntries = hud.entriesFor('target', 0);
    hud.chooseRow(2);
    expect(used).toHaveBeenCalledWith(0);
    expect(shown()).toBe('text375');
  });
});

describe('ActionMenuPanel choices by kind', () => {
  it('forgets every kind on a reset', () => {
    const panel = new ActionMenuPanel();
    for(const id of [1, 2]) panel.addAction({ id } as any);
    panel.useChoiceFor(3);
    panel.nextAction();
    panel.useChoiceFor(0);
    panel.reset();
    panel.useChoiceFor(3);
    expect(panel.getSelectedAction().id).toBe(1);
  });
});
