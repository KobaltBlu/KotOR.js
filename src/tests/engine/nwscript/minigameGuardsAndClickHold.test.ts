/**
 * Minigame commands outside a minigame and with values the games refuse, the
 * click hold that stops only talking and using, and what script loops may see.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Placeable } from '@engine/module/Placeable';
import { Store } from '@engine/module/Store';
import { MiniGameEnemy, MiniGameGunBank, MiniGameObstacle, MiniGamePlayer } from '@engine/module';
import { GameState } from '@engine/runtime/GameState';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['CutsceneManager', 'FadeOverlayManager', 'GameKey', 'PartyManager', 'holdWorldFadeInForDialog', 'module', 'noClickTimer'];
let before: any;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
});

let nextId = 0x5f0;
const make = <T>(Type: new () => T): any => Object.assign(new Type() as any, { id: nextId++ });
const creature = (): any => Object.assign(make(Creature as any), { hitPoints: 50, currentHitPoints: 50 });
const run = (actions: any, id: number, script: any, ...args: any[]) => (actions[id].action ?? K1[id].action).call(script, args);

describe.each([['K1', K1, GameEngineType.KOTOR], ['TSL', K2, GameEngineType.TSL]] as const)('%s', (_name, actions, key) => {
  beforeEach(() => { state.GameKey = key; });

  it('minigame commands do nothing and answer nothing outside a minigame', () => {
    state.module = { area: {} };
    for(const id of [612, 614, 642, 643, 644, 645, 667]) expect([id, run(actions, id, {})]).toEqual([id, 0]);
    for(const id of [611, 613, 615]) expect([id, run(actions, id, {}, 0)]).toEqual([id, undefined]);
    for(const id of [641, 646, 653, 655]) expect(run(actions, id, {})).toMatchObject({ x: 0, y: 0, z: 0 });
    for(const id of [649, 650, 651, 668]) expect(() => run(actions, id, {}, 1)).not.toThrow();
    for(const id of [647, 652, 654, 656]) expect(() => run(actions, id, {}, new Vector3(1, 1, 1))).not.toThrow();
  });

  it('the player invincibility setter ends the script and protects no one', () => {
    const player = { invince: 0, invince_period: 2 }, script = { running: true };
    state.module = { area: { miniGame: { player } } };
    run(actions, 648, script, 1);
    expect(script.running).toBe(false);
    expect(player).toEqual({ invince: 0, invince_period: 2 });
    expect(run(actions, 642, script)).toBe(2);
  });

  it('refuses values that make no sense for a follower or its guns', () => {
    const enemy: any = Object.create(MiniGameEnemy.prototype);
    const bullet = { rate_of_fire: 1, lifespan: 2, speed: 3, target_type: 4 };
    const bank: any = Object.assign(Object.create(MiniGameGunBank.prototype), { bankID: 0, proto_bullet: bullet, horizSpread: 5, vertSpread: 6, sensingRadius: 7, inaccuracy: 8 });
    Object.assign(enemy, { objectType: new (MiniGameEnemy as any)({}).objectType, max_hps: 10, sphere_radius: 1, num_loops: -1, gunBanks: [bank] });
    run(actions, 618, {}, enemy, 0);
    run(actions, 620, {}, enemy, -1);
    run(actions, 622, {}, enemy, 0);
    run(actions, 622, {}, enemy, -2);
    expect([enemy.max_hps, enemy.sphere_radius, enemy.num_loops]).toEqual([10, 1, -1]);
    for(const id of [635, 637]) run(actions, id, {}, enemy, 0, -1);
    run(actions, 636, {}, enemy, 0, 0);
    run(actions, 638, {}, enemy, 0, 0x10);
    for(const id of [661, 662]) run(actions, id, {}, enemy, 0, -2);
    for(const id of [663, 664]) run(actions, id, {}, enemy, 0, -1);
    expect(bullet).toEqual({ rate_of_fire: 1, lifespan: 2, speed: 3, target_type: 4 });
    expect([bank.horizSpread, bank.vertSpread, bank.sensingRadius, bank.inaccuracy]).toEqual([5, 6, 7, 8]);
    run(actions, 618, {}, enemy, 20);
    run(actions, 622, {}, enemy, 1);
    run(actions, 661, {}, enemy, 0, -1);
    expect([enemy.max_hps, enemy.num_loops, bank.horizSpread]).toEqual([20, 1, -1]);
  });

  it('a negative top speed is refused; negative minimum and acceleration only in KotOR', () => {
    const player = { speed_min: 1, accelPerSec: 2, speed_max: 3 };
    state.module = { area: { miniGame: { player } } };
    for(const id of [650, 651, 668]) run(actions, id, {}, -5);
    expect(player).toEqual(key === GameEngineType.TSL ? { speed_min: -5, accelPerSec: -5, speed_max: 3 } : { speed_min: 1, accelPerSec: 2, speed_max: 3 });
  });

  it('obstacles have no hit points or invulnerability, but their overlays can be removed', () => {
    const rock: any = new (MiniGameObstacle as any)({ hasField: () => false });
    Object.assign(rock, { hit_points: 5, max_hps: 9, invince: 1, lastHPChange: 3 });
    for(const id of [616, 617, 665]) expect(run(actions, id, {}, rock)).toBe(0);
    expect(run(actions, 606, { caller: rock })).toBe(0);
    rock.animationManagers = [{ currentAnimation: { name: 'gear1' } }, { currentAnimation: { name: 'gear2' } }];
    run(actions, 607, {}, rock, 'Gear1');
    expect(rock.animationManagers).toHaveLength(1);
  });

  it('an overlay on an enemy can be removed', () => {
    const enemy: any = new (MiniGameEnemy as any)({});
    enemy.animationManagers = [{ currentAnimation: { name: 'gear1' } }];
    run(actions, 607, {}, enemy, 'gear1');
    expect(enemy.animationManagers).toHaveLength(0);
  });

  it('a turret aims where the offset puts it, inside its limits', () => {
    const player: any = Object.create(MiniGamePlayer.prototype);
    const seen = { keepInTunnel: jest.fn((v: any) => { v.x = 30; }), applyTurretOffsetRotation: jest.fn(), applySwoopTunnelOffset: jest.fn() };
    Object.assign(player, { playerOffset: new Vector3() }, seen);
    state.module = { area: { miniGame: { type: 2, player } } };
    run(actions, 647, {}, new Vector3(90, 0, 0));
    expect(player.playerOffset.x).toBe(30);
    expect(seen.applyTurretOffsetRotation).toHaveBeenCalledTimes(1);
    expect(seen.applySwoopTunnelOffset).not.toHaveBeenCalled();
  });

  it('GetTrapFlagged tells a flagged mine from a set one', () => {
    const box = make(Placeable as any);
    box.trapFlag = true;
    expect(run(actions, 530, {}, box)).toBe(0);
    box.trapFlagged = true;
    expect(run(actions, 530, {}, box)).toBe(1);
  });

  it('GetCurrentAction has no answer for a missing object', () => {
    expect(run(actions, 522, { caller: creature() }, undefined)).toBe(65535);
    expect(run(actions, 522, {}, creature())).toBe(65534);
  });

  it('inventory loops see a box, never a store', () => {
    state.PartyManager = { party: [] };
    const box = make(Placeable as any), shop = make(Store as any), script = { objectInventoryIndex: new Map() };
    box.inventory = ['a', 'b'];
    shop.inventory = ['c', 'd'];
    expect([run(actions, 339, script, box), run(actions, 340, script, box)]).toEqual(['a', 'b']);
    expect([run(actions, 339, script, shop), run(actions, 340, script, shop)]).toEqual([undefined, undefined]);
  });

  it('a journal picture for all players leaves companions out', () => {
    const pc = creature(), friend = creature();
    for(const who of [pc, friend]) who.scriptVarTable = { setInt: jest.fn() };
    state.PartyManager = { party: [pc, friend], getPCIteratorList: () => [pc] };
    run(actions, 678, {}, 'quest', undefined, 4, 0, 1);
    expect(pc.scriptVarTable.setInt).toHaveBeenCalledWith('NW_JOURNAL_PICTUREquest', 4);
    expect(friend.scriptVarTable.setInt).not.toHaveBeenCalled();
  });

  it('SetAvailableNPCId needs a companion who has joined, and can clear them', () => {
    const them = creature(), NPCS: any = { 0: { available: false }, 2: { available: true } };
    state.PartyManager = { NPCS };
    run(actions, 767, {}, 0, them);
    run(actions, 767, {}, 2, them);
    expect([NPCS[0].gameObject, NPCS[2].gameObject]).toEqual([undefined, them]);
    run(actions, 767, {}, 2, undefined);
    expect(NPCS[2].gameObject).toBeUndefined();
  });

  it('ResetDialogState brings back a picture held dark and leaves the script its conversation', () => {
    const FadeIn = jest.fn(), script = { conversation: 'talk', listenPatternSpeaker: 'them' };
    Object.assign(state, { CutsceneManager, FadeOverlayManager: { FadeIn, HOLD_WORLD_FADE_IN_LENGTH: 1, HOLD_WORLD_FADE_IN_WAIT: 0 }, holdWorldFadeInForDialog: true });
    CutsceneManager.ignoreBarkRange = true;
    run(actions, 749, script);
    expect(FadeIn).toHaveBeenCalledWith(1, 0, 0, 0, 0);
    expect([state.holdWorldFadeInForDialog, CutsceneManager.ignoreBarkRange]).toEqual([false, false]);
    expect(script).toEqual({ conversation: 'talk', listenPatternSpeaker: 'them' });
  });

  it('NoClicksFor stops talking and using, not attacking, and nothing cancels it', () => {
    const pc = creature(), box = make(Placeable as any), foe = creature(), friend = creature();
    const actionUseObject = jest.spyOn(pc, 'actionUseObject').mockImplementation(() => undefined);
    const actionDialogObject = jest.spyOn(pc, 'actionDialogObject').mockImplementation(() => undefined);
    const playerAttackCreature = jest.spyOn(pc, 'playerAttackCreature').mockImplementation(() => undefined);
    state.PartyManager = { Player: pc, party: [pc], getCurrentPlayer: () => pc };
    foe.isHostile = () => true;
    friend.isHostile = () => false;
    friend.getConversation = () => ({ resref: 'hello' });
    state.noClickTimer = 0;
    run(actions, 759, {}, 2);
    run(actions, 759, {}, 0);
    run(actions, 759, {}, -1);
    expect(state.noClickTimer).toBe(2);
    for(const object of [box, foe, friend]) object.onClick(pc);
    expect(actionUseObject).not.toHaveBeenCalled();
    expect(actionDialogObject).not.toHaveBeenCalled();
    expect(playerAttackCreature).toHaveBeenCalledTimes(1);
    state.noClickTimer = 0;
    for(const object of [box, friend]) object.onClick(pc);
    expect(actionUseObject).toHaveBeenCalledTimes(1);
    expect(actionDialogObject).toHaveBeenCalledTimes(1);
  });

  it('an area\'s leaving script knows who left', () => {
    const area: any = Object.create(Area.prototype), pc = creature(), run_ = jest.fn();
    state.PartyManager = { party: [pc] };
    area.scripts = { [ScriptHook.AreaOnExit]: { run: run_ } };
    area.runOnExitScript();
    expect(run_).toHaveBeenCalled();
    expect(run(actions, 26, { caller: area })).toBe(pc);
  });
});

it('a door still opens during the click hold', () => {
  const pc = creature(), door: any = make(Door as any);
  const actionOpenDoor = jest.spyOn(pc, 'actionOpenDoor').mockImplementation(() => undefined);
  state.PartyManager = { Player: pc, party: [pc], getCurrentPlayer: () => pc };
  state.noClickTimer = 5;
  door.onClick(pc);
  expect(actionOpenDoor).toHaveBeenCalledTimes(1);
});
