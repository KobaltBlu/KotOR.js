/**
 * Starting a new module clears every party member's actions before the party
 * is stored. A door walk queued in the old module must not carry into the new
 * one: it would walk the leader back through the door it arrived by, and a
 * save made there would replay that walk on load.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { GameState } from '@engine/runtime/GameState';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';

describe('module change', () => {
  it('clears the queued actions of every party member', () => {
    const party = [0, 1, 2].map(() => ({ clearAllActions: jest.fn() }));
    (GameState as any).PartyManager = { party };
    ModuleLoadCoordinator.clearPartyActions();
    for(const member of party){
      expect(member.clearAllActions).toHaveBeenCalledWith(true);
    }
  });

  it('a missing party member does not stop the others being cleared', () => {
    const last = { clearAllActions: jest.fn() };
    (GameState as any).PartyManager = { party: [undefined, last] };
    expect(() => ModuleLoadCoordinator.clearPartyActions()).not.toThrow();
    expect(last.clearAllActions).toHaveBeenCalledWith(true);
  });

  it('LoadModule clears the party before storing the old module, but not when restoring a save', () => {
    const src = fs.readFileSync(srcPath('engine', 'runtime', 'ModuleLoadCoordinator.ts'), 'utf8');
    const branch = src.match(/if\(!GameState\.isLoadingSave\)\{([\s\S]*?)GameState\.module\.save\(true\)/);
    expect(branch).not.toBeNull();
    expect(branch![1]).toMatch(/ModuleLoadCoordinator\.clearPartyActions\(\)/);
  });
});
