/**
 * When the weather is rolled for, and for what.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { WeatherCondition } from '@core/enums/module/WeatherCondition';
import { AreaWeather } from '@engine/module/area/AreaWeather';
import { GameState } from '@engine/runtime/GameState';

const before = GameState.GameKey;
afterEach(() => { GameState.GameKey = before; jest.restoreAllMocks(); });

const makeWeather = () => new AreaWeather({ flags: 0 } as any);

describe('weather rolls', () => {
  it('a chance of lightning alone brings storms in KotOR II only', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const weather = makeWeather();
    weather.chanceLightning = 100;
    GameState.GameKey = GameEngineType.KOTOR;
    expect(weather.rollWeatherChange().changed).toBe(false);
    GameState.GameKey = GameEngineType.TSL;
    expect(weather.rollWeatherChange()).toEqual({ type: WeatherCondition.RAIN, started: true, changed: true });
  });

  it.each([true, false])('a loaded game rolls at once (raining: %s)', async (raining) => {
    const weather = makeWeather();
    Object.assign(weather, { chanceRain: 50, fromSave: true, started: raining, currentWeather: WeatherCondition.RAIN });
    await weather.load();
    const roll = jest.spyOn(weather, 'rollWeatherChange');
    weather.aiUpdate(0.01);
    expect(roll).toHaveBeenCalledTimes(1);
    weather.aiUpdate(299);
    expect(roll).toHaveBeenCalledTimes(1);
  });
});
