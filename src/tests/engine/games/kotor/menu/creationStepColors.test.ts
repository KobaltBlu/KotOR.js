/**
 * The colours of the numbered steps in character creation and level-up.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { styleCharGenSteps } from '@engine/games/kotor/menu/charGenSteps';
import { MenuLevelUp } from '@engine/games/kotor/menu/MenuLevelUp';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;

const K1_YELLOW = [0.980392, 1, 0];
const K1_BLUE = [0, 0.658824, 0.980392];
const K1_OFF = [0, 0.33, 0.49];
const TSL_KHAKI = [0.7, 0.7, 0.6];
const TSL_OFF = [0.13, 0.9, 0.7];

const control = (): any => ({
  show(){}, hide(){}, setText(){}, showHighlight(){}, hideHighlight(){}, setPulsingAlpha(){},
  setTextColor(...rgb: number[]){ this.text = rgb; },
  setBorderColor(...rgb: number[]){ this.border = rgb; },
});

const steps = (count: number) => Array.from({ length: count }, () => ({ btn: control(), lbl: control(), num: control() }));

function levelUp(currentStep: number): any {
  const menu = Object.create(MenuLevelUp.prototype);
  Object.assign(menu, { currentStep, firstStep: 1, BTN_BACK: control(), BTN_CANCEL: control() });
  steps(5).forEach(({ btn, lbl, num }, i) => {
    Object.assign(menu, { [`BTN_STEPNAME${i + 1}`]: btn, [`LBL_${i + 1}`]: lbl, [`LBL_NUM${i + 1}`]: num });
  });
  LevelUpManager.draft = { hasSkillsStep: true, hasFeatsStep: true } as any;
  menu.applyStepVisibility();
  return menu;
}

const canCancel = LevelUpManager.canCancel;
afterEach(() => {
  LevelUpManager.draft = null as any;
  LevelUpManager.canCancel = canCancel;
});

describe('character creation steps', () => {
  it('shows every step but the current one switched off', () => {
    G.GameKey = GameEngineType.KOTOR;
    const slots = steps(3);
    styleCharGenSteps(slots, 1);
    expect(slots.map(({ btn }) => btn.text)).toEqual([K1_OFF, K1_YELLOW, K1_OFF]);
    expect(slots.map(({ num }) => num.text)).toEqual([K1_OFF, K1_YELLOW, K1_OFF]);
    expect(slots.map(({ btn }) => btn.disableSelection)).toEqual([true, false, true]);
    expect(slots[0].btn.border).toBeUndefined();
  });

  it('TSL: finished and coming steps share a text colour and differ in their border', () => {
    G.GameKey = GameEngineType.TSL;
    const slots = steps(3);
    styleCharGenSteps(slots, 1);
    expect(slots.map(({ btn }) => btn.text)).toEqual([TSL_OFF, TSL_KHAKI, TSL_OFF]);
    expect(slots.map(({ num }) => num.text)).toEqual([TSL_OFF, TSL_KHAKI, TSL_OFF]);
    expect(slots.map(({ btn }) => btn.border)).toEqual([[0.05, 0.35, 0.27], TSL_KHAKI, [0.4, 0.4, 0.3]]);
  });
});

describe('level-up steps', () => {
  it('shows the other steps, and Back on the first one, switched off', () => {
    G.GameKey = GameEngineType.KOTOR;
    LevelUpManager.canCancel = false;
    const menu = levelUp(1);
    expect(menu.BTN_STEPNAME2.text).toEqual(K1_YELLOW);
    expect(menu.BTN_STEPNAME3.text).toEqual(K1_OFF);
    expect(menu.LBL_NUM5.text).toEqual(K1_OFF);
    expect(menu.BTN_BACK.text).toEqual(K1_OFF);
    expect(levelUp(2).BTN_BACK.text).toEqual(K1_BLUE);
  });

  it('TSL: Back is grey only when the level-up cannot be cancelled', () => {
    G.GameKey = GameEngineType.TSL;
    LevelUpManager.canCancel = false;
    const menu = levelUp(1);
    expect(menu.BTN_STEPNAME3.text).toEqual(TSL_OFF);
    expect(menu.BTN_BACK.text).toEqual([0.4, 0.4, 0.3]);
    LevelUpManager.canCancel = true;
    expect(levelUp(1).BTN_BACK.text).toEqual([0.1, 0.7, 0.55]);
  });
});
