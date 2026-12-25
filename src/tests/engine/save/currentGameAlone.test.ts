import { describe, expect, it } from '@jest/globals';
import { CurrentGame } from '@engine/save/CurrentGame';

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('work on the game\'s files', () => {
  it('is done one piece at a time, in order', async () => {
    const log: string[] = [];
    const piece = (name: string) => CurrentGame.alone(async () => { log.push(`${name} starts`); await later(); log.push(`${name} ends`); return name; });
    expect(await Promise.all([piece('a'), piece('b')])).toEqual(['a', 'b']);
    expect(log).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
  });

  it('goes on after a piece fails, and says that it did', async () => {
    const failed = CurrentGame.alone(async () => { throw new Error('disk full'); });
    const next = CurrentGame.alone(async () => 'saved');
    await expect(failed).rejects.toThrow('disk full');
    expect(await next).toBe('saved');
  });
});
