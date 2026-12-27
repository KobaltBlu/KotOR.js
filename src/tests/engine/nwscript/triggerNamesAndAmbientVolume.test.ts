/**
 * GetName gives scripts a trigger's own name, a mine's too, and the area's
 * background sound volume runs to 100 on a scale whose loudest is 127.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { CExoLocString } from '@core/resource/CExoLocString';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { Area } from '@engine/module/area/Area';
import { Trigger } from '@engine/module/Trigger';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

afterEach(() => { jest.restoreAllMocks(); });

const run = (id: number, ...args: any[]) => (NWScriptDefK1.Actions[id].action as any).call({}, args);

describe('GetName', () => {
  it('names triggers and mines as the editor did', () => {
    const name = new CExoLocString();
    name.addSubString('Hall trigger', 0);
    for(const type of [ModuleTriggerType.GENERIC, ModuleTriggerType.TRAP]){
      const trigger: any = Object.create(Trigger.prototype);
      Object.assign(trigger, { objectType: GameObjectType.Trigger, type, trapName: 'Minor Frag Mine', localizedName: name });
      expect(run(253, trigger)).toBe('Hall trigger');
    }
  });
});

describe('area background sound volume', () => {
  it('is out of 127 from the area and from scripts', () => {
    const day = jest.fn(), night = jest.fn();
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ setAmbientDayVolume: day, setAmbientNightVolume: night } as any);
    const area: any = Object.create(Area.prototype);
    Object.assign(area, { objectType: GameObjectType.Area, audio: { ambient: { dayVolume: 100, nightVolume: 50 } } });
    area.applyAmbientVolumes();
    run(567, area, 60);
    run(568, area, 0);
    expect(day.mock.calls).toEqual([[100 / 127], [60 / 127]]);
    expect(night.mock.calls).toEqual([[50 / 127], [0]]);
  });
});
