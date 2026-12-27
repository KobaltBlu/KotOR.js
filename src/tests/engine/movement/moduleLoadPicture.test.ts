/**
 * The picture shown while a module loads: its own loadscreens.2da row, then
 * load_<module>.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearAreaTransitionBMP, consumeAreaTransitionLoadBackground } from '@engine/movement/areaTransitionBmp';
import { GameState } from '@engine/runtime/GameState';

beforeEach(() => {
  clearAreaTransitionBMP();
  (GameState as any).TwoDAManager = { datatables: new Map([['loadscreens', { rows: {
    0: { __index: 0, __rowlabel: 'default', bmpresref: 'LOAD_DEFAULT' },
    1: { __index: 1, __rowlabel: 'manm26mg', bmpresref: 'LOAD_SWOOP' },
    2: { __index: 2, __rowlabel: 'm12ab', bmpresref: 'LOAD_TURRET' },
  } }]]) };
});

describe('the load screen picture', () => {
  it('comes from the row named after the module', () => {
    expect(consumeAreaTransitionLoadBackground('manm26mg')).toBe('load_swoop');
    expect(consumeAreaTransitionLoadBackground('M12ab')).toBe('load_turret');
  });

  it('is named after a module without a row', () => {
    expect(consumeAreaTransitionLoadBackground('tar_m02aa')).toBe('load_tar_m02aa');
  });
});
