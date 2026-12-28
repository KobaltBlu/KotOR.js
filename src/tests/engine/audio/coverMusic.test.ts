/**
 * Music under a load screen and under the dark side ending.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioLoader } from '@engine/audio/AudioLoader';
import { isEvilEnding, isEvilEndingMusicWanted, startEvilEndingMusic, startLoadMusic, stopLoadMusic } from '@engine/audio/coverMusic';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';
import { GameState } from '@engine/runtime/GameState';
import { ModuleSaveTable } from '@engine/save/ModuleSaveTable';

const emitter = () => ({ setData: jest.fn(), play: jest.fn(async () => {}), stop: jest.fn(), name: '' });
const settle = () => new Promise((done) => setTimeout(done, 0));
let engine: any;

beforeEach(() => {
  engine = { loadMusicAudioEmitter: emitter(), movieMusicAudioEmitter: emitter() };
  (AudioEngine as any).engines = [engine];
  jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue(engine);
  jest.spyOn(AudioLoader, 'LoadMusic').mockImplementation(async () => new Uint8Array(4) as any);
});

describe('load screen music', () => {
  it('loops until the screen goes', async () => {
    startLoadMusic('mus_loadscreen');
    await settle();
    expect(engine.loadMusicAudioEmitter.play).toHaveBeenCalledWith(true);
    stopLoadMusic();
    expect(engine.loadMusicAudioEmitter.stop).toHaveBeenCalledTimes(1);
  });

  it('does not start when the screen went before the track was read', async () => {
    startLoadMusic('mus_loadscreen');
    stopLoadMusic();
    await settle();
    expect(engine.loadMusicAudioEmitter.play).not.toHaveBeenCalled();
  });

  it('is the default row\'s for a module without its own', () => {
    (GameState as any).TwoDAManager = { datatables: new Map([['loadscreens', { rows: {
      0: { __rowlabel: 'default', musicresref: 'mus_loadscreen' },
      1: { __rowlabel: 'danm13', musicresref: '****' },
      2: { __rowlabel: 'end_m01aa', musicresref: 'own' },
    } }]]) };
    expect(ModuleSaveTable.getLoadMusicForModule('danm13')).toBe('mus_loadscreen');
    expect(ModuleSaveTable.getLoadMusicForModule('unknown')).toBe('mus_loadscreen');
    expect(ModuleSaveTable.getLoadMusicForModule('END_M01AA')).toBe('own');
  });
});

describe('the dark side ending', () => {
  it('keeps its music until the credits close', () => {
    expect(isEvilEnding('55')).toBe(true);
    expect(isEvilEnding('54')).toBe(false);
    startEvilEndingMusic();
    expect(isEvilEndingMusicWanted()).toBe(true);
    const menu = Object.create(MenuCredits.prototype) as any;
    jest.spyOn(Object.getPrototypeOf(MenuCredits.prototype), 'hide').mockImplementation(() => {});
    menu.stopCreditsMusic = () => {};
    menu.hide();
    expect(isEvilEndingMusicWanted()).toBe(false);
  });
});
