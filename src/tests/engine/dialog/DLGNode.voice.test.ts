/**
 * @jest-environment node
 *
 * A line's sound (Sound, else VO_ResRef) plays with its lip sync whenever one
 * is named, and the line waits for it to stop. A line that is not voiced keeps
 * its reading time as well.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/audio', () => ({ AudioEmitter: class {} }));
jest.mock('@core/resource/LIPObject', () => ({ LIPObject: class {} }));
jest.mock('@engine/world/DialogMessageEntry', () => ({ DialogMessageEntry: class {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameFolderLoader } from '@core/loaders/GameFolderLoader';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { DLGNode } from '@engine/dialog/DLGNode';

/** Sound files that can be found. */
let files: string[] = [];
/** The stream folders are still being listed. */
let indexing = false;
beforeEach(() => {
  files = ['n_m1antras98027_', 'nm_sound', 'n_vo'];
  indexing = false;
  jest.spyOn(GameFolderLoader, 'isIndexingStreamAudio', 'get').mockImplementation(() => indexing);
  jest.spyOn(ResourceLoader, 'getResource').mockImplementation(
    ((_type: number, resref: string) => files.includes(resref) ? new Uint8Array(1) : undefined) as any
  );
  modules('modules/end_m01aa.rim', 'modules/end_m01aa_s.rim');
});

function modules(...paths: string[]) {
  ResourceLoader.ModuleArchives = paths.map(resource_path => ({ resource_path })) as any;
}

describe('a line without a delay of its own', () => {
  const load = (waitFlags: number, sound = '') => {
    const node = new DLGNode({} as any);
    node.delay = DLGNode.DELAY_UNSET;
    node.waitFlags = waitFlags;
    node.sound = sound;
    node.applyLoadDialogBaseMutations({ delayEntry: 0 } as any);
    return node;
  };

  it('has no reading time only when it is silent and has wait flags', () => {
    expect(load(DLGNode.WAIT_CAMERA).noReadingTime).toBe(true);
    expect(load(0).noReadingTime).toBe(false);
    expect(load(DLGNode.WAIT_CAMERA, 'nm_sound').noReadingTime).toBe(false);
  });
});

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
  it('waits for the voice of a line with SoundExists 0 without counting it as voiced', async () => {
    const { node, loadLIP, audio, emitter } = line(0, 'n_m1antras98027_');
    expect(await node.playVoiceOver(emitter as any)).toBe(true);
    expect(loadLIP).toHaveBeenCalledWith('n_m1antras98027_');
    expect(emitter.playStreamWave).toHaveBeenCalledWith('n_m1antras98027_');
    expect(node.getVoiceResRef()).toBe('');
    expect(node.checkList.voiceOverError).toBeFalsy();
    expect(node.checkList.voiceOverComplete).toBeFalsy();
    audio.onended!();
    expect(node.checkList.voiceOverComplete).toBe(true);
  });

  it('does not wait for the voice of an unvoiced line when its file is missing', async () => {
    const { node } = line(0, 'n_missing');
    const emitter = { playStreamWave: jest.fn(async () => undefined) };
    expect(await node.playVoiceOver(emitter as any)).toBe(false);
    expect(node.checkList.voiceOverError).toBe(true);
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

  it('keeps the lips still when the voice cannot be played', async () => {
    const { node, emitter } = line(1, 'n_missing');
    const resetLIP = jest.spyOn(node, 'resetLIP').mockImplementation(() => {});
    await node.playVoiceOver(emitter as any);
    expect(resetLIP).not.toHaveBeenCalled();
    emitter.playStreamWave.mockResolvedValue(undefined as any);
    jest.spyOn(node as any, 'onVoiceOverFailed').mockImplementation(() => {});
    expect(await node.playVoiceOver(emitter as any)).toBe(false);
    expect(resetLIP).toHaveBeenCalledTimes(1);
  });

  it('plays nothing without a sound', async () => {
    const { node, loadLIP, emitter } = line(0x80, '');
    expect(await node.playVoiceOver(emitter as any)).toBe(false);
    expect(loadLIP).not.toHaveBeenCalled();
    expect(emitter.playStreamWave).not.toHaveBeenCalled();
    expect(node.checkList.voiceOverError).toBe(true);
  });
});

describe('whether a line counts as voiced', () => {
  it('goes by the first bit of SoundExists when the _s.rim is loaded', () => {
    expect(line(1, 'n_missing').node.isVoiced()).toBe(true);
    expect(line(3, 'n_missing').node.isVoiced()).toBe(true);
    expect(line(2, 'n_vo').node.isVoiced()).toBe(false);
    expect(line(0x80, 'n_vo').node.isVoiced()).toBe(false);
  });

  it('goes by the file in a module without one', () => {
    modules('C:\\\\KotOR\\\\Modules\\\\custom.mod');
    expect(line(0, 'n_vo').node.isVoiced()).toBe(true);
    expect(line(1, 'n_missing').node.isVoiced()).toBe(false);
    indexing = true;
    expect(line(1, 'n_missing').node.isVoiced()).toBe(true);
  });

  it('is never so without a sound', () => {
    expect(line(1, '').node.isVoiced()).toBe(false);
  });
});

describe('lines shown with subtitles off', () => {
  const shown = (soundExists: number, vo: string, sound = '', animated = false) => {
    const { node } = line(soundExists, vo, sound);
    (node as any).dialog = { isAnimatedCutscene: animated };
    return node.isTextForced();
  };

  it('hides a line with a recorded voice', () => {
    expect(shown(1, 'n_vo')).toBe(false);
  });

  it('shows alien, silent and unrecorded lines', () => {
    expect(shown(1, 'n_vo', 'nm_sound')).toBe(true);
    expect(shown(3, 'n_vo')).toBe(true);
    expect(shown(0, 'n_vo')).toBe(true);
    expect(shown(1, '')).toBe(true);
  });

  it('hides them in an animated cutscene', () => {
    expect(shown(3, 'n_vo', '', true)).toBe(false);
    expect(shown(1, '', '', true)).toBe(false);
  });

  it('shows a line whose file is missing without an _s.rim, animated or not', () => {
    modules('modules/custom.mod');
    expect(shown(1, 'n_missing')).toBe(true);
    expect(shown(1, 'n_missing', '', true)).toBe(true);
    expect(shown(1, 'n_vo', '', true)).toBe(false);
  });
});

describe('the sound of a bark', () => {
  beforeEach(() => {
    (GameState as any).TLKManager = { GetStringById: (id: number) => id === 43028 ? { getDisplaySoundResRef: () => 'tlk_sound' } : undefined };
  });

  it('is the line\'s own whatever SoundExists says', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(line(0, 'n_vo').node.getBarkSoundResRef()).toBe('n_vo');
    expect(line(3, 'n_vo', 'nm_sound').node.getBarkSoundResRef()).toBe('nm_sound');
  });

  it('is one of three takes for an alien voice in TSL only', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(line(3, 'n_vo').node.getBarkSoundResRef()).toMatch(/^n_vo[123]$/);
    expect(line(1, 'n_vo').node.getBarkSoundResRef()).toBe('n_vo');
  });

  it('falls back to the sound the talk table lists for the text', () => {
    const { node } = line(3, '');
    expect(node.getBarkSoundResRef()).toBe('');
    node.textStrRef = 43028;
    expect(node.getBarkSoundResRef()).toBe('tlk_sound');
  });
});
