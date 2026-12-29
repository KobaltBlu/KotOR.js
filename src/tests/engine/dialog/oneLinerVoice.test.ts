/**
 * Saying a one-liner: voice and lips, no text.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { sayOneLiner } from '@engine/dialog/oneLinerVoice';

const line = (sound: string): any => ({ getBarkSoundResRef: () => sound, loadLIP: jest.fn(async () => true), resetLIP: jest.fn() });
const speaker = (plays: unknown): any => ({ audioEmitter: { playSpeech: jest.fn(async () => plays) } });

describe('one-liners', () => {
  it('play from the speaker, who moves their lips', async () => {
    const [who, entry] = [speaker({}), line('n_line01')];
    await sayOneLiner(who, entry);
    expect(who.audioEmitter.playSpeech).toHaveBeenCalledWith('n_line01', 9);
    expect(entry.speaker).toBe(who);
    expect(entry.loadLIP).toHaveBeenCalledWith('n_line01');
    expect(entry.resetLIP).not.toHaveBeenCalled();
  });

  it('leave the lips still without a voice', async () => {
    const [who, entry] = [speaker(undefined), line('n_line01')];
    await sayOneLiner(who, entry);
    expect(entry.resetLIP).toHaveBeenCalled();
    const silent = line('');
    await sayOneLiner(who, silent);
    expect(silent.loadLIP).not.toHaveBeenCalled();
  });
});
