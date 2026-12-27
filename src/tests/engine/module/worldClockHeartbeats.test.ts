/**
 * Module and area heartbeats come round every 6 seconds of world time, and the
 * weather's timer runs at full speed, though each has only every other frame.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { Module } from '@engine/module/Module';
import { Area } from '@engine/module/area/Area';
import { ModuleTimeManager } from '@engine/module/ModuleTimeManager';
import { ScriptHook } from '@core/enums/module/ScriptHook';

function setup(){
  const module: any = Object.create(Module.prototype);
  const area: any = Object.create(Area.prototype);
  module.timeManager = new ModuleTimeManager();
  module.timeManager.setMinutesPerHour(2);
  module._doUpdateFlip = 1;
  module._moduleHeartbeatInitialized = false;
  module.area = area;
  area.module = module;
  area._areaHeartbeatInitialized = false;
  area.weather = { aiUpdate: jest.fn() };
  const beats: Record<'module' | 'area', number[]> = { module: [], area: [] };
  const now = () => module.timeManager.pauseTime;
  module.scripts = { [ScriptHook.ModuleOnHeartbeat]: { run: () => beats.module.push(now()) } };
  area.scripts = { [ScriptHook.AreaOnHeartbeat]: { run: () => beats.area.push(now()) } };
  const play = (seconds: number, fps: number) => {
    for(let frame = 0; frame < seconds * fps; frame++){
      module.doUpdate(1 / fps);
      module.timeManager.update(1 / fps);
    }
  };
  return { module, area, beats, play };
}

describe('heartbeats by the world clock', () => {
  it.each([30, 60, 144])('run every 6 seconds at %i frames a second', (fps) => {
    const { beats, play } = setup();
    play(20, fps);
    for(const times of [beats.module, beats.area]){
      expect(times).toHaveLength(3);
      times.forEach((time, i) => expect(Math.abs(time - 6000 * (i + 1))).toBeLessThan(300));
    }
  });

  it("give the weather all the time that passed", () => {
    const { area, play } = setup();
    play(10, 60);
    const total = area.weather.aiUpdate.mock.calls.reduce((sum: number, [delta]: [number]) => sum + delta, 0);
    expect(total).toBeGreaterThan(9.9);
    expect(total).toBeLessThanOrEqual(10);
  });
});
