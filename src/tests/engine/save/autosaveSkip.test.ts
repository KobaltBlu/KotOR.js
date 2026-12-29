/**
 * Once a tool moves the party for filming, nothing autosaves (entering a
 * module or a script's DoSinglePlayerAutoSave) until a save is loaded: a
 * cutscene that ends by loading the next module must not write over the
 * player's Auto Save slot.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

const read = (...parts: string[]) => fs.readFileSync(srcPath(...parts), 'utf8');
const body = (src: string, start: string, length = 400) => src.slice(src.indexOf(start), src.indexOf(start) + length);

describe('skipAutoSave', () => {
  it('stops SaveGame.AutoSave itself, so scripts cannot autosave either', () => {
    const autoSave = body(read('engine', 'save', 'SaveGame.ts'), 'static async AutoSave(){', 120);
    expect(autoSave).toMatch(/if\(!GameState\.module \|\| ModuleLoadCoordinator\.skipAutoSave\)\{ return; \}/);
  });

  it('is cleared when a save is loaded', () => {
    const load = body(read('engine', 'save', 'SaveGame.ts'), '  async load(fromMainMenu = false){', 400);
    expect(load).toMatch(/ModuleLoadCoordinator\.skipAutoSave = false;/);
  });

  it('stays set after a machinima trip instead of being reset once the module loads', () => {
    const travel = body(read('engine', 'machinima', 'MachinimaDirector.ts'), 'static async travel(', 1400);
    expect(travel).toMatch(/ModuleLoadCoordinator\.skipAutoSave = true;/);
    expect(travel).not.toMatch(/skipAutoSave = false/);
  });
});
