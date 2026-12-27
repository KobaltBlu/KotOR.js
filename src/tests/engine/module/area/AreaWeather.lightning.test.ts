/**
 * Lightning flashes wash out area shadows and the next strike roll waits
 * 5–10 s after the flash ends.
 */
import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { AreaWeather } from "@engine/module/area/AreaWeather";
import { GameState } from "@engine/runtime/GameState";
import { WeatherCondition } from "@core/enums/module/WeatherCondition";

type WeatherInternals = {
  lightningSource: unknown;
  appliedWeather: WeatherCondition;
  lightningDelaySec: number;
  lightningFlashSec: number;
  updateLightning(delta: number): void;
  playThunder(close: boolean): void;
};

function makeWeather(shadowAlpha: number) {
  const area = { flags: 0, shadowAlpha } as unknown as ConstructorParameters<typeof AreaWeather>[0];
  const weather = new AreaWeather(area);
  const w = weather as unknown as WeatherInternals;
  weather.chanceLightning = 100;
  w.appliedWeather = WeatherCondition.RAIN;
  w.lightningSource = { animations: [{ name: 'flash01', length: 0.5 }, { name: 'flash02', length: 0.5 }, { name: 'flash03', length: 0.5 }] };
  w.playThunder = () => {};
  jest.spyOn(weather, 'isWeatherDisabledInCurrentRoom').mockReturnValue(false);
  return { weather, w, area: area as unknown as { shadowAlpha: number } };
}

describe("AreaWeather lightning", () => {
  const savedPM = GameState.PartyManager;
  afterEach(() => {
    (GameState as unknown as { PartyManager: unknown }).PartyManager = savedPM;
    jest.restoreAllMocks();
  });

  test("a flash dims shadows to 40% and the flash end restores them and re-rolls the delay", () => {
    (GameState as unknown as { PartyManager: unknown }).PartyManager = { getCurrentPlayer: () => ({ position: { x: 0, y: 0, z: 0 } }) };
    const { weather, w, area } = makeWeather(0.5);
    // Roll: delay draw, chance pass, flash (not distant thunder), offsets, flash name.
    jest.spyOn(Math, 'random').mockReturnValue(0.75);
    w.updateLightning(0.016);
    expect(weather.visual.lightning.visible).toBe(true);
    expect(area.shadowAlpha).toBeCloseTo(0.2);
    expect(GameState.shadowAlpha).toBeCloseTo(0.2);

    w.updateLightning(1);
    expect(weather.visual.lightning.visible).toBe(false);
    expect(area.shadowAlpha).toBeCloseTo(0.5);
    expect(GameState.shadowAlpha).toBeCloseTo(0.5);
    expect(w.lightningDelaySec).toBeGreaterThanOrEqual(5);
    expect(w.lightningDelaySec).toBeLessThan(10);
  });

  test("rain that came on in a sheltered room falls once the leader is outside", () => {
    (GameState as unknown as { PartyManager: unknown }).PartyManager = { getCurrentPlayer: (): unknown => undefined };
    const { weather, w } = makeWeather(0.5);
    const inside = jest.spyOn(weather, 'isWeatherDisabledInCurrentRoom').mockReturnValue(true);
    const state = w as unknown as { targetWeather: WeatherCondition; intensity: number; transitionMs: number; ensureWeatherModels: unknown; ensureLightningModel: unknown };
    state.ensureWeatherModels = async () => {};
    state.ensureLightningModel = async () => {};
    w.appliedWeather = WeatherCondition.CLEAR;
    Object.assign(state, { targetWeather: WeatherCondition.RAIN, intensity: 100, transitionMs: 0 });
    weather.update(0.016);
    expect(w.appliedWeather).toBe(WeatherCondition.CLEAR);
    inside.mockReturnValue(false);
    weather.update(0.016);
    expect(w.appliedWeather).toBe(WeatherCondition.RAIN);
  });

  test("dropping the lightning model mid-flash restores shadows", () => {
    (GameState as unknown as { PartyManager: unknown }).PartyManager = { getCurrentPlayer: () => ({ position: { x: 0, y: 0, z: 0 } }) };
    const { weather, w, area } = makeWeather(0.8);
    jest.spyOn(Math, 'random').mockReturnValue(0.75);
    w.updateLightning(0.016);
    expect(area.shadowAlpha).toBeCloseTo(0.32);
    weather.destroy();
    expect(area.shadowAlpha).toBeCloseTo(0.8);
  });
});
