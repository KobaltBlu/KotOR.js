/**
 * AssignCommand on an object that is not there drops the command silently, as
 * the game does (TSL 002EBO assigns to an object that does not exist).
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

afterEach(() => jest.restoreAllMocks());

describe('AssignCommand', () => {
  const assign = (NWScriptDefK1 as any).Actions[6];

  it('is AssignCommand', () => {
    expect(assign.name).toBe('AssignCommand');
  });

  it.each([undefined, null, 0x7f000000])('drops the command for %p without logging', (target) => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const runScript = jest.fn();
    const command = { script: { setCaller: jest.fn(), seekTo: jest.fn(), runScript }, offset: 0 };
    assign.action.call({}, [target, command]);
    expect(runScript).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
