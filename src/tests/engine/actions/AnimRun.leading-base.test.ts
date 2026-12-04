/**
 * A creature that stops (pause crossfades in over run) and moves again before
 * the crossfade ends must get its run clip back. The run is still on the stack
 * under the pause, but it is the clip being faded out, so it does not count as
 * playing; counting it left the pause easing in while the creature moved, a
 * frozen slide (end_m01aa: Trask waiting at end_door01, then running on).
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import type { OdysseyModelAnimation } from '@engine/odyssey/OdysseyModelAnimation';

function fakeAnim(name: string, length = 1, transition = 0.25): OdysseyModelAnimation {
  return {
    type: 'OdysseyModelAnimation',
    name,
    length,
    transition,
    nodes: [],
    events: [],
    _position: { x: 0, y: 0, z: 0 } as any,
    _quaternion: { x: 0, y: 0, z: 0, w: 1 } as any,
  } as OdysseyModelAnimation;
}

function makeManager(): OdysseyModelAnimationManager {
  const model: any = {
    bonesInitialized: true,
    animateFrame: false,
    animLoops: [],
    playEvent() {},
    nodes: new Map(),
  };
  return new OdysseyModelAnimationManager(model);
}

describe('leading base clip', () => {
  test('a clip under a newer crossfading base is not leading', () => {
    const mgr = makeManager();
    mgr.playAnimation(fakeAnim('run'), AuroraAnimationFlag.LOOPING, { loop: true })!.weight = 1;
    mgr.playAnimation(fakeAnim('pause1', 3, 1), AuroraAnimationFlag.LOOPING, { loop: true });
    mgr.update(0.3);

    expect(mgr.runs.map((r) => r.animation.name)).toEqual(['run', 'pause1']);
    expect(mgr.isLeadingBaseNamed('run')).toBe(false);
    expect(mgr.isLeadingBaseNamed('pause1')).toBe(true);
  });

  test('a finished clip fading out on top leaves the one under it leading', () => {
    const mgr = makeManager();
    mgr.playAnimation(fakeAnim('run'), AuroraAnimationFlag.LOOPING, { loop: true })!.weight = 1;
    const gesture = mgr.playAnimation(fakeAnim('g1'), AuroraAnimationFlag.FIRE_FORGET)!;
    gesture.fadingOut = true;

    expect(mgr.isLeadingBaseNamed('run')).toBe(true);
    expect(mgr.isLeadingBaseNamed('g1')).toBe(false);
  });

  test('playing run again takes it back from the pause', () => {
    const mgr = makeManager();
    mgr.playAnimation(fakeAnim('run'), AuroraAnimationFlag.LOOPING, { loop: true })!.weight = 1;
    mgr.playAnimation(fakeAnim('pause1', 3, 1), AuroraAnimationFlag.LOOPING, { loop: true });
    mgr.update(0.3);
    mgr.playAnimation(fakeAnim('run'), AuroraAnimationFlag.LOOPING, { loop: true });

    expect(mgr.isLeadingBaseNamed('run')).toBe(true);
    expect(mgr.currentAnimation?.name).toBe('run');
  });

  test('the creature decides whether its clip plays from the leading base', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../../../engine/module/creature/CreatureAnimationService.ts'),
      'utf8',
    );
    expect(source).toContain('animationManager?.isLeadingBaseNamed?.(desiredName)');
    expect(source).not.toContain('hasActiveBaseNamed?.(desiredName)');
  });
});
