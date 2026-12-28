/**
 * Minigame overlay animations are kept per model: the swoop race plays gearN
 * on the bike and on the HUD camera, and both have to stay on.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/module';
import { MiniGameEnemy } from '@engine/module/minigame/MiniGameEnemy';
import { playMiniGameAnimation, removeModelOverlay, removeOverlays, updateOverlays } from '@engine/module/minigame/mgOverlayAnimations';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';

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

const clip = (name: string): any => ({ type: 'OdysseyModelAnimation', name, length: 1, transition: 0, nodes: [], events: [] });

/** A model as the minigame drives it, one second to every clip. */
const makeModel = (...names: string[]): any => {
  const model: any = Object.create(GpuOdysseyModel.prototype);
  Object.assign(model, {
    bonesInitialized: true, animateFrame: false, visible: true, animLoops: [], nodes: new Map(),
  });
  const clips = new Map(names.map((name) => [name.toLowerCase(), clip(name)]));
  Object.defineProperty(model, 'odysseyAnimationMap', { value: clips });
  model.resolveAnimation = (name: string) => clips.get(name.toLowerCase());
  model.animationManager = new OdysseyModelAnimationManager(model);
  model.update = (delta: number) => model.animationManager.update(delta);
  return model;
};
const playing = (model: any) => model.animationManager.currentAnimation?.name;

describe('playing a clip on a minigame object', () => {
  const setup = () => {
    const model = makeModel('Ready_01', 'damage', 'boost', 'gear1l');
    const overlays: any[] = [];
    return {
      model, overlays,
      play: (name: string, loop: boolean, queue = false, over = false) => playMiniGameAnimation(overlays, [model], name, loop, queue, over),
      step: (delta: number) => { model.update(delta); updateOverlays(overlays, delta); },
    };
  };

  it('loops only when asked to', () => {
    const { model, play, step } = setup();
    play('Ready_01', true);
    for(let i = 0; i < 5; i++) step(0.6);
    expect(playing(model)).toBe('Ready_01');
    play('boost', false);
    step(0.6);
    expect(playing(model)).toBe('boost');
    step(0.6);
    expect(playing(model)).toBeUndefined();
  });

  it('starts a queued clip when the one before it is done', () => {
    const { model, overlays, play, step } = setup();
    play('Ready_01', true);
    play('damage', false);
    play('Ready_01', true, true);
    step(0.6);
    expect(playing(model)).toBe('damage');
    step(0.6);
    step(0.1);
    expect(playing(model)).toBe('Ready_01');
    expect(overlays).toHaveLength(0);
  });

  it('keeps a waiting clip behind one that cuts in', () => {
    const { model, play, step } = setup();
    play('damage', false);
    play('Ready_01', true, true);
    play('boost', false);
    step(0.6);
    expect(playing(model)).toBe('boost');
    step(0.6);
    step(0.1);
    expect(playing(model)).toBe('Ready_01');
  });

  it('drops an overlay played once, and keeps one that loops', () => {
    const { overlays, play, step } = setup();
    play('boost', false, false, true);
    play('gear1l', true, false, true);
    for(let i = 0; i < 4; i++) step(0.6);
    expect(overlays.map((m) => m.currentAnimation.name)).toEqual(['gear1l']);
  });

  it.each(['', 'NULL'])('stops everything for the name "%s"', (name) => {
    const { model, overlays, play } = setup();
    play('Ready_01', true);
    play('gear1l', true, false, true);
    play(name, false);
    expect(playing(model)).toBeUndefined();
    expect(overlays).toHaveLength(0);
  });
});

describe('a minigame enemy', () => {
  const enemy = (model: any): any => Object.assign(Object.create(MiniGameEnemy.prototype), {
    models: [model], animationManagers: [], idledModels: new WeakSet(), alive: true, hit_points: 10,
    invince: 0, sphere: {}, prevHitModelWorld: {}, gunBanks: [], scripts: {},
    getHitModelWorld(){}, syncWorldSphereAndAudio(){},
  });
  const step = (e: any, delta: number) => { try{ e.update(delta); }catch{ /* the rest of update needs a track */ } };

  it('idles, and plays a script\'s clip without falling back to idle at once', () => {
    const model = makeModel('Ready_01', 'damage', 'boost');
    const e = enemy(model);
    step(e, 0.6);
    step(e, 0.6);
    expect(playing(model)).toBe('Ready_01');
    e.playAnimation('boost', 0, 0, 0);
    step(e, 0.6);
    expect(playing(model)).toBe('boost');
  });

  it('goes back to idle after being hit, with nothing left playing over it', () => {
    const model = makeModel('Ready_01', 'damage');
    const e = enemy(model);
    step(e, 0.1);
    for(let i = 0; i < 3; i++) e.hit();
    step(e, 0.6);
    expect(playing(model)).toBe('damage');
    step(e, 0.6);
    step(e, 0.1);
    expect(playing(model)).toBe('Ready_01');
    expect(e.animationManagers).toHaveLength(0);
  });
});
