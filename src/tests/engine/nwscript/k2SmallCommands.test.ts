/**
 * Smaller TSL commands: AI levels, bonus Force points, powers, line of sight,
 * a random place to walk to, and the effects they take off or change.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/pathfinding/walkLineClear', () => ({
  ...jest.requireActual<object>('@engine/pathfinding/walkLineClear'), hasWalkLineClear: jest.fn(),
}));

import { AILevel } from '@core/enums/module/AILevel';
import { ActionType } from '@core/enums/actions/ActionType';
import { BaseItemType } from '@core/enums/combat/BaseItemType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GFFObject } from '@core/resource/GFFObject';
import { Vector3 } from '@math';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { CreatureStance } from '@engine/enums/engine/CreatureStance';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { Item } from '@engine/module/Item';
import { Placeable } from '@engine/module/Placeable';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { randomDestination } from '@engine/nwscript/randomDestination';
import { versusAlignmentEffect, versusRacialTypeEffect } from '@engine/nwscript/versusEffect';
import { hasVisualLos } from '@engine/pathfinding/visualLos';
import { hasWalkLineClear } from '@engine/pathfinding/walkLineClear';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';

const state: any = GameState;
const KEYS = ['TwoDAManager', 'PartyManager', 'StatusSummaryManager', 'FeedbackMessageManager', 'ActionFactory', 'GameEventFactory', 'module'];
let before: any;
let area: any;

const command = (table: any, name: string, caller: any, ...args: any[]) =>
  (Object.values(table.Actions) as any[]).find((entry) => entry?.name === name).action.call({ caller }, args);
const k2 = (name: string, ...args: any[]) => command(NWScriptDefK2, name, creature(), ...args);
const creature = (props: any = {}): any => Object.assign(new Creature(new GFFObject()), { area }, props);

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  area = new Area('test', new GFFObject(), new GFFObject());
  Object.assign(state, {
    ActionFactory,
    GameEventFactory: { EventRemoveEffect: class { setObject(){} setEffect(){} execute(){} } },
    TwoDAManager: { datatables: new Map() },
    PartyManager: { ChemicalCount: 12, party: [] },
    StatusSummaryManager: { UpdateStatus: jest.fn() },
    FeedbackMessageManager: { SendFeedbackMessage: jest.fn() },
    module: { area, aiScheduler: { setAILevel: jest.fn((who: any, level: AILevel) => { who.aiLevel = level; }) } },
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
});

describe('creature AI level', () => {
  it('goes back to what it was before the script', () => {
    const who = creature({ aiLevel: AILevel.LOW });
    k2('ResetCreatureAILevel', who);
    expect(who.aiLevel).toBe(AILevel.LOW);
    k2('SetCreatureAILevel', who, AILevel.VERY_HIGH);
    expect(who.aiLevel).toBe(AILevel.VERY_HIGH);
    k2('ResetCreatureAILevel', who);
    expect(who.aiLevel).toBe(AILevel.LOW);
    k2('SetCreatureAILevel', who, 9);
    expect(who.aiLevel).toBe(AILevel.HIGH);
  });
});

describe('bonus Force points', () => {
  it("tells the player about the player's own", () => {
    const player = creature({ objectType: GameObjectType.Creature | GameObjectType.PlayerCharacter, bonusForcePoints: 10 });
    const told = state.StatusSummaryManager.UpdateStatus;
    k2('SetBonusForcePoints', player, 10);
    expect(told).not.toHaveBeenCalled();
    k2('SetBonusForcePoints', player, 4);
    expect(told).toHaveBeenLastCalledWith(StatusUpdate.MAX_FP_LOST, 4);
    k2('AddBonusForcePoints', player, 6);
    expect(told).toHaveBeenLastCalledWith(StatusUpdate.MAX_FP_GAINED, 6);
    expect(player.bonusForcePoints).toBe(10);
    told.mockClear();
    k2('AddBonusForcePoints', creature(), 6);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('GrantSpell', () => {
  it("gives the player a power only in a Jedi class, others in any", () => {
    const grant = (jedi: boolean, isPC: boolean) => {
      const cls = { isJedi: () => jedi, addSpell: jest.fn(), getSpells: () => [] as any[] };
      k2('GrantSpell', 9, creature({ isPC, classes: [cls], getHasSpell: () => false }));
      return cls.addSpell.mock.calls.length;
    };
    expect([grant(true, true), grant(false, true), grant(false, false)]).toEqual([1, 0, 1]);
  });
});

describe('GetChemicals', () => {
  it('counts for the party, and in a container', () => {
    const bin: any = new Placeable(new GFFObject());
    bin.getInventory = () => [{ getBaseItemId: () => BaseItemType.REPEATING_BLASTER, getStackSize: () => 3 }];
    expect(k2('GetChemicals', creature({ isPartyMember: () => true }))).toBe(12);
    expect(k2('GetChemicals', creature({ isPartyMember: () => false }))).toBe(0);
    expect(k2('GetChemicals', bin)).toBe(3);
  });
});

describe('IsInTotalDefense', () => {
  it('counts the stance, not an order still waiting', () => {
    const waiting = { actionTypeExists: (type: ActionType) => type === ActionType.ActionStanceTotalDefense, [0]: undefined as any };
    expect(k2('IsInTotalDefense', creature({ stance: undefined, actionQueue: waiting }))).toBe(0);
    expect(k2('IsInTotalDefense', creature({ stance: CreatureStance.TOTAL_DEFENSE }))).toBe(1);
  });
});

describe('effects', () => {
  const effect = (type: number, ...ints: number[]): any => ({ type, isExposed: true, setIsExposed(on: boolean){ this.isExposed = on; }, getInt: (i: number) => ints[i] ?? 0, setInt(i: number, v: number){ ints[i] = v; } });

  it('takes off only the first exact match', () => {
    const [other, first, second] = [effect(5, 1, 3), effect(5, 1, 2), effect(5, 1, 2)];
    const who = creature({ effects: [other, first, second] });
    state.module.addEvent = jest.fn();
    k2('RemoveEffectByExactMatch', who, effect(5, 1, 2));
    expect([other.isExposed, first.isExposed, second.isExposed]).toEqual([true, false, true]);
  });

  it('is left alone by an alignment or race that does not exist', () => {
    const plain = effect(GameEffectType.EffectAttackIncrease);
    const set = jest.spyOn(plain, 'setInt');
    versusAlignmentEffect(plain, 4, 0);
    versusRacialTypeEffect(plain, 8);
    expect(set).not.toHaveBeenCalled();
    versusRacialTypeEffect(plain, 7);
    expect(set).toHaveBeenCalled();
  });
});

describe('ActionPutDownItem', () => {
  it('keeps worn armour on in a fight', () => {
    const armour = new Item(new GFFObject()) as any;
    const who = creature({ isPartyMember: () => true, combatData: { combatState: true } });
    who.equipment.ARMOR = armour;
    command(NWScriptDefK1, 'ActionPutDownItem', who, armour);
    expect(who.actionQueue.length).toBe(0);
    expect(state.FeedbackMessageManager.SendFeedbackMessage).toHaveBeenCalledTimes(1);
    who.combatData.combatState = false;
    command(NWScriptDefK1, 'ActionPutDownItem', who, armour);
    expect(who.actionQueue.length).toBe(1);
  });
});

describe('GetRandomDestination', () => {
  const clear = hasWalkLineClear as jest.Mock<any>;
  it('gives a spot in range, and the own spot when every way is blocked', () => {
    const who = creature();
    who.position.set(10, 20, 0);
    clear.mockReturnValue({ ok: true });
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(randomDestination(who, 6)).toMatchObject({ x: 4, y: 14 });
    clear.mockReturnValue({ ok: false });
    expect(randomDestination(who, 6)).toMatchObject({ x: 10, y: 20 });
    expect(randomDestination(who, 0)).toMatchObject({ x: 10, y: 20 });
    expect(randomDestination(creature({ area: undefined }), 6)).toMatchObject({ x: 0, y: 0 });
  });

  it('cuts a blocked way by a quarter', () => {
    const who = creature();
    clear.mockReturnValueOnce({ ok: false }).mockReturnValue({ ok: true });
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const spot = randomDestination(who, 8);
    expect([spot.x, spot.y]).toEqual([expect.closeTo(-6), expect.closeTo(-6)]);
  });
});

describe('line of sight between exact points', () => {
  // A floor facing up and a wall at x = 5 facing back along -x.
  const vertices = [
    new Vector3(-20, -20, 0), new Vector3(20, -20, 0), new Vector3(0, 20, 0),
    new Vector3(5, -9, -9), new Vector3(5, 0, 9), new Vector3(5, 9, -9),
  ];
  const faces = [{ a: 0, b: 1, c: 2 }, { a: 3, b: 4, c: 5 }].map((face) => ({ ...face, blocksLineOfSight: true }));
  const scene = (): any => ({ doors: [], placeables: [], rooms: [{ collisionManager: { walkmesh: { faces, vertices } } }] });
  const sees = (from: number[], to: number[]) =>
    hasVisualLos(scene(), new Vector3(...from), new Vector3(...to), { exactPoints: true });

  it('is clear along the floor and stopped by the front of a wall', () => {
    expect(sees([0, 0, 0], [3, 0, 0])).toBe(true);
    expect(sees([0, 0, 1], [8, 0, 1])).toBe(false);
    expect(sees([8, 0, 1], [0, 0, 1])).toBe(true);
    expect(sees([0, 0, 2], [3, 0, 0])).toBe(false);
  });

  it('is never there for a script nobody runs', () => {
    expect(command(NWScriptDefK2, 'HasLineOfSight', undefined, new Vector3(), new Vector3(1, 0, 0))).toBe(0);
  });
});
