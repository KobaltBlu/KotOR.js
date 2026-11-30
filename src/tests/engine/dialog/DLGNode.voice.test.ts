/**
 * @jest-environment node
 *
 * A line's sound (Sound, else VO_ResRef) plays with its lip sync whenever one
 * is named; SoundExists only decides whether the voice times the line.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/audio', () => ({ AudioEmitter: class {} }));
jest.mock('@core/resource/LIPObject', () => ({ LIPObject: class {} }));
jest.mock('@engine/world/DialogMessageEntry', () => ({ DialogMessageEntry: class {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));

import { DLGNode } from '@engine/dialog/DLGNode';

function line(soundExists: number, vo: string, sound = '') {
  const node = new DLGNode({} as any);
  node.soundExists = soundExists;
  node.vo_resref = vo;
  node.sound = sound;
  const loadLIP = jest.spyOn(node, 'loadLIP').mockResolvedValue(true);
  const audio: { onended?: () => void } = {};
  const emitter = { playStreamWave: jest.fn(async (_resref: string) => audio) };
  return { node, loadLIP, audio, emitter };
}

describe('DLGNode voice-over', () => {
  it('plays the voice and lips of a line with SoundExists 0, untimed', async () => {
    const { node, loadLIP, audio, emitter } = line(0, 'n_m1antras98027_');
    expect(await node.playVoiceOver(emitter as any)).toBe(true);
    expect(loadLIP).toHaveBeenCalledWith('n_m1antras98027_');
    expect(emitter.playStreamWave).toHaveBeenCalledWith('n_m1antras98027_');
    expect(node.getVoiceResRef()).toBe('');
    expect(node.checkList.voiceOverError).toBe(true);
    expect(audio.onended).toBeUndefined();
  });

  it('times a line by its voice when SoundExists is set, preferring Sound', async () => {
    const { node, loadLIP, audio, emitter } = line(1, 'n_vo', 'nm_sound');
    expect(await node.playVoiceOver(emitter as any)).toBe(true);
    expect(loadLIP).toHaveBeenCalledWith('nm_sound');
    expect(emitter.playStreamWave).toHaveBeenCalledWith('nm_sound');
    node.checkList.voiceOverComplete = false;
    audio.onended!();
    expect(node.checkList.voiceOverComplete).toBe(true);
  });

  it('plays nothing without a sound', async () => {
    const { node, loadLIP, emitter } = line(0x80, '');
    expect(await node.playVoiceOver(emitter as any)).toBe(false);
    expect(loadLIP).not.toHaveBeenCalled();
    expect(emitter.playStreamWave).not.toHaveBeenCalled();
    expect(node.checkList.voiceOverError).toBe(true);
  });
});
