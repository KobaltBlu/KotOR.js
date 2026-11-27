/**
 * Grenade schedule enables client combat mode; hand-hold release starts flight.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

jest.mock('@core/utility/polyfills', () => ({}));

jest.mock('@engine/render/OdysseyRenderPipeline', () => ({
  OdysseyRenderPipeline: {},
}));

jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: {
    setCombatCameraActive: jest.fn(),
  },
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: jest.fn(() => undefined),
    },
    GameObjectManager: { GetObjectById: () => undefined },
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
    GameKey: 0,
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
    ActionFactory: {
      ActionCombat: class ActionCombat {
        type = 0x3f;
        constructor(_id?: number) {}
      },
    },
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: () => undefined },
}));

jest.mock('@engine/effects', () => ({ EffectDamage: class {} }));
jest.mock('@engine/effects/effect-bonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: () => [],
}));
jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));
jest.mock('@engine/combat/combat-projectile', () => ({
  getProjectileImpactPosition: () => ({ x: 0, y: 0, z: 0, clone: () => ({ x: 0, y: 0, z: 0 }) }),
  spawnCombatProjectile: jest.fn(),
  castAmmunitionProjectile: jest.fn(),
}));
jest.mock('@engine/pathfinding/visual-los', () => ({ hasVisualLos: () => true }));
jest.mock('@engine/combat/ranged-impact-vfx', () => ({
  signalRangedImpactVfx: jest.fn(),
  spawnWorldImpactVfx: jest.fn(),
}));
jest.mock('@engine/combat/attack-summary-feedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));
jest.mock('@engine/combat/duel-debug', () => ({ duelLog: () => {}, duelWho: () => '' }));
jest.mock('@engine/combat/combat-round-pause', () => ({
  shouldEndRoundOnPauseExpiry: () => false,
  shouldSnapCombatReady: () => false,
}));
jest.mock('@engine/combat/damage-mitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: (n: number) => n,
  scaleDamageChannels: (c: unknown) => c,
}));
jest.mock('@engine/combat/queue-attack-actions', () => ({
  queueAttackActions: jest.fn(() => false),
}));
jest.mock('@engine/loaders', () => ({
  MDLLoader: { loader: { load: async () => undefined } },
  ResourceLoader: { loadCachedResource: () => undefined },
}));
jest.mock('@engine/render/three/odyssey', () => ({
  OdysseyModel3D: { FromMDL: async () => undefined },
}));
jest.mock('@engine/module/GameObject', () => ({
  GameObject: class GameObject {
    id = 0;
    position = { x: 0, y: 0, z: 0, distanceToSquared: () => 0, copy: () => {} };
  },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
jest.mock('@engine/nwscript/NWScriptDefK1', () => ({ NWScriptDefK1: {} }));
jest.mock('@engine/nwscript/NWScriptDefK2', () => ({ NWScriptDefK2: {} }));
jest.mock('@engine/save/SaveGame', () => ({ SaveGame: class {} }));
jest.mock('@engine/managers/GameOverManager', () => ({ GameOverManager: {} }));
jest.mock('@/KotOR', () => ({ KotOR: {} }));

import { CombatRound } from '@engine/combat/CombatRound';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { setClientCombatMode } from '@engine/combat/combat-engagement';
import { isGrenadeItemType } from '@engine/combat/item-cast-grenade';
import { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import { TalentSpell } from '@engine/talents/TalentSpell';

/**
 * Mirrors Item.scheduleItemCastSpell grenade / clear / ensure branches
 * without importing the full Item graph.
 */
function scheduleGrenadeLike(opts: {
  caster: any;
  target: any;
  itemType: number;
  icon?: string;
}){
  const { caster, target, itemType } = opts;
  if(!caster?.combatRound) return;
  const hadPending = caster.combatRound.getActionPending();
  const combatAction = new CombatRoundAction();
  combatAction.actionType = CombatActionType.ITEM_CAST_SPELL;
  combatAction.target = target;
  combatAction.iconResRef = opts.icon || 'i_grenade01';
  caster.combatRound.addAction(combatAction);

  if(isGrenadeItemType(itemType)){
    setClientCombatMode(caster, true);
  }
  if(hadPending && caster === GameState.PartyManager.getCurrentPlayer?.()){
    caster.clearAllActions(true);
  }
  if(!caster.actionQueue.actionTypeExists(ActionType.ActionCombat)){
    caster.actionQueue.add(new GameState.ActionFactory.ActionCombat(0xFFFF));
  }
}

function makeCaster(id: number){
  const actionQueue: any[] = [];
  (actionQueue as any).actionTypeExists = (type: ActionType) =>
    actionQueue.some((a) => a?.type === type);
  (actionQueue as any).add = (action: any) => { actionQueue.push(action); };

  const creature: any = {
    id,
    objectType: GameObjectType.Creature,
    clientCombatMode: false,
    position: new Vector3(0, 0, 0),
    combatData: {},
    combatRound: undefined as CombatRound | undefined,
    actionQueue,
    clearAllActions: jest.fn(function(this: any){
      this.actionQueue.length = 0;
    }),
    isDead: () => false,
    onCombatRoundEnd: jest.fn(),
    bodyFuel: false,
  };
  creature.combatRound = new CombatRound(creature);
  return creature;
}

describe('grenade schedule → client combat mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(undefined);
  });

  it('setClientCombatMode(true) when scheduling a grenade throw', () => {
    const caster = makeCaster(100);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(caster);
    const foe = makeCaster(200);

    scheduleGrenadeLike({ caster, target: foe, itemType: 6 });

    expect(caster.clientCombatMode).toBe(true);
    expect(FollowerCamera.setCombatCameraActive).toHaveBeenCalledWith(true);
    expect(caster.combatRound.scheduledActionList.length).toBe(1);
    expect(caster.combatRound.scheduledActionList[0].actionType)
      .toBe(CombatActionType.ITEM_CAST_SPELL);
    expect(caster.actionQueue.actionTypeExists(ActionType.ActionCombat)).toBe(true);
  });

  it('does not force combat mode for non-grenade item casts', () => {
    const caster = makeCaster(102);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(caster);
    scheduleGrenadeLike({ caster, target: caster, itemType: 0x2d });
    expect(caster.clientCombatMode).toBe(false);
    expect(FollowerCamera.setCombatCameraActive).not.toHaveBeenCalled();
  });

  it('uses clearAllActions(true) when the player already has a pending schedule', () => {
    const caster = makeCaster(101);
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(caster);
    const foe = makeCaster(201);
    caster.combatRound.scheduledActionList.push({
      actionTimer: 0,
      actionType: CombatActionType.ATTACK,
    } as any);
    caster.combatRound.timer = 0;
    caster.actionQueue.add({ type: ActionType.ActionMoveToPoint });

    scheduleGrenadeLike({ caster, target: foe, itemType: 6 });

    expect(caster.clearAllActions).toHaveBeenCalledWith(true);
  });
});

describe('SpellCastInstance hand-hold release', () => {
  it('keeps mesh on hand until releaseFromHandHold then starts flight', () => {
    const owner: any = {
      position: new Vector3(0, 0, 0),
      model: {
        hasNode: (names: readonly string[]) => names.includes('handconjure'),
        getNodeWorldPosition: (names: readonly string[], out: Vector3) => {
          if(!names.includes('handconjure')) return false;
          out.set(1, 2, 3);
          return true;
        },
      },
      context: { group: { effects: { add: jest.fn() } } },
      spellTargetPosition: new Vector3(),
      combatData: {},
    };
    const spell = new TalentSpell(91);
    const instance = new SpellCastInstance(owner, undefined as any, spell);
    instance.targetLocation.set(10, 0, 0);
    instance.projectileTarget.set(10, 0, 0);
    instance.holdOnHand = true;
    instance.projectile = {
      position: new Vector3(),
      update: jest.fn(),
      dispose: jest.fn(),
      lookAt: jest.fn(),
      quaternion: { copy: jest.fn(), setFromUnitVectors: jest.fn() },
      up: new Vector3(0, 0, 1),
    } as any;
    instance.projectileHook = ['handconjure'];
    instance.projectileOrigin = new Vector3();
    instance.projectileCurve = {
      v0: new Vector3(),
      v2: new Vector3(10, 0, 0),
    } as any;

    instance.update(0.016);
    expect(instance.holdOnHand).toBe(true);
    expect(instance.projectile.position.x).toBe(1);
    expect(instance.projectileDistance).toBeUndefined();

    instance.releaseFromHandHold(2500);
    expect(instance.holdOnHand).toBe(false);
    expect(instance.impactAtProjectileLanding).toBe(true);
    expect(instance.castTime).toBe(2500);
    expect(instance.projectileOrigin.x).toBe(1);

    instance.update(0.016);
    expect(instance.projectileDistance).toBeDefined();
    expect(instance.impacted).toBe(false);
  });
});
