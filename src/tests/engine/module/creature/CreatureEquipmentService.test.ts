/**
 * Lightweight CreatureEquipmentService unit coverage.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameState } from '@engine/runtime/GameState';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { createTestRuntimeContext } from '@engine/runtime/context';

describe('CreatureEquipmentService', () => {
  it('a weapon is held at the size the appearance gives it, or its own', () => {
    const attachToHook = jest.fn();
    const weapon = { scale: { setScalar: jest.fn() }, setLightPriority: jest.fn() };
    const host: any = { model: { attachToHook }, creatureAppearance: { weaponscale: 1.5 } };
    const service = new CreatureEquipmentService(host, createTestRuntimeContext());
    service.attachWeapon('rhand', weapon as any);
    host.creatureAppearance = undefined;
    service.attachWeapon('lhand', weapon as any);
    expect(weapon.scale.setScalar.mock.calls).toEqual([[1.5], [1]]);
    expect(attachToHook.mock.calls).toEqual([['rhand', weapon], ['lhand', weapon]]);
  });

  it("the light of the player's own weapon goes before other weapons'", () => {
    const weapon = { scale: { setScalar: jest.fn() }, setLightPriority: jest.fn() };
    const host: any = { model: { attachToHook: jest.fn() } };
    const service = new CreatureEquipmentService(host, createTestRuntimeContext());
    service.attachWeapon('rhand', weapon as any);
    (GameState as any).PartyManager = { party: [host] };
    service.attachWeapon('rhand', weapon as any);
    delete (GameState as any).PartyManager;
    expect(weapon.setLightPriority.mock.calls).toEqual([[4], [2]]);
  });

  it('GetItemInSlot returns equipped items and undefined for empty slots', () => {
    const helmet = { tag: 'g_a_helmet01' };
    const host = {
      equipment: {
        HEAD: helmet,
        ARMOR: undefined as any,
        ARMS: undefined as any,
        RIGHTHAND: undefined as any,
        LEFTHAND: undefined as any,
        LEFTARMBAND: undefined as any,
        RIGHTARMBAND: undefined as any,
        IMPLANT: undefined as any,
        BELT: undefined as any,
        CLAW1: undefined as any,
        CLAW2: undefined as any,
        CLAW3: undefined as any,
        HIDE: undefined as any,
        RIGHTHAND2: undefined as any,
        LEFTHAND2: undefined as any,
      },
    };
    const service = new CreatureEquipmentService(host as any, createTestRuntimeContext());

    expect(service.GetItemInSlot(ModuleCreatureArmorSlot.HEAD)).toBe(helmet);
    expect(service.GetItemInSlot(ModuleCreatureArmorSlot.ARMOR)).toBeUndefined();
    expect(service.GetItemInSlot(ModuleCreatureArmorSlot.RIGHTHAND)).toBeUndefined();
  });
});
