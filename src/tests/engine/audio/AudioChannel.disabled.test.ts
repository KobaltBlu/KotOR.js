/**
 * The INI's Disable Sound: every channel of the game's own sound is silent.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it } from '@jest/globals';
import { AudioChannel } from '@engine/audio/AudioEngine';
import { AudioEngineChannel } from '@core/enums/audio/AudioEngineChannel';

const context = { createGain: () => ({ gain: { value: 1 } }) } as unknown as BaseAudioContext;

afterEach(() => { AudioChannel.disabled = false; });

describe('Disable Sound', () => {
  it('silences the game whatever its volumes are, and nothing else', () => {
    const music = new AudioChannel(AudioEngineChannel.MUSIC, context);
    const added = new AudioChannel(AudioEngineChannel.ADDED, context);
    AudioChannel.disabled = true;
    music.setGain(0.8);
    added.setGain(1);
    expect(music.getGainNode().gain.value).toBe(0);
    expect(added.getGainNode().gain.value).toBe(1);
    expect(music.getGain()).toBe(0.8);
    AudioChannel.disabled = false;
    music.refresh();
    expect(music.getGainNode().gain.value).toBe(0.8);
  });
});
