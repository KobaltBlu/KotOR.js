/**
 * Minigame overlay animations are kept per model: the swoop race plays gearN
 * on the bike and on the HUD camera, and both have to stay on.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { removeModelOverlay, removeOverlays } from '@engine/module/minigame/mgOverlayAnimations';

const overlay = (model: string, name: string) => ({ model, currentAnimation: { name } });

describe('minigame overlay animations', () => {
  it('replacing a name on one model leaves the other models\' copies', () => {
    const managers = [overlay('bike', 'gear1l'), overlay('hud', 'gear1l')];
    removeModelOverlay(managers, 'distort', 'gear1l');
    expect(managers).toHaveLength(2);
    removeModelOverlay(managers, 'bike', 'gear1l');
    expect(managers.map((m) => m.model)).toEqual(['hud']);
  });

  it('matches names without regard to case', () => {
    const managers = [overlay('hud', 'minone0')];
    removeModelOverlay(managers, 'hud', 'MinOne0');
    expect(managers).toHaveLength(0);
  });

  it('removing a name drops it from every model', () => {
    const managers = [overlay('bike', 'boost'), overlay('hud', 'boost'), overlay('hud', 'gear2l')];
    removeOverlays(managers, 'Boost');
    expect(managers.map((m) => m.currentAnimation.name)).toEqual(['gear2l']);
  });
});
