/**
 * Floating text as the interface gets it to draw.
 * @jest-environment node
 */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine';
import { FeedbackOption } from '@engine/enums/engine/FeedbackOption';
import { TextureLoader } from '@engine/loaders/TextureLoader';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { commitWorldTransform, flushWorldRoots } from '@engine/render/worldMatrix';
import { GameState } from '@engine/runtime/GameState';
import { Node } from '@gpu/scene/Node';

let fonts: string[];
let small: boolean;

beforeEach(() => {
  fonts = [];
  small = false;
  jest.spyOn(TextureLoader, 'enQueue').mockImplementation(((name: string) => { fonts.push(name); }) as any);
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState as any).FeedbackMessageManager = {
    GetFeedbackTypeEnabled: (option: FeedbackOption) => option === FeedbackOption.UseSmallFonts && small,
  };
});
afterEach(() => {
  for(const sprite of [...TextSprite3D.live]) sprite.dispose();
  jest.restoreAllMocks();
});

it('is where its target is, also after that has moved', () => {
  const scene = new Node();
  const sprite = new TextSprite3D('12');
  sprite.ready = true;
  scene.add(sprite.container);
  const drawnAt = () => {
    const [mesh] = TextSprite3D.visibleTextMeshes(scene);
    return [...mesh.matrixWorld.elements].slice(12, 15);
  };
  sprite.container.position.set(40, 50, 2);
  commitWorldTransform(sprite.container);
  flushWorldRoots();
  expect(drawnAt()).toEqual([40, 50, 2]);
  sprite.container.position.set(41, 52, 3);
  expect(drawnAt()).toEqual([41, 52, 3]);
});

it('is in the size of font the player picked', () => {
  new TextSprite3D('12');
  small = true;
  new TextSprite3D('12');
  (GameState as any).GameKey = GameEngineType.TSL;
  new TextSprite3D('12');
  expect(fonts).toEqual(['fnt_d16x16b', 'fnt_d16x16a', 'fnt_d16x16b']);
});
