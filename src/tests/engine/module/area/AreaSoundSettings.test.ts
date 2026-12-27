/**
 * An area's sound settings: what a file without them gives, the music delay a
 * script sets, and thunder in TSL.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { Area } from '@engine/module/area/Area';
import { AreaGITDeserializer } from '@engine/module/area/AreaGITDeserializer';
import { AreaWeather } from '@engine/module/area/AreaWeather';
import { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const state = GameState as any;
const saved = { GameKey: state.GameKey, audioEmitter: state.audioEmitter };
afterEach(() => { Object.assign(state, saved); });

describe('area sound settings', () => {
  it('missing ones take the defaults', () => {
    const git = new GFFObject();
    const props = new GFFStruct(100);
    props.addField(new GFFField(GFFDataType.INT, 'MusicDay')).setValue(12);
    git.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'AreaProperties')).addChildStruct(props);
    const area: any = new Area('', new GFFObject(), git);
    area.git = git;
    AreaGITDeserializer.deserialize(area, { setAreaAudioProperties: () => {} } as any);
    expect(area.audio.music).toEqual({ day: 12, night: 3, battle: 1, delay: 5000 });
    expect(area.audio.ambient).toEqual({ day: 1, dayVolume: 0, night: 2, nightVolume: 0 });
  });

  it('a delay set by a script is kept for the save', () => {
    const area: any = Object.create(Area.prototype);
    const setMusicDelay = jest.fn();
    Object.defineProperty(area, 'soundtrack', { value: { setMusicDelay } });
    area.audio = { music: { delay: 5000 } };
    area.musicBackgroundSetDelay(90000);
    expect(area.audio.music.delay).toBe(90000);
    expect(setMusicDelay).toHaveBeenCalledWith(90000);
  });

  it('ignore a background volume outside 0 to 100', () => {
    const area: any = Object.create(Area.prototype);
    area.objectType = GameObjectType.Area;
    area.audio = { ambient: { dayVolume: 50, nightVolume: 50 } };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ setAmbientDayVolume: jest.fn(), setAmbientNightVolume: jest.fn() } as any);
    for(const volume of [127, -1]){
      NWScriptDefK1.Actions[567].action.call({} as any, [area, volume]);
      NWScriptDefK1.Actions[568].action.call({} as any, [area, volume]);
    }
    expect(area.audio.ambient).toEqual({ dayVolume: 50, nightVolume: 50 });
    NWScriptDefK1.Actions[567].action.call({} as any, [area, 100]);
    expect(area.audio.ambient.dayVolume).toBe(100);
  });

  it('thunder in TSL is silent while the background sound is off', () => {
    const playSound = jest.fn();
    state.audioEmitter = { playSound };
    const heard = (game: GameEngineType, on: boolean) => {
      playSound.mockClear();
      state.GameKey = game;
      (AreaWeather.prototype as any).playThunder.call({ area: { isAmbientSoundOn: () => on } }, true);
      return playSound.mock.calls.length;
    };
    expect([heard(GameEngineType.TSL, false), heard(GameEngineType.TSL, true), heard(GameEngineType.KOTOR, false)]).toEqual([0, 1, 1]);
  });
});

it('a trigger is marked over the middle of its outline', () => {
  const trigger: any = new Trigger(new GFFObject());
  trigger.vertices = [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(4, 2, 0), new Vector3(0, 2, 0)];
  trigger.computePolygonBounds();
  const { x, y } = trigger.getReticleNode().position;
  expect([x, y]).toEqual([2, 1]);
  const lookathook = {};
  trigger.trapModel = { lookathook };
  expect(trigger.getReticleNode()).toBe(lookathook);
});
