/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { noteScriptRun, tickScriptInputHold } from '@engine/controls/scriptInputHold';

describe('the script that takes the controls away', () => {
  it('holds them for a second in the second game', () => {
    noteScriptRun('a_createhk47', GameEngineType.KOTOR);
    expect(tickScriptInputHold(0.1)).toBe(false);
    noteScriptRun('k_ai_master', GameEngineType.TSL);
    expect(tickScriptInputHold(0.1)).toBe(false);
    noteScriptRun('a_createhk47', GameEngineType.TSL);
    expect(tickScriptInputHold(0.6)).toBe(true);
    expect(tickScriptInputHold(0.6)).toBe(true);
    expect(tickScriptInputHold(0.6)).toBe(false);
  });
});
