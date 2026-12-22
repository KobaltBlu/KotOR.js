/**
 * enter-DEAD SetAnimation DIE insert.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/nwscript/NWScriptInstance", () => ({ NWScriptInstance: class {} }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: {} }));

import { Creature } from "@engine/module/creature/Creature";
import { shouldSnapCombatReady } from '@engine/combat/combatRoundPause';

describe('resolveEnterDeadTransition', () => {
  it('inserts DIE when entering DEAD from combat READY', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.DEAD,
      ModuleCreatureAnimState.READY,
    )).toBe(ModuleCreatureAnimState.DIE);
  });

  it('inserts DIE1 when entering DEAD1 from a non-dead pose', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.DEAD1,
      ModuleCreatureAnimState.PAUSE,
    )).toBe(ModuleCreatureAnimState.DIE1);
  });

  it('keeps DEAD when already on DEAD', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.DEAD,
      ModuleCreatureAnimState.DEAD,
    )).toBe(ModuleCreatureAnimState.DEAD);
  });

  it('keeps DEAD when promoting from DIE (no re-insert)', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.DEAD,
      ModuleCreatureAnimState.DIE,
    )).toBe(ModuleCreatureAnimState.DEAD);
  });

  it('keeps DEAD1 when promoting from DIE1', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.DEAD1,
      ModuleCreatureAnimState.DIE1,
    )).toBe(ModuleCreatureAnimState.DEAD1);
  });

  it('does not remap non-DEAD requests', () => {
    expect(Creature.resolveEnterDeadTransition(
      ModuleCreatureAnimState.READY,
      ModuleCreatureAnimState.PAUSE,
    )).toBe(ModuleCreatureAnimState.READY);
  });
});

describe('resolveLeaveDeadTransition', () => {
  it('gets up from DEAD before any other animation', () => {
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.PAUSE,
      ModuleCreatureAnimState.DEAD,
    )).toBe(ModuleCreatureAnimState.GET_UP_DEAD);
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.READY,
      ModuleCreatureAnimState.DEAD1,
    )).toBe(ModuleCreatureAnimState.GET_UP_DEAD1);
  });

  it('gets up from a fall revived before it finished', () => {
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.PAUSE_INJ,
      ModuleCreatureAnimState.DIE,
    )).toBe(ModuleCreatureAnimState.GET_UP_DEAD);
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.PAUSE,
      ModuleCreatureAnimState.DIE1,
    )).toBe(ModuleCreatureAnimState.GET_UP_DEAD1);
  });

  it('keeps death-family requests and non-dead poses as asked', () => {
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.DEAD,
      ModuleCreatureAnimState.DEAD,
    )).toBe(ModuleCreatureAnimState.DEAD);
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.GET_UP_DEAD,
      ModuleCreatureAnimState.DEAD,
    )).toBe(ModuleCreatureAnimState.GET_UP_DEAD);
    expect(Creature.resolveLeaveDeadTransition(
      ModuleCreatureAnimState.PAUSE,
      ModuleCreatureAnimState.READY,
    )).toBe(ModuleCreatureAnimState.PAUSE);
  });
});

describe('shouldSnapCombatReady during enter-DEAD', () => {
  it('does not READY-snap living DIE or DEAD poses', () => {
    expect(shouldSnapCombatReady({
      dead: false,
      debilitated: false,
      resultsCalculated: false,
      scriptedDead: true,
    })).toBe(false);
  });
});
