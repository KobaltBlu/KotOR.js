/**
 * Two TSL item properties: a weapon made for it cuts doors open as a lightsaber
 * does, and sound-dampening gear silences the steps of a sneaking wearer.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { GameState } from '@engine/runtime/GameState';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { Creature } from '@engine/module/creature/Creature';

const item = (property?: number, lightsaber = false): any => ({
  isLightsaber: () => lightsaber,
  hasProperty: (name: number) => name === property,
});

describe('door cutting', () => {
  const canCut = (weapon?: any) => {
    ActionMenuManager.oPC = { equipment: { RIGHTHAND: weapon } } as any;
    return ActionMenuManager.oPCCanCutDoors();
  };
  it('needs a lightsaber or a weapon made for it in the main hand', () => {
    expect(canCut(item(undefined, true))).toBe(true);
    expect(canCut(item(ModuleItemProperty.DoorSabering))).toBe(true);
    expect(canCut(item(ModuleItemProperty.DoorCutting))).toBe(false);
    expect(canCut(undefined)).toBe(false);
  });
});

describe('silent steps', () => {
  const silent = (stealthMode: boolean, worn: any, game = GameEngineType.TSL) => {
    GameState.GameKey = game;
    return (Creature.prototype as any).hasSilentSteps.call({ stealthMode, equipment: { ARMOR: worn, HEAD: undefined } });
  };
  it('needs sound-dampening gear and stealth mode, in TSL', () => {
    const quiet = item(ModuleItemProperty.DampenSound);
    expect(silent(true, quiet)).toBe(true);
    expect(silent(false, quiet)).toBe(false);
    expect(silent(true, item())).toBe(false);
    expect(silent(true, quiet, GameEngineType.KOTOR)).toBe(false);
  });
});
