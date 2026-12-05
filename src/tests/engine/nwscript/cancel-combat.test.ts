/**
 * CancelCombat(oCreature) only cancels combat for that one creature.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { cancelCombatForScript } from '@engine/nwscript/cancel-combat';

function makeCreature(id: number){
  return {
    id,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    cancelCombat: jest.fn(),
  } as any;
}

describe('cancelCombatForScript', () => {
  it('cancels only the target, not the rest of the party', () => {
    const leader = makeCreature(1);
    const companion = makeCreature(2);
    cancelCombatForScript(companion);
    expect(companion.cancelCombat).toHaveBeenCalledTimes(1);
    expect(leader.cancelCombat).not.toHaveBeenCalled();
  });

  it('ignores non-creatures and invalid objects', () => {
    const placeable: any = { id: 3, objectType: GameObjectType.GameObject | GameObjectType.Placeable, cancelCombat: jest.fn() };
    cancelCombatForScript(placeable);
    cancelCombatForScript(undefined);
    expect(placeable.cancelCombat).not.toHaveBeenCalled();
  });
});

describe('CancelCombat opcode wiring', () => {
  for(const file of ['NWScriptDefK1.ts', 'NWScriptDefK2.ts']){
    it(`${file} action 54 uses the single-creature helper`, () => {
      const src = fs.readFileSync(srcPath('engine', 'nwscript', file), 'utf8');
      const m = src.match(/54:\s*\{[\s\S]*?name: ["']CancelCombat["'][\s\S]*?\n  \},/);
      expect(m).not.toBeNull();
      expect(m![0]).toMatch(/cancelCombatForScript\(args\[0\]\)/);
      expect(m![0]).not.toMatch(/PartyManager/);
    });
  }
});
