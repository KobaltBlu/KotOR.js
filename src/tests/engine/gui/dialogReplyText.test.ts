/**
 * Reply rows are numbered for the PC's 1–9 keys and left plain on a pad,
 * as the Xbox games show them.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const gameState: any = { controls: { controllerHidesCursor: false, touchInputActive: false } };
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { replyNumbersHidden, replyRowText } from '@engine/gui/dialogReplyText';

function input(pad: boolean, touch = false){
  gameState.controls.controllerHidesCursor = pad;
  gameState.controls.touchInputActive = touch;
}

describe('reply row text', () => {
  it('numbers replies 1–9 and marks the rest with a dash in K1, counts on in TSL', () => {
    expect(replyRowText(0, 'Hello.', true)).toBe('1. Hello.');
    expect(replyRowText(8, 'Bye.', true)).toBe('9. Bye.');
    expect(replyRowText(9, 'More.', true)).toBe('-. More.');
    gameState.GameKey = GameEngineType.TSL;
    expect(replyRowText(9, 'More.', true)).toBe('10. More.');
    gameState.GameKey = GameEngineType.KOTOR;
  });

  it('leaves the number off when asked', () => {
    expect(replyRowText(0, 'Hello.', false)).toBe('Hello.');
  });

  it('hides numbers only while the pad drives the game', () => {
    input(false);
    expect(replyNumbersHidden()).toBe(false);
    expect(replyRowText(0, 'Hello.')).toBe('1. Hello.');
    input(true);
    expect(replyNumbersHidden()).toBe(true);
    expect(replyRowText(0, 'Hello.')).toBe('Hello.');
    // Touch also hides the cursor but has no pad: keep the numbers.
    input(true, true);
    expect(replyNumbersHidden()).toBe(false);
  });
});
