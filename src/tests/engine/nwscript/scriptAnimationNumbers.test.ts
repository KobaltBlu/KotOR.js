/**
 * The number a script gives PlayAnimation means a different animation in each
 * game for some values, and TSL scripts can name any animations.2da row.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { resolveCommandAnimation } from '@engine/module/animation/resolveScriptAnimationConstant';
import { resolveCreatureAnimation } from '@engine/module/animation/resolveCreatureAnimation';

const animations = Array.from({ length: 600 }, (_, index) => ({ index })) as any[];

function row(id: number, isTSL: boolean, extra: { modelType?: string; simple?: boolean } = {}): number | undefined {
  const constant = resolveCommandAnimation(id, { creature: true, modelType: extra.modelType ?? 'B' }, isTSL);
  return (resolveCreatureAnimation(constant, {
    simple: !!extra.simple, injured: false, poisoned: false, diseased: false, weaponType: 1,
    gameKey: isTSL ? GameEngineType.TSL : GameEngineType.KOTOR,
  }, animations) as any)?.index;
}

describe('script animation numbers', () => {
  it.each([
    [33, 51], [34, 47], [35, 457], [36, 316], [37, 317], [38, 318], [39, 319], [40, 320],
    [41, 461], [42, 42], [43, 333], [44, 5], [45, 72], [46, 458], [121, 63], [122, 310], [124, 461],
  ])('TSL number %i plays row %i, which is the plain idle in the first game', (id, expected) => {
    expect(row(id, true)).toBe(expected);
    expect(row(id, false)).toBe(6);
  });

  it('TSL takes 10000 + row for any row; the first game plays the idle', () => {
    expect(row(10258, true)).toBe(258);
    expect(row(10040, true)).toBe(40);
    expect(row(10040, false)).toBe(6);
  });

  it('19 is the ready stance in TSL and deactivate in the first game', () => {
    expect(row(19, true)).toBe(92);
    expect(row(19, false)).toBe(270);
    expect(row(20, true)).toBe(270);
    expect(row(20, false)).toBe(270);
  });

  it('116 chokes in the first game only', () => {
    expect(row(116, false)).toBe(72);
    expect(row(116, true)).toBe(6);
  });

  it('only full humanoid models inject themselves', () => {
    for(const isTSL of [false, true]){
      expect(row(112, isTSL, { modelType: 'B' })).toBe(37);
      expect(row(112, isTSL, { modelType: 'F' })).toBe(37);
      expect(row(112, isTSL, { modelType: 'S' })).toBe(6);
    }
  });

  it('a simple model walks normally where others sneak', () => {
    expect(row(44, true, { simple: true })).toBe(253);
  });

  it('a placeable knows only its own numbers', () => {
    for(const isTSL of [false, true]){
      expect(resolveCommandAnimation(202, { placeable: true }, isTSL)).toBe(ModulePlaceableAnimState.OPEN);
      expect(resolveCommandAnimation(5, { placeable: true }, isTSL)).toBe(ModulePlaceableAnimState.DEFAULT);
    }
  });
});
