/**
 * Effects that name nobody, who killed a creature, and what script commands
 * answer about objects that aren't there.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Encounter } from '@engine/module/encounter/Encounter';
import { Placeable } from '@engine/module/Placeable';
import { PartyManager } from '@engine/managers/PartyManager';
import { GameState } from '@engine/runtime/GameState';
import { GameEffectSubType } from '@core/enums/effects/GameEffectSubType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['PartyManager', 'GameEffectFactory', 'TwoDAManager', 'GameKey', 'iniConfig'];
let before: any;
let partyBefore: any;
let nextId = 9900;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = PartyManager.party;
  Object.assign(state, { PartyManager, GameEffectFactory, TwoDAManager: { datatables: new Map() }, GameKey: GameEngineType.KOTOR });
  PartyManager.party = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  PartyManager.party = partyBefore;
});

const GAMES = [['K1', K1, GameEngineType.KOTOR], ['TSL', K2, GameEngineType.TSL]] as const;

const creature = (faction = 1): any => {
  const it = new Creature() as any;
  it.id = nextId++;
  it.factionId = faction;
  return it;
};
const run = (actions: any, id: number, caller: any, ...args: any[]) =>
  (actions[id].action ?? K1[id].action).call({ caller, getSpellId: () => -1 }, args);

describe.each(GAMES)('%s effects made by a script', (_name, actions, key) => {
  beforeEach(() => { state.GameKey = key; });

  it.each([
    ['choke', 159], ['body fuel', 224], ['Force point damage', 372], ['Force point healing', 373], ['droid stun', 391],
    ['horror', 471], ['psychic static', 676], ['lightsaber throw', 702], ['whirlwind', 703],
  ])('%s names no creator and is not magical', (_effect, id) => {
    const caller = creature();
    const effect = id === 702 ? run(actions, 702, caller, creature(2), undefined, undefined, 0) : run(actions, id as number, caller, 5);
    expect(run(actions, 91, undefined, effect)).toBeUndefined();
    expect(effect.getSubType()).toBe(0);
  });

  it('temporary vitality still names its creator and is magical', () => {
    const caller = creature();
    const effect = run(actions, 314, caller, 5);
    expect(run(actions, 91, undefined, effect)).toBe(caller);
    expect(effect.getSubType()).toBe(GameEffectSubType.MAGICAL);
  });

  it('the distortion cloak falls back only in TSL with frame buffer effects off', () => {
    const made = (id: number) => run(actions, 180, creature(), id, 0).getInt(0);
    state.iniConfig = { getProperty: () => '1' };
    expect(made(8000)).toBe(8000);
    state.iniConfig = { getProperty: () => '0' };
    expect(made(8000)).toBe(key === GameEngineType.TSL ? 8002 : 8000);
    expect(made(1018)).toBe(1018);
  });
});

describe.each(GAMES)('%s answers about missing objects', (_name, actions, key) => {
  beforeEach(() => { state.GameKey = key; });

  it('gives a number instead of stopping the script', () => {
    const someone = creature();
    expect(run(actions, 319, someone, undefined, someone)).toBe(0);
    expect(run(actions, 319, someone, someone, undefined)).toBe(0);
    expect(run(actions, 479, someone, new Door())).toBe(0);
    for(const id of [558, 559, 569]) expect(run(actions, id, someone, undefined)).toBe(0);
    for(const id of [276, 278, 280, 297]) expect(run(actions, id, someone, undefined)).toBe(1);
  });

  it('reads a real encounter', () => {
    const encounter = new Encounter() as any;
    Object.assign(encounter, { active: 0, respawns: 4, maxCreatures: 9, currentSpawns: 2, difficulty: 3, difficultyIndex: 1 });
    expect([276, 278, 280, 297].map((id) => run(actions, id, undefined, encounter))).toEqual([0, 4, 2, 3]);
  });

  it('attempted targets belong to creatures only', () => {
    const caller = creature();
    const foe = creature(2);
    caller.combatData.lastAttemptedAttackTarget = foe;
    caller.combatData.lastAttemptedSpellTarget = foe;
    for(const id of [361, 375]){
      expect(run(actions, id, caller)).toBe(foe);
      expect(run(actions, id, undefined)).toBeUndefined();
      expect(run(actions, id, new Door())).toBeUndefined();
    }
  });

  it('a missing party member has no last enemy', () => {
    const caller = creature();
    const foe = creature(2);
    jest.spyOn(foe, 'isDead').mockReturnValue(false);
    caller.assignHostileActor(foe);
    expect(run(actions, 556, caller, caller)).toBe(foe);
    expect(run(actions, 556, caller, undefined)).toBeUndefined();
  });

  it('cuts a fraction off toward zero', () => {
    const cut = (value: number) => run(actions, 231, undefined, value);
    expect([5e-7, -5e-7, 2.9, -2.9, 100].map(cut).map((n) => n + 0)).toEqual([0, 0, 2, -2, 100]);
  });
});

describe('GetLastHostileActor', () => {
  it('harm from nobody leaves the last enemy in place', () => {
    const self = creature();
    const foe = creature(2);
    jest.spyOn(foe, 'isDead').mockReturnValue(false);
    self.assignHostileActor(foe);
    self.assignHostileActor(undefined);
    expect(self.getLastHostileActor()).toBe(foe);
  });
});

describe('GetLastKiller', () => {
  const victim = () => {
    const it = creature();
    it.scripts = {};
    for(const method of ['clearAllActions', 'onDeath', 'playAppearanceDeathVFX', 'playSoundSet', 'resetOverlayAnimationState', 'setAnimationState']){
      jest.spyOn(it, method).mockImplementation(() => undefined);
    }
    return it;
  };
  const kill = (target: any, creator: any) => {
    const effect = new GameEffectFactory.EffectDeath() as any;
    effect.setCreator(creator);
    effect.object = target;
    effect.onApply();
  };

  it('is nobody while the creature has only been hurt', () => {
    const target = victim();
    target.combatData.lastDamager = target.combatData.lastAttacker = creature(2);
    expect(run(K1, 437, target)).toBeUndefined();
  });

  it('is the maker of the death effect, whoever hurt it last', () => {
    const target = victim();
    const hurt = creature(2);
    const killer = creature(2);
    target.combatData.lastDamager = hurt;
    jest.spyOn(target, 'isDead').mockReturnValue(true);
    kill(target, killer);
    expect(run(K1, 437, target)).toBe(killer);
    kill(target, hurt);
    expect(run(K1, 437, target)).toBe(killer);
  });

  it('is the one whose damage brought it down, not one who hits the body', () => {
    const target = victim();
    const killer = creature(2);
    target.combatData.lastDamager = killer;
    jest.spyOn(target, 'isDead').mockReturnValue(true);
    target.deathCorpseService.updateDeathTransition();
    target.combatData.lastDamager = creature(2);
    target.deathCorpseService.updateDeathTransition();
    expect(run(K1, 437, target)).toBe(killer);
  });

  it('is kept for a broken placeable too', () => {
    const box = new Placeable() as any;
    const killer = creature(2);
    jest.spyOn(box, 'applyDeath').mockImplementation(() => undefined);
    kill(box, killer);
    expect(run(K1, 437, box)).toBe(killer);
  });
});
