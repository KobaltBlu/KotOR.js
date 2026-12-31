import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
jest.mock('@engine/runtime/GameLoop', () => ({ GameLoop: { holdTick: null as (() => boolean) | null, followDisplay: false, applyVSyncOption: jest.fn() } }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: { OnReadyCalled: true, loadingTextures: false } }));
jest.mock('@engine/loaders/TextureLoader', () => ({ TextureLoader: { queue: [] as unknown[] } }));
import { LoopRest } from '@engine/combat-sim/LoopRest';
import { TextureLoader } from '@engine/loaders/TextureLoader';
import { GameLoop } from '@engine/runtime/GameLoop';

let now = 0;
let doing: 'loading' | 'moving' | 'still';
let rest: LoopRest;
let host: HTMLElement;
const page = globalThis as { window?: unknown };
const { window: before } = page;
const holds = () => GameLoop.holdTick!();

beforeEach(() => {
  now = 0;
  doing = 'moving';
  jest.spyOn(performance, 'now').mockImplementation(() => now);
  page.window = new EventTarget();
  host = new EventTarget() as HTMLElement;
  rest = new LoopRest(() => doing);
  rest.begin(host);
});

afterEach(() => {
  rest.end();
  TextureLoader.queue.length = 0;
  jest.restoreAllMocks();
  page.window = before;
});

describe('a game shown in a page', () => {
  test('keeps to the screen while it runs, and gives that back after', () => {
    expect(GameLoop.followDisplay).toBe(true);
    rest.end();
    expect(GameLoop.followDisplay).toBe(false);
    expect(GameLoop.holdTick).toBeNull();
  });

  test('goes on while something moves, however long that is', () => {
    now = 60000;
    expect(holds()).toBe(false);
  });

  test('rests a moment after it was paused', () => {
    holds();
    doing = 'still';
    now = 500;
    expect(holds()).toBe(false);
    now = 1500;
    expect(holds()).toBe(true);
  });

  test.each([['the page', () => window, 'keydown'], ['the picture', () => host, 'pointermove'], ['the window', () => window, 'resize']] as const)(
    'draws again when something happens to %s', (_, on, type) => {
      doing = 'still';
      now = 5000;
      expect(holds()).toBe(true);
      on().dispatchEvent(new Event(type));
      expect(holds()).toBe(false);
    });

  test('waits for textures still to come', () => {
    doing = 'still';
    now = 5000;
    (TextureLoader.queue as unknown[]).push({});
    expect(holds()).toBe(false);
  });

  test('stops while its tab is hidden, but never while it loads', () => {
    rest.setShown(false);
    expect(holds()).toBe(true);
    doing = 'loading';
    expect(holds()).toBe(false);
  });

  test('leaves alone a hold that another put in its place', () => {
    const other = () => true;
    GameLoop.holdTick = other;
    rest.end();
    expect(GameLoop.holdTick).toBe(other);
    GameLoop.holdTick = null;
  });
});
