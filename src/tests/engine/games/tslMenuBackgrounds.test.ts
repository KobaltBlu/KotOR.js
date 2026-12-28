/**
 * Every full-screen TSL menu draws black with the menu void behind it, so
 * nothing rendered underneath (the game world, another menu) bleeds through.
 * Overlays and modals sit over something on purpose, and the in-game screens
 * and sub-panels below are drawn over a scene or a menu that already covers it.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';

const TSL_MENUS = path.resolve(__dirname, '../../../engine/games/tsl/menu');
const K1_MENUS = path.resolve(__dirname, '../../../engine/games/kotor/menu');

/** Not full-screen menus: each is drawn over something that is meant to show. */
const DRAWN_OVER_SOMETHING: Record<string, string> = {
  InGameAreaTransition: 'a prompt over the game world',
  InGameBark: 'a bark bubble over the game world',
  InGameComputerCam: 'the computer camera view of the world',
  InGameDialog: 'conversation letterbox over the world',
  InGameOverlay: 'the in-game HUD',
  InGameWaitBox: 'a pop-up over character creation',
  MenuToolTip: 'a tooltip over another menu',
  MenuTop: 'the tab bar over the in-game menus',
  MenuDebug: 'the debug panel over the game',
  MenuKeyboardEntry: 'a key prompt over Keyboard Mapping',
  MenuTradeItems: 'the items to add, over the trade window',
  CharGenCustomPanel: 'a panel over CharGenMain',
  CharGenQuickOrCustom: 'a panel over CharGenMain',
  CharGenQuickPanel: 'a panel over CharGenMain',
};

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

/** The flag the TSL menu sets, else the one its K1 menu sets. */
function flag(tsl: string, k1: string, pattern: RegExp): string | undefined {
  return tsl.match(pattern)?.[1] ?? k1.match(pattern)?.[1];
}

const menus = fs.readdirSync(TSL_MENUS)
  .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
  .map((f) => {
    const name = f.replace(/\.ts$/, '');
    const tsl = read(path.join(TSL_MENUS, f));
    const k1 = read(path.join(K1_MENUS, f));
    return {
      name,
      overlay: flag(tsl, k1, /isOverlayGUI\s*=\s*(true|false)/) === 'true',
      background: flag(tsl, k1, /this\.background\s*=\s*'([^']*)'/),
      voidFill: flag(tsl, k1, /this\.voidFill\s*=\s*(true|false)/) === 'true',
    };
  });

describe('TSL menu backgrounds', () => {
  it('finds the TSL menus', () => {
    expect(menus.length).toBeGreaterThan(40);
  });

  it('draw every full-screen menu black over the void', () => {
    const fullScreen = menus.filter((m) => !m.overlay && !(m.name in DRAWN_OVER_SOMETHING));
    const wrong = fullScreen
      .filter((m) => m.background !== 'blackfill' || !m.voidFill)
      .map((m) => `${m.name}: background '${m.background}', voidFill ${m.voidFill}`);
    expect(wrong).toEqual([]);
  });

  it('only exempts menus that exist', () => {
    const names = new Set(menus.map((m) => m.name));
    for (const name of Object.keys(DRAWN_OVER_SOMETHING)) expect(names.has(name)).toBe(true);
  });
});
