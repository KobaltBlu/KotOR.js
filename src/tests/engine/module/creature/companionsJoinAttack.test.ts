/**
 * TSL: companions with nothing to do attack the enemy the player picks.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameState } from "@engine/runtime/GameState";
import { CreatureCombatService } from "@engine/module/creature/CreatureCombatService";

const member = (attempted?: object, dead = false) => ({
  isDead: () => dead,
  attackCreature: jest.fn(),
  combatData: { lastAttemptedAttackTarget: attempted, setPlayerOrderedTarget: jest.fn() },
}) as any;
const enemy = (type = GameObjectType.Creature) => ({ objectType: GameObjectType.GameObject | type, isDead: () => false }) as any;

function order(party: any[], target: any, attacker = party[0]) {
  const service: any = Object.create(CreatureCombatService.prototype);
  Object.assign(service, { host: attacker, runtime: { getParty: () => party }, attackCreature: jest.fn() });
  service.playerAttackCreature(target);
  expect(service.attackCreature).toHaveBeenCalledWith(target, undefined);
}

describe("companions joining an attack", () => {
  const before = { key: GameState.GameKey, solo: GameState.SOLOMODE };
  beforeEach(() => { GameState.GameKey = GameEngineType.TSL; GameState.SOLOMODE = false; });
  afterEach(() => { GameState.GameKey = before.key; GameState.SOLOMODE = before.solo; });

  it("sends the idle ones only", () => {
    const idle = member(), busy = member({}), down = member(undefined, true);
    const target = enemy();
    order([member(), idle, busy, down], target);
    expect(idle.attackCreature).toHaveBeenCalledWith(target);
    expect(idle.combatData.playerOrderedTarget).toBe(target);
    expect(busy.attackCreature).not.toHaveBeenCalled();
    expect(busy.combatData.playerOrderedTarget).toBeUndefined();
    expect(down.attackCreature).not.toHaveBeenCalled();
  });

  it("does not happen in solo mode, in K1, or for a door", () => {
    const idle = member();
    GameState.SOLOMODE = true;
    order([member(), idle], enemy());
    GameState.SOLOMODE = false;
    order([member(), idle], enemy(GameObjectType.Door));
    GameState.GameKey = GameEngineType.KOTOR;
    order([member(), idle], enemy());
    expect(idle.attackCreature).not.toHaveBeenCalled();
  });
});
