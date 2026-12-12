/**
 * Drop-downs are for KotOR.js's own menus: the games' original menus keep
 * the controls their .gui files describe.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';

const ALLOWED = new Set(['MenuEnhancedGraphics.ts']);

function menuFiles(): string[] {
  const games = path.resolve(__dirname, '../../../engine/games');
  const files: string[] = [];
  for(const game of fs.readdirSync(games)){
    const dir = path.join(games, game, 'menu');
    if(!fs.existsSync(dir)) continue;
    for(const file of fs.readdirSync(dir)) if(file.endsWith('.ts')) files.push(path.join(dir, file));
  }
  return files;
}

describe('drop-down scope', () => {
  it('finds the menu sources', () => {
    expect(menuFiles().length).toBeGreaterThan(20);
  });

  it('is used only by KotOR.js menus', () => {
    const users = menuFiles()
      .filter((file) => /GUIDropDown/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.basename(file));
    for(const name of users) expect(ALLOWED.has(name)).toBe(true);
  });
});
