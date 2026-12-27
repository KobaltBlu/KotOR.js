/**
 * A knockdown holds the creature's combat round until it is over.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { animationIdMap: new Map() },
    PartyManager: { party: [] as unknown[] },
    GameKey: 'KOTOR',
    GameEffectFactory: { EffectSetState: class { constructor(){ return new Proxy({}, { get: () => () => {} }); } } },
  },
}));
jest.mock('@engine/odyssey', () => ({ OdysseyModelAnimation: { GetAnimation2DA: (): unknown => undefined } }));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));
jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: (): unknown => undefined,
  spawnCombatProjectile: jest.fn(),
}));

import { CombatRound } from '@engine/combat/CombatRound';
import { EffectKnockdown } from '@engine/effects/EffectKnockdown';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';

function knockDown(){
  const creature: any = {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    effects: [], equipment: {}, isDead: () => false, setAnimationState: jest.fn(), addEffect: jest.fn(),
  };
  creature.combatRound = new CombatRound(creature);
  const effect = new EffectKnockdown();
  effect.object = creature;
  effect.onApply();
  return { round: creature.combatRound as CombatRound, effect };
}

describe('knockdown and the combat round', () => {
  it('pauses it for as long as the creature is down', () => {
    const { round } = knockDown();
    round.roundStarted = true;
    round.master = true;
    for(let i = 0; i < 10; i++) round.update(1);
    expect(round.roundPaused).toBe(true);
    expect(round.timer).toBe(0);
  });

  it.each([[true, 0, true], [false, 1500, false]])('clearing actions keeps an endless pause only (%s)', (endless, ms, paused) => {
    const round = new CombatRound({ effects: [], equipment: {} } as any);
    round.pauseRound({} as any, ms, endless);
    const host: any = {
      objectType: GameObjectType.GameObject | GameObjectType.Creature,
      combatRound: round, actionQueue: [], setComputedPath: jest.fn(),
    };
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect(round.roundPaused).toBe(paused);
  });

  it('lets it run again afterwards, whoever paused it last', () => {
    const { round, effect } = knockDown();
    round.pauseRound({} as any, 500, true);
    effect.onRemove();
    expect(round.roundPaused).toBe(false);
    expect(round.infinitePause).toBe(false);
  });
});
