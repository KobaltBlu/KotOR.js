import { advanceModelClip, isModelClipAtEnd } from '@apps/forge/helpers/advanceModelClip';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';

const LENGTH = 1;

function playing() {
  const manager = new OdysseyModelAnimationManager({ animLoops: [], bonesInitialized: false, animateFrame: false } as never);
  const clip = { type: 'OdysseyModelAnimation', name: 'cwalk', length: LENGTH, transition: 0, events: [], nodes: [] };
  manager.playAnimation(clip as never, AuroraAnimationFlag.LOOPING, { loop: true });
  const posed: number[] = [];
  const step = (delta: number, paused: boolean, looping: boolean) => advanceModelClip(
    manager.currentAnimationState, delta, { length: LENGTH, paused, looping },
    (d) => { manager.update(d); posed.push(manager.currentAnimationState.elapsed); },
  );
  return { manager, posed, step };
}

describe('advanceModelClip', () => {
  test('a clip that loops starts over', () => {
    const { manager, step } = playing();
    expect(step(0.75, false, true)).toBe(false);
    expect(step(0.5, false, true)).toBe(false);
    expect(manager.currentAnimationState.elapsed).toBeCloseTo(0.25);
  });

  test('a clip that does not loop stops on its last frame and stays there', () => {
    const { manager, posed, step } = playing();
    expect(step(0.75, false, false)).toBe(false);
    expect(step(0.5, false, false)).toBe(true);
    for (let i = 0; i < 3; i++) expect(step(0.5, true, false)).toBe(false);
    expect(manager.currentAnimation?.name).toBe('cwalk');
    expect(manager.currentAnimationState.elapsed).toBe(LENGTH);
    expect(manager.currentAnimationState.speed ?? 1).toBe(1);
    for (const at of posed.slice(1)) expect(at).toBeCloseTo(LENGTH, 3);
  });

  test('looping can be turned off and on while the clip plays', () => {
    const { manager, step } = playing();
    step(0.75, false, true);
    step(0.75, false, true);
    expect(step(0.75, false, false)).toBe(true);
    expect(step(0.25, false, true)).toBe(false);
    expect(manager.currentAnimationState.elapsed).toBeCloseTo(0.25);
  });

  test('a paused clip is posed at the time it shows', () => {
    const { posed, step } = playing();
    step(0.5, false, false);
    step(0.1, true, true);
    expect(posed[1]).toBeCloseTo(0.5);
  });

  test('the end is told from the rest of the clip', () => {
    expect(isModelClipAtEnd(1, 1)).toBe(true);
    expect(isModelClipAtEnd(0.9, 1)).toBe(false);
  });
});
