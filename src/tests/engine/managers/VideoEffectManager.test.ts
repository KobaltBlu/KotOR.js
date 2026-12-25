import { afterAll, beforeEach, describe, expect, it } from '@jest/globals';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameState } from '@engine/runtime/GameState';
import { VideoEffectManager } from '@engine/managers/VideoEffectManager';
import { MotionBlurController } from '@engine/render/MotionBlurController';

const effect = (type: GameEffectType, spell = -1) => ({ type, getSpellId: () => spell });
const leader = (...effects: ReturnType<typeof effect>[]) => ({ effects }) as any;
const forceSight = effect(GameEffectType.EffectForceSight, 176);
const fury = (spell: number) => effect(GameEffectType.EffectFury, spell);
const row = () => VideoEffectManager.videoEffectId;

describe('the screen effect of the leader\u2019s powers', () => {
  const old = GameState.VideoEffectManager;
  beforeEach(() => {
    (GameState as any).VideoEffectManager = VideoEffectManager;
    VideoEffectManager.videoEffects = Array.from({ length: 16 }, (_, i) => ({
      enableForceSight: i === 4, enableFury: i >= 7 && i <= 9, furyLevel: i - 6,
    })) as any;
    VideoEffectManager.Reset();
    MotionBlurController.speedBlurEnabled = false;
  });
  afterAll(() => {
    (GameState as any).VideoEffectManager = old;
    VideoEffectManager.Reset();
    MotionBlurController.speedBlurEnabled = false;
  });

  it('is on while the leader has Force Sight and goes off with it', () => {
    VideoEffectManager.UpdateForLeader(leader(forceSight), false);
    expect(row()).toBe(4);
    expect(VideoEffectManager.forceSightActive).toBe(true);
    // Another party member leads now: the first one's Force Sight no longer counts.
    VideoEffectManager.UpdateForLeader(leader(), false);
    expect(row()).toBe(-1);
    expect(VideoEffectManager.forceSightActive).toBe(false);
  });

  it.each([[164, 7], [165, 8], [166, 9], [271, 7], [272, 8], [273, 9]])('power %i shows Fury row %i', (spell, expected) => {
    VideoEffectManager.UpdateForLeader(leader(fury(spell)), false);
    expect(row()).toBe(expected);
    expect(VideoEffectManager.furyHeld).toBe(true);
    VideoEffectManager.UpdateForLeader(leader(), false);
    expect(row()).toBe(-1);
    expect(VideoEffectManager.furyHeld).toBe(false);
  });

  it('puts Force Sight before speed blur, and speed blur before Fury', () => {
    MotionBlurController.speedBlurEnabled = true;
    VideoEffectManager.UpdateForLeader(leader(fury(164)), false);
    expect(row()).toBe(-1);
    VideoEffectManager.UpdateForLeader(leader(fury(164), forceSight), false);
    expect(row()).toBe(4);
  });

  it('goes off in a conversation, and leaves other effects alone', () => {
    VideoEffectManager.UpdateForLeader(leader(forceSight), false);
    VideoEffectManager.UpdateForLeader(leader(forceSight), true);
    expect(row()).toBe(-1);
    VideoEffectManager.SetVideoEffect(3);
    VideoEffectManager.UpdateForLeader(leader(forceSight), true);
    expect(row()).toBe(3);
    VideoEffectManager.UpdateForLeader(leader(), false);
    expect(row()).toBe(3);
  });

  it('a scripted Fury view is not held still', () => {
    VideoEffectManager.SetVideoEffect(8);
    expect(VideoEffectManager.furyLevel).toBe(2);
    expect(VideoEffectManager.furyHeld).toBe(false);
  });
});
