/**
 * AdjustReputation(oTarget, oSourceFactionMember, n) changes how the source's
 * faction feels about the target. Tatooine's Sand People disguise raises the
 * Sand People's opinion of the player this way; adjusting the other direction
 * left them hostile to a fully disguised party.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { adjustReputationForScript } from '@engine/nwscript/adjust-reputation';

const creature = (props: any = {}) => ({ objectType: GameObjectType.GameObject | GameObjectType.Creature, plot: false, ...props }) as any;
const placeable = (props: any = {}) => ({ objectType: GameObjectType.GameObject | GameObjectType.Placeable, plot: false, ...props }) as any;

describe('adjustReputationForScript', () => {
  it("adjusts the source faction's feelings about the target", () => {
    const factions = { AdjustFactionReputation: jest.fn() };
    const pc = creature();
    const tuskenFaction = placeable();
    adjustReputationForScript(factions, pc, tuskenFaction, 50);
    expect(factions.AdjustFactionReputation).toHaveBeenCalledWith(tuskenFaction, pc, 50);
  });

  it('does nothing when the source is a plot creature', () => {
    const factions = { AdjustFactionReputation: jest.fn() };
    adjustReputationForScript(factions, creature(), creature({ plot: true }), 50);
    expect(factions.AdjustFactionReputation).not.toHaveBeenCalled();
  });

  it('does nothing when the target is not a creature', () => {
    const factions = { AdjustFactionReputation: jest.fn() };
    adjustReputationForScript(factions, placeable(), creature(), 50);
    adjustReputationForScript(factions, creature(), undefined, 50);
    expect(factions.AdjustFactionReputation).not.toHaveBeenCalled();
  });
});

describe('AdjustReputation opcode wiring', () => {
  it('NWScriptDefK1 action 209 uses the helper with script argument order', () => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const m = src.match(/209:\s*\{[\s\S]*?name: ["']AdjustReputation["'][\s\S]*?\n  \},/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/adjustReputationForScript\(GameState\.FactionManager, args\[0\], args\[1\], args\[2\]\)/);
  });
});
