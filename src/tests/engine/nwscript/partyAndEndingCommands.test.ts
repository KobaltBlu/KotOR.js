/**
 * Alignment notices, last attacker and weapon, solo mode, conversation cameras,
 * puppets and the end of the game, as scripts use them.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import * as openWalk from '@engine/pathfinding/openWalkLocation';
import * as walkLine from '@engine/pathfinding/walkLineClear';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { EffectDamage } from '@engine/effects/EffectDamage';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { GameOverManager } from '@engine/managers/GameOverManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { StatusSummaryManager } from '@engine/managers/StatusSummaryManager';
import EngineLocation from '@engine/runtime/EngineLocation';
import { GameState } from '@engine/runtime/GameState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['PartyManager', 'FeedbackMessageManager', 'UINotificationManager', 'StatusSummaryManager', 'GameEffectFactory', 'GameObjectManager', 'TwoDAManager', 'CutsceneManager', 'FadeOverlayManager', 'MenuManager', 'NWScript', 'module', 'GameKey', 'Mode', 'SOLOMODE', 'group', 'timeScale'];
let before: any;
let partyBefore: any;
let area: any;
let nextId = 9400;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player, PartyManager.Puppets];
  state.PartyManager = PartyManager;
  state.GameObjectManager = GameObjectManager;
  state.TwoDAManager = { datatables: new Map() };
  state.CutsceneManager = { active: false, dialog: undefined, ended: false };
  state.FeedbackMessageManager = { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false };
  state.GameEffectFactory = GameEffectFactory;
  state.StatusSummaryManager = StatusSummaryManager;
  state.UINotificationManager = { EnableUINotificationIconType: jest.fn() };
  state.NWScript = { Load: (): any => undefined };
  state.GameKey = GameEngineType.KOTOR;
  state.Mode = EngineMode.INGAME;
  PartyManager.party = [];
  area = new Area('test', new GFFObject(), new GFFObject());
  state.module = { area, isObjectInLimbo: () => false, addEvent: jest.fn() };
});
afterEach(() => {
  jest.restoreAllMocks();
  GameOverManager.Reset();
  for(const key of KEYS) state[key] = before[key];
  [PartyManager.party, PartyManager.Player, PartyManager.Puppets] = partyBefore;
});

const creature = (): any => {
  const c: any = new Creature(new GFFObject());
  c.id = nextId++;
  c.area = area;
  c.hitPoints = c.currentHitPoints = 50;
  c.getMaxHP = () => 50;
  area.creatures.push(c);
  return c;
};
const run = (id: number, caller: any, ...args: any[]) =>
  (K1[id] ?? K2[id]).action.call({ caller, getSpellId: () => -1 }, args);

describe('AdjustAlignment', () => {
  const [NEUTRAL, LIGHT, DARK] = [1, 2, 3];
  const notice = (c: any, goodEvil: number, direction: number, points: number) => {
    c.goodEvil = goodEvil;
    const update = jest.spyOn(StatusSummaryManager, 'UpdateStatus').mockImplementation(() => undefined);
    update.mockClear();
    run(201, c, c, direction, points);
    return [c.getGoodEvil(), ...update.mock.calls.flat()];
  };

  it('is announced for companions as well as the player, but not for others', () => {
    const companion = creature();
    companion.isPM = true;
    expect(notice(companion, 50, LIGHT, 5)).toEqual([55, StatusUpdate.LIGHT_SIDE, 5]);
    expect(notice(creature(), 50, LIGHT, 5)).toEqual([55]);
  });

  it('announces the points asked for, even with no room left', () => {
    const c = creature();
    c.isPM = true;
    expect(notice(c, 98, LIGHT, 5)).toEqual([100, StatusUpdate.LIGHT_SIDE, 5]);
    expect(notice(c, 0, DARK, 5)).toEqual([0, StatusUpdate.DARK_SIDE, -5]);
  });

  it('towards neutral announces no more than the way to the middle', () => {
    const c = creature();
    c.isPM = true;
    expect(notice(c, 53, NEUTRAL, 10)).toEqual([50, StatusUpdate.DARK_SIDE, -3]);
    expect(notice(c, 30, NEUTRAL, 10)).toEqual([40, StatusUpdate.LIGHT_SIDE, 10]);
    expect(notice(c, 50, NEUTRAL, 10)).toEqual([50]);
  });
});

describe('the last attacker and the weapon used', () => {
  const swing = (attacker: any, target: any, weapon?: any) => {
    const attack = new CombatAttackData();
    attack.reactObject = target;
    attack.attackWeapon = weapon;
    attacker.combatRound.signalAttackResult(attack);
  };

  it('come from each attack, hit or miss', () => {
    const attacker = creature(), target = creature(), left: any = { id: 1 }, gloves: any = { id: 2 };
    swing(attacker, target, left);
    expect(run(36, target, target)).toBe(attacker);
    expect(run(328, attacker, attacker)).toBe(left);
    attacker.equipment.ARMS = gloves;
    swing(attacker, target);
    expect(run(328, attacker, attacker)).toBe(gloves);
    attacker.equipment.ARMS = undefined;
    swing(attacker, target);
    expect(run(328, attacker, attacker)).toBeUndefined();
  });

  it('damage from anything else is not an attack', () => {
    const attacker = creature(), mine = creature(), target = creature();
    swing(attacker, target);
    target.damage(5, mine);
    expect(run(36, target, target)).toBe(attacker);
    expect(target.combatData.lastDamager).toBe(mine);
    const effect: any = new EffectDamage();
    effect.setCreator(mine);
    effect.setObject?.(target);
    effect.object = target;
    target.playOverlayAnimation = jest.fn();
    effect.setInt(0, 3);
    effect.initialize();
    effect.onApply();
    expect(run(36, target, target)).toBe(attacker);
  });
});

it('SetSoloMode(FALSE) ends the party\'s stealth even when solo mode was off', () => {
  const [a, b] = [creature(), creature()];
  for(const c of [a, b]){
    c.stealthMode = true;
    c.setStealthMode = jest.fn();
  }
  PartyManager.party = [a, b];
  state.SOLOMODE = false;
  PartyManager.setSoloMode(false);
  for(const c of [a, b]) expect(c.setStealthMode).toHaveBeenCalledWith(false);
});

describe('SetDialogPlaceableCamera', () => {
  const shots = (cutscene: any, id: number) => {
    const setPlaceableCamera = jest.fn();
    state.CutsceneManager = { ended: false, getCameraById: (n: number) => n === 4 ? {} : undefined, setPlaceableCamera, ...cutscene };
    run(461, undefined, id);
    return setPlaceableCamera.mock.calls;
  };
  it('needs a conversation and a camera of the area', () => {
    expect(shots({ active: true, dialog: {} }, 4)).toEqual([[4]]);
    expect(shots({ active: true, dialog: {} }, 5)).toEqual([]);
    expect(shots({ active: false }, 4)).toEqual([]);
  });
});

describe('SpawnAvailablePUP', () => {
  const spawn = (inRoom: boolean, spot?: Vector3) => {
    state.GameKey = GameEngineType.TSL;
    state.group = { creatures: { add: jest.fn() } };
    jest.spyOn(walkLine, 'getRoomAtPoint').mockReturnValue(inRoom ? {} as any : undefined);
    const find = jest.spyOn(openWalk, 'findOpenWalkLocation').mockImplementation(((_a: any, _c: any, out: Vector3) => {
      if(spot) out.copy(spot);
      return !!spot;
    }) as any);
    find.mockClear();
    const puppet = creature();
    puppet.id = 900;
    GameObjectManager.ObjectList.set(puppet.id, puppet);
    puppet.load = jest.fn();
    puppet.loadModel = jest.fn(() => new Promise(() => undefined));
    PartyManager.Puppets = [{ available: true, gameObject: puppet }] as any;
    const where = new EngineLocation(10, 20, 1, 0, 1, 0, area);
    expect(PartyManager.SpawnAvailablePUP(0, where)).toBe(puppet);
    return { at: puppet.position.toArray(), asked: find.mock.calls.map((c) => [c[1].toArray(), c[3]]), puppet };
  };

  it('stands the puppet at the nearest free spot within 20 metres', () => {
    const { at, asked, puppet } = spawn(true, new Vector3(11, 20, 1));
    expect(at).toEqual([11, 20, 1]);
    expect(asked).toEqual([[[10, 20, 1], { radius: 20, owner: puppet }]]);
  });

  it('uses the location itself with nothing free, or outside the rooms', () => {
    expect(spawn(true).at).toEqual([10, 20, 1]);
    const outside = spawn(false, new Vector3(11, 20, 1));
    expect([outside.at, outside.asked]).toEqual([[10, 20, 1], []]);
  });
});

it.each([[388, [0]], [554, [1, 1, 0, 'Help']]])('the panel command %i shows nothing and the game goes on', (id, args) => {
  const over = jest.spyOn(GameOverManager, 'SetGameOver');
  state.MenuManager = { ClearMenus: jest.fn(), InGameConfirm: { fromString: jest.fn(), fromStringRef: jest.fn() } };
  run(id as number, undefined, new Creature(new GFFObject()), ...(args as any[]));
  expect(over).not.toHaveBeenCalled();
  expect(state.MenuManager.ClearMenus).not.toHaveBeenCalled();
  expect(state.MenuManager.InGameConfirm.fromString).not.toHaveBeenCalled();
  expect(state.MenuManager.InGameConfirm.fromStringRef).not.toHaveBeenCalled();
});

describe('EndGame in K1', () => {
  let quit: any, fade: any, confirm: any;
  beforeEach(() => {
    quit = jest.spyOn(GameOverManager, 'QuitToMainMenu').mockImplementation(() => undefined);
    fade = { FadeOut: jest.fn(), Stop: jest.fn(), isFading: () => false, state: undefined };
    confirm = { fromStringRef: jest.fn(), close: jest.fn(), isVisible: () => false };
    state.FadeOverlayManager = fade;
    state.MenuManager = { InGameConfirm: confirm, ClearMenus: jest.fn() };
  });

  it('shows the death message for five seconds, then leaves, without a fade', () => {
    run(564, undefined, 1);
    expect(confirm.fromStringRef).toHaveBeenCalledWith(GameOverManager.STRREF_DEATH_MESSAGE);
    expect(fade.FadeOut).not.toHaveBeenCalled();
    expect(state.MenuManager.ClearMenus).not.toHaveBeenCalled();
    for(let i = 0; i < 9; i++) GameOverManager.UpdateDeathSequence(0.5);
    expect(quit).not.toHaveBeenCalled();
    GameOverManager.UpdateDeathSequence(0.5);
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it('leaves at once without the message, and from the message when it is accepted', () => {
    run(564, undefined, 0);
    GameOverManager.UpdateDeathSequence(0.01);
    expect(quit).toHaveBeenCalledTimes(1);
    expect(confirm.fromStringRef).not.toHaveBeenCalled();
    run(564, undefined, 1);
    confirm.onOk();
    expect(quit).toHaveBeenCalledTimes(2);
  });
});
