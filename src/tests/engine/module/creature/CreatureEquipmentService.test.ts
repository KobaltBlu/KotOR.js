/**
 * Lightweight CreatureEquipmentService unit coverage.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { createTestRuntimeContext } from '@engine/runtime/context';

describe('CreatureEquipmentService', () => {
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
