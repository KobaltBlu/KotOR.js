/**
 * Several fighters trading duel partners: whoever is held by a duel is always
 * let go again, and nobody stays held by someone who is dead or held as well.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const objectMap = new Map<number, any>();
const party: any[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: {
      GetObjectById: (id: number) => objectMap.get(id),
      GetClientObjectById: (id: number) => objectMap.get(id),
    },
    PartyManager: {
      getCurrentPlayer: () => party[0],
      get Player(){ return party[0]; },
      get party(){ return party; },
    },
    ActionFactory: {} as Record<string, unknown>,
    TwoDAManager: { datatables: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
    GameKey: 0,
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
  },
}));

jest.mock('@engine/actions/Action', () => ({
  Action: class {
    parameters: { type: number; value: unknown }[] = [];
    owner: unknown;
    target: unknown;
    groupId = -1;
    isUserAction = false;
    setParameter(i: number, type: number, value: unknown){
      this.parameters[i] = { type, value };
    }
    getParameter<T>(i: number): T {
      const value = this.parameters[i]?.value;
      return (i === 1 ? objectMap.get(value as number) : value) as T;
    }
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: (): undefined => undefined },
}));
jest.mock('@engine/effects', () => ({ EffectDamage: class {} }));
jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));
jest.mock('@engine/combat/CombatProjectile', () => ({ spawnCombatProjectile: jest.fn() }));
jest.mock('@engine/combat/rangedImpactVfx', () => ({ spawnWorldImpactVfx: jest.fn() }));
jest.mock('@engine/combat/attackActionQueue', () => ({ queueAttackActions: jest.fn(() => false) }));
jest.mock('@engine/combat/duelDebug', () => ({ duelLog: () => {}, duelWho: () => '' }));
jest.mock('@engine/combat/attackRange', () => ({
  desiredAttackRange: () => 2.0,
  maxAttackRange: () => 2.5,
  hasCombatLineOfSight: () => true,
}));
jest.mock('@engine/combat/attackStance', () => ({
  getAttackRangeMargin: () => 0,
  isFixedAttacker: () => false,
  canUseFeatInHand: () => true,
}));
jest.mock('@engine/combat/combatMessages', () => ({
  CombatMessage: { Engaged: 0 },
  setMemberCombatMessage: jest.fn(),
}));
jest.mock('@engine/combat/nearestEnemy', () => ({ hasTargetBeenDetected: () => true }));
jest.mock('@engine/combat/newAttackTarget', () => ({}));
jest.mock('@engine/combat/nearestActionPoint', () => ({}));
jest.mock('@engine/combat/forceJumpApproach', () => ({}));
jest.mock('@engine/pathfinding/walkLineClear', () => ({}));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));
jest.mock('@engine/module/creature/aiState', () => ({ canAttackByAIState: () => true }));

import { ActionPhysicalAttacks } from '@engine/actions/ActionPhysicalAttacks';
import { CombatRound } from '@engine/combat/CombatRound';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { Vector3 } from '@math';

const SWING_MS = 1500;
const STEP = 0.05;

type Fighter = any;

function makeFighter(id: number, companion = false): Fighter {
  const fighter: Fighter = {
    id,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    position: new Vector3(0, 0, 0),
    dead: false,
    orders: [] as ActionPhysicalAttacks[],
    actionQueue: [] as unknown[],
    combatData: {},
    equipment: {},
    swings: 0,
    heldFor: 0,
    isDead: () => fighter.dead,
    getDeadTemp: () => false,
    isDebilitated: () => false,
    isPartyMember: () => companion,
    isRangedEquipped: () => true,
    isSimpleCreature: () => true,
    getHasFeat: () => false,
    getAppearance: () => ({ modeltype: 'F' }),
    resetExcitedDuration: jest.fn(),
    setFacing: jest.fn(),
    playSoundSet: jest.fn(),
    onCombatRoundEnd: jest.fn(),
  };
  fighter.combatRound = new CombatRound(fighter);
  jest.spyOn(fighter.combatRound, 'calculateAttackDamage').mockImplementation(() => { fighter.swings++; });
  objectMap.set(id, fighter);
  if(companion) party.push(fighter);
  return fighter;
}

function order(fighter: Fighter, target: Fighter){
  const attack = new ActionPhysicalAttacks();
  attack.owner = fighter;
  attack.setParameter(1, ActionParameterType.DWORD, target.id);
  attack.setParameter(4, ActionParameterType.INT, SWING_MS);
  fighter.orders = [attack];
  fighter.combatData.lastAttemptedAttackTarget = target;
}

/** One frame of a fighter: its round's clock, then the order it is carrying out. */
function tick(fighter: Fighter){
  if(fighter.dead) return;
  const round: CombatRound = fighter.combatRound;
  round.update(STEP);
  const attack = fighter.orders[0];
  if(!attack || round.roundPaused || round.actionsBegun > 0) return;
  if(attack.update(STEP) !== ActionStatus.IN_PROGRESS) fighter.orders.shift();
}

function run(fighters: Fighter[], seconds: number, each?: () => void){
  for(let t = 0; t < seconds; t += STEP){
    fighters.forEach(tick);
    each?.();
  }
}

function die(fighter: Fighter){
  fighter.dead = true;
  fighter.combatRound.endCombatRound({ skipQueueAttackActions: true });
}

describe('duels between three and more fighters', () => {
  beforeEach(() => {
    objectMap.clear();
    party.length = 0;
  });

  /** The leader holds the foe; let go after the leader's swing, the foe turns on a bystander. */
  function foeTurnsOnBystander(){
    const leader = makeFighter(1, true);
    const foe = makeFighter(2);
    const bystander = makeFighter(3);
    foe.combatData.lastAttemptedAttackTarget = leader;
    order(leader, foe);
    const all = [leader, foe, bystander];
    run(all, 1);
    expect(foe.combatRound.infinitePause).toBe(true);
    run(all, 1);
    expect(foe.combatRound.roundPaused).toBe(false);

    order(foe, bystander);
    run(all, STEP);
    expect(foe.combatRound.master).toBe(true);
    expect(bystander.combatRound.infinitePause).toBe(true);
    return { leader, foe, bystander, all };
  }

  it('leaves a foe in charge of its own duel when the one it was held by finishes', () => {
    const { leader, foe, bystander, all } = foeTurnsOnBystander();
    leader.combatRound.endCombatRound({ skipQueueAttackActions: true });
    expect(foe.combatRound.engaged).toBe(false);
    expect(foe.combatRound.roundPaused).toBe(false);
    expect(foe.combatRound.master).toBe(true);
    expect(foe.combatRound.duelPartner).toBe(bystander);
    run(all, 3.2);
    expect(bystander.combatRound.infinitePause).toBe(false);
    expect(bystander.combatRound.roundPaused).toBe(false);
  });

  it('lets the bystander go when that foe dies', () => {
    const { leader, foe, bystander } = foeTurnsOnBystander();
    leader.combatRound.endCombatRound({ skipQueueAttackActions: true });
    die(foe);
    expect(bystander.combatRound.roundPaused).toBe(false);
    expect(bystander.combatRound.infinitePause).toBe(false);
    expect(bystander.combatRound.engaged).toBe(false);
  });

  it('lets the bystander go when somebody new takes that foe over', () => {
    const { foe, bystander, all } = foeTurnsOnBystander();
    const companion = makeFighter(4, true);
    all.push(companion);
    foe.combatData.lastAttemptedAttackTarget = companion;
    order(companion, foe);
    run(all, STEP);
    expect(foe.combatRound.infinitePause).toBe(true);
    expect(foe.combatRound.master).toBe(false);
    expect(bystander.combatRound.infinitePause).toBe(false);
  });

  it('lets the held fighter go when its leader starts over outside a duel', () => {
    const leader = makeFighter(1, true);
    const foe = makeFighter(2);
    leader.combatRound.startCombatRound(foe, true, true, 0);
    foe.combatRound.startCombatRound(leader, true, false, 0);
    foe.combatRound.pauseRound(leader, SWING_MS, true);
    leader.combatRound.startCombatRound(foe, false, false, 0);
    expect(foe.combatRound.infinitePause).toBe(false);
  });

  it('does not cut short a throw made at the leader of another duel', () => {
    const { foe, bystander } = foeTurnsOnBystander();
    const thrower = makeFighter(4, true);
    thrower.combatRound.startCombatRound(foe, true, true, 0);
    thrower.combatRound.pauseRound(thrower, SWING_MS);
    expect(bystander.combatRound.infinitePause).toBe(false);
    foe.combatRound.endCombatRound({ skipQueueAttackActions: true });
    expect(thrower.combatRound.roundPaused).toBe(true);
    expect(thrower.combatRound.master).toBe(true);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('keeps a brawl of three companions and four foes moving (%i)', (seed) => {
    let state = seed * 7919;
    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    const pick = (list: Fighter[]) => list[Math.floor(random() * list.length)];
    const companions = [1, 2, 3].map((id) => makeFighter(id, true));
    const foes = [11, 12, 13, 14].map((id) => makeFighter(id));
    const all = [...companions, ...foes];
    const stuck: string[] = [];
    let clock = 0;

    run(all, 120, () => {
      clock += STEP;
      for(const fighter of all){
        if(fighter.dead) continue;
        const enemies = (companions.includes(fighter) ? foes : companions).filter((other) => !other.dead);
        if(!enemies.length) continue;
        const target = fighter.combatData.lastAttemptedAttackTarget;
        if(!target || target.dead || (!fighter.orders.length && random() < 0.3) || random() < 0.01){
          order(fighter, pick(enemies));
        }else if(!fighter.orders.length){
          order(fighter, target);
        }
        const round: CombatRound = fighter.combatRound;
        // Held is fine while a living partner leads this very duel, for a few rounds at most.
        const partner: Fighter = round.duelPartner;
        const led = !!partner && !partner.dead && !partner.combatRound.infinitePause &&
          partner.combatRound.master && partner.combatRound.duelPartner === fighter;
        fighter.heldFor = round.infinitePause ? fighter.heldFor + STEP : 0;
        if((round.infinitePause && !led) || fighter.heldFor > 9){
          stuck.push(`${fighter.id} at ${clock.toFixed(1)}`);
          fighter.heldFor = 0;
        }
      }
      if(clock > 40 && all.filter((f) => f.dead).length < Math.floor((clock - 30) / 20)){
        die(pick(all.filter((f) => !f.dead)));
      }
    });

    expect(stuck).toEqual([]);
    all.filter((f) => !f.dead).forEach((f) => expect(f.swings).toBeGreaterThan(5));
  });
});
