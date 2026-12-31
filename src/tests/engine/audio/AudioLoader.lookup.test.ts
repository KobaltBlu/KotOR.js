/**
 * @jest-environment node
 *
 * Where a sound comes from. One kept in memory is found like any other file; one
 * that is streamed only ever comes from the streamsounds folder.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { KEYManager } from '@core/managers/KEYManager';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { AudioEmitter } from '@engine/audio/AudioEmitter';
import { AudioFile } from '@engine/audio/AudioFile';
import { AudioLoader } from '@engine/audio/AudioLoader';
import { GameState } from '@engine/runtime/GameState';

const { wav } = ResourceTypes;
const holding = (value: number, ...names: string[]) => {
  const erf = new ERFObject();
  for(const name of names) erf.addResource(name, wav, new Uint8Array([value]));
  return erf;
};
const OVERRIDE = 1, PATCH = 2, MODULE = 3, KEY = 4, STREAMED = 5, VOICE = 6;

let key: any;
let files: Record<string, number>;
beforeEach(async () => {
  ResourceLoader.InitCache();
  ResourceLoader.clearCache();
  ResourceLoader.OverrideFiles.clear();
  ResourceLoader.Resources = {};
  files = {};
  key = KEYManager.Key;
  KEYManager.Key = {
    getFileKey: (name: string) => (['all', 'lower', 'packed', 'c_rat_atk1'].includes(name) ? {} : undefined),
    getFileBuffer: async () => new Uint8Array([KEY]),
  } as any;
  await ResourceLoader.setPatchArchives([holding(PATCH, 'all', 'patched')]);
  await ResourceLoader.InitModuleCache([holding(MODULE, 'all', 'patched', 'lower', 'c_rat_atk1')]);
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: string) => {
    if(!(file in files)) throw new Error(`no such file: ${file}`);
    return new Uint8Array([files[file]]) as any;
  });
  jest.spyOn(AudioFile.prototype, 'getPlayableByteStream').mockImplementation(async function(this: any){ return this.data; });
  for(const name of ['error', 'log']) jest.spyOn(console, name as any).mockImplementation(() => {});
});
afterEach(async () => {
  jest.restoreAllMocks();
  await ResourceLoader.setPatchArchives([]);
  await ResourceLoader.InitModuleCache([]);
  ResourceLoader.OverrideFiles.clear();
  ResourceLoader.Resources = {};
  KEYManager.Key = key;
});

const streamed = (name: string, value = STREAMED) => { files[path.join('streamsounds', `${name}.wav`)] = value; };
const override = (name: string) => {
  const file = path.join('Override', `${name}.wav`);
  files[file] = OVERRIDE;
  ResourceLoader.registerOverrideFile(wav, name, file);
};

describe('a sound kept in memory', () => {
  it('comes from Override, then the patch, the module and the game', async () => {
    const from = async (name: string) => (await AudioLoader.LoadSound(name))[0];
    expect(await from('all')).toBe(PATCH);
    expect(await from('lower')).toBe(MODULE);
    expect(await from('packed')).toBe(KEY);
    override('all');
    expect(await from('ALL')).toBe(OVERRIDE);
  });

  it('is never taken from the streamed ones', async () => {
    streamed('al_wind');
    await expect(AudioLoader.LoadSound('al_wind')).rejects.toThrow('not found');
  });

  it('can be loaded again after its bytes were taken away', async () => {
    for(let i = 0; i < 2; i++){
      const data = await AudioLoader.LoadSound('lower');
      expect(data[0]).toBe(MODULE);
      structuredClone(data.buffer, { transfer: [data.buffer as ArrayBuffer] });
    }
  });
});

describe('a streamed sound', () => {
  it('comes from streamsounds, whatever else has its name', async () => {
    override('all');
    streamed('all');
    expect((await AudioLoader.LoadStreamSound('ALL'))[0]).toBe(STREAMED);
    await expect(AudioLoader.LoadStreamSound('packed')).rejects.toThrow();
  });
});

describe('an emitter', () => {
  const emitter = async (over: Record<string, unknown> = {}) => {
    const node = () => ({ connect(){}, disconnect(){}, gain: { value: 1, setValueAtTime(){}, cancelScheduledValues(){} } });
    const e = new AudioEmitter({
      currentAmbientScale: 1, addEmitter(){}, getSfxInput: node,
      audioCtx: {
        currentTime: 0, createGain: node, createPanner: node,
        decodeAudioData: async (data: ArrayBuffer) => ({ from: new Uint8Array(data)[0] }),
        createBufferSource: () => ({ ...node(), start(){}, stop(){}, playbackRate: { value: 1 } }),
      },
    } as any) as any;
    Object.assign(e, { type: AudioEmitterType.GLOBAL }, over);
    await e.load();
    return e;
  };
  const from = (sound: any) => sound?.buffer.from;

  const rules = GameState.SWRuleSet;
  beforeEach(() => {
    (globalThis as any).PannerNode ??= class {};
    GameState.SWRuleSet = { getPriorityGroupById: (): undefined => undefined } as any;
  });
  afterEach(() => { GameState.SWRuleSet = rules; });

  it('streams a creature sound with a place in the world, and no other', async () => {
    streamed('c_rat_atk1');
    streamed('lower');
    const near = await emitter({ type: AudioEmitterType.POSITIONAL, isWithinListenerRange: () => true, updateObstruction(){} });
    expect(from(await near.playSoundFireAndForget('c_rat_atk1'))).toBe(STREAMED);
    expect(from(await near.playSoundFireAndForget('lower'))).toBe(MODULE);
    const flat = await emitter();
    expect(from(await flat.playSoundFireAndForget('c_rat_atk1'))).toBe(MODULE);
  });

  it('keeps the two kinds apart when they share a name', async () => {
    streamed('lower');
    const e = await emitter();
    expect(from(await e.playSoundFireAndForget('lower'))).toBe(MODULE);
    expect(from(await e.playSoundFireAndForget('lower', true))).toBe(STREAMED);
    expect(from(await e.playSoundFireAndForget('lower'))).toBe(MODULE);
  });

  it('takes a spoken line from the voice folders', async () => {
    ResourceLoader.setResource(wav, 'nline', { file: 'voices/nline.wav' });
    files['voices/nline.wav'] = VOICE;
    const e = await emitter();
    expect(from(await e.playSpeech('NLine', 9))).toBe(VOICE);
  });

  it('streams a looping placed sound', async () => {
    streamed('lower');
    expect(from((await emitter({ sounds: ['lower'], isLooping: true, isStreamed: true })).currentSound)).toBe(STREAMED);
    expect(from((await emitter({ sounds: ['lower'] })).currentSound)).toBe(MODULE);
  });
});
