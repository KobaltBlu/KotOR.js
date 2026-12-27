/**
 * The colour tint of TSL's doors and placeables.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { getModelTint } from '@engine/module/modelTint';

const rounded = (tint: readonly number[] | undefined) => tint?.map((v) => Math.round(v * 100) / 100);

describe('getModelTint', () => {
  beforeEach(() => { (GameState as any).GameKey = GameEngineType.TSL; });

  it('reads red from the low byte and centres on mid grey', () => {
    expect(rounded(getModelTint({ useTweakColor: true, tweakColor: 0x0080ff }))).toEqual([1, 0, -1]);
  });

  it('brightens chemical and plasteel containers', () => {
    const grey = { useTweakColor: true, tweakColor: 0x808080 };
    expect(rounded(getModelTint(grey, 'Chemical Drum'))).toEqual([0.32, 0.32, 0.32]);
    expect(rounded(getModelTint(grey, 'Plasteel Cylinder'))).toEqual([0.2, 0.2, 0.2]);
    expect(rounded(getModelTint(grey, 'Footlocker'))).toEqual([0, 0, 0]);
  });

  it('is off without the flag, and in K1', () => {
    expect(getModelTint({ useTweakColor: false, tweakColor: 0x101010 })).toBeUndefined();
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(getModelTint({ useTweakColor: true, tweakColor: 0x101010 })).toBeUndefined();
  });
});
