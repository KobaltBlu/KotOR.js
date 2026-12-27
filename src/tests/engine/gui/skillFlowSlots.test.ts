/**
 * How feat and power chart slots draw in each game, and what a click on a row picks.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));
jest.mock('@engine/loaders/textureSize', () => ({ textureSize: jest.fn() }));
jest.mock('@engine/gui/guiSpriteNode', () => ({ setGuiSpriteTexture: jest.fn() }));
jest.mock('@engine/gui/guiMatrix', () => ({ commitGuiTransform: jest.fn() }));

import { GameState } from '@engine/runtime/GameState';
import { pickChartEntry } from '@engine/gui/padNavigation';
import { getSkillFlowLook, getSkillFlowRowSize, SkillFlowStatus } from '@engine/gui/proto-item/protoItemVisuals';

describe('getSkillFlowLook', () => {
  it('hides the arrow to a locked slot and dims the one to a partly known slot', () => {
    for(const isTsl of [false, true]){
      expect(getSkillFlowLook(SkillFlowStatus.Locked, false, isTsl).arrowAlpha).toBe(0);
      expect(getSkillFlowLook(SkillFlowStatus.Partial, false, isTsl).arrowAlpha).toBe(0.25);
      expect(getSkillFlowLook(SkillFlowStatus.Available, false, isTsl).arrowAlpha).toBe(1);
    }
  });

  it('K1 frames owned and highlighted slots and leaves the back white', () => {
    expect(getSkillFlowLook(SkillFlowStatus.Owned, false, false).border).toEqual({ color: { r: 0, g: 1, b: 0 }, alpha: 0.5 });
    expect(getSkillFlowLook(SkillFlowStatus.Locked, true, false).border).toEqual({ color: { r: 1, g: 0, b: 0 }, alpha: 1 });
    expect(getSkillFlowLook(SkillFlowStatus.InGame, false, false).border).toBeUndefined();
    expect(getSkillFlowLook(SkillFlowStatus.InGame, true, false).border).toBeDefined();
    expect(getSkillFlowLook(SkillFlowStatus.Owned, true, false).fillColor).toEqual({ r: 1, g: 1, b: 1 });
  });

  it('TSL never frames a slot and tints its back by status', () => {
    const tint = (status: SkillFlowStatus, selected = false) => {
      const look = getSkillFlowLook(status, selected, true);
      expect(look.border).toBeUndefined();
      return look.fillColor;
    };
    expect(tint(SkillFlowStatus.Available)).toEqual({ r: 0.05, g: 0.35, b: 0.27 });
    expect(tint(SkillFlowStatus.Owned)).toEqual({ r: 0.1, g: 0.7, b: 0.55 });
    expect(tint(SkillFlowStatus.Locked)).toEqual({ r: 0.74, g: 0.11, b: 0 });
    expect(tint(SkillFlowStatus.InGame)).toEqual(tint(SkillFlowStatus.Available));
    expect(tint(SkillFlowStatus.InGame, true)).toEqual(tint(SkillFlowStatus.Chosen));
  });
});

describe('getSkillFlowRowSize', () => {
  it('gives TSL taller rows with the slots set in', () => {
    expect(getSkillFlowRowSize()).toEqual({ width: 242, height: 40, inset: 0 });
    GameState.GameKey = 'TSL' as any;
    expect(getSkillFlowRowSize()).toEqual({ width: 262, height: 44, inset: 2 });
    GameState.GameKey = 'KOTOR' as any;
  });
});

describe('pickChartEntry', () => {
  it('takes the entry under the pointer, or the first one', () => {
    expect(pickChartEntry(['a', 'b', 'c'], (tier) => tier === 2)).toBe('c');
    expect(pickChartEntry(['a', 'b'], () => false)).toBe('a');
  });

  it('does not reach past an empty step', () => {
    expect(pickChartEntry(['a', undefined, 'c'], (tier) => tier === 2)).toBe('a');
  });
});
