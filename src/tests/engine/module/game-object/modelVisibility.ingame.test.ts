/**
 * In-game model visibility: VIS-hidden rooms hide their objects without a
 * bounds refresh or frustum test.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/loaders', () => ({ MDLLoader: { loader: { load: jest.fn() } } }));
jest.mock('@engine/render/odyssey', () => ({ OdysseyModel3D: class {} }));

import { Box3, Vector3 } from '@math';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameObjectPresentationService } from '@engine/module/game-object/GameObjectPresentationService';

function setup(visActive: boolean | undefined, onScreen: boolean) {
  const isOnScreen = jest.fn(() => onScreen);
  const host: any = {
    model: { visible: true },
    room: visActive === undefined ? undefined : { model: { userData: { visActive } } },
    isOnScreen,
  };
  const runtime: any = { getMode: () => EngineMode.INGAME };
  const service = new GameObjectPresentationService(host, runtime);
  service.updateModelVisibility();
  return { host, isOnScreen };
}

describe('updateModelVisibility (in game)', () => {
  it('hides objects in a VIS-hidden room without testing the frustum', () => {
    const { host, isOnScreen } = setup(false, true);
    expect(host.model.visible).toBe(false);
    expect(isOnScreen).not.toHaveBeenCalled();
  });

  it('shows an object whose own room is hidden while it stands in the box of a room that shows', () => {
    const room = (visActive: boolean, min: number, max: number) => ({ model: { userData: { visActive } }, objectBox: new Box3(new Vector3(min, 0, 0), new Vector3(max, 10, 1)) });
    const hidden = room(false, 0, 10);
    const shown = room(true, 8, 20);
    const host: any = { model: { visible: false }, room: hidden, area: { rooms: [hidden, shown] }, position: new Vector3(9, 5, 50), isOnScreen: () => true };
    const service = new GameObjectPresentationService(host, { getMode: () => EngineMode.INGAME } as any);
    const visible = () => { service.updateModelVisibility(); return host.model.visible; };
    expect(visible()).toBe(true);
    host.position.x = 5;
    expect(visible()).toBe(false);
    // In no room's box: it belongs to every room.
    host.position.x = 40;
    expect(visible()).toBe(true);
    shown.model.userData.visActive = false;
    expect(visible()).toBe(false);
  });

  it('keeps an object hidden behind a sky that covers it: a sky holds nothing', () => {
    const hidden = { model: { userData: { visActive: false } }, objectBox: new Box3(new Vector3(0, 0, 0), new Vector3(10, 10, 1)) };
    const sky = { model: { userData: { visActive: true } }, box: new Box3(new Vector3(-99, -99, 0), new Vector3(99, 99, 99)), objectBox: new Box3() };
    const host: any = { model: { visible: true }, room: hidden, area: { rooms: [hidden, sky] }, position: new Vector3(5, 5, 0), isOnScreen: () => true };
    new GameObjectPresentationService(host, { getMode: () => EngineMode.INGAME } as any).updateModelVisibility();
    expect(host.model.visible).toBe(false);
  });

  it('follows the frustum test in a visible room', () => {
    expect(setup(true, true).host.model.visible).toBe(true);
    expect(setup(true, false).host.model.visible).toBe(false);
  });

  it('goes on in free look, for everybody but the one looking', () => {
    const at = (id: number, onScreen: boolean, visActive = true) => {
      const host: any = { id, model: { visible: !onScreen }, room: { model: { userData: { visActive } } }, isOnScreen: () => onScreen };
      new GameObjectPresentationService(host, { getMode: () => EngineMode.FREELOOK, getCurrentPlayer: () => ({ id: 1 }) } as any).updateModelVisibility();
      return host.model.visible;
    };
    expect(at(1, true)).toBe(false);
    expect(at(2, true)).toBe(true);
    expect(at(2, false)).toBe(false);
    expect(at(2, true, false)).toBe(false);
  });

  it('keeps models that carry lights or particles live off screen', () => {
    const host: any = { model: { visible: true, shinesOffScreen: true }, room: { model: { userData: { visActive: true } } }, isOnScreen: () => false };
    const service = new GameObjectPresentationService(host, { getMode: () => EngineMode.INGAME } as any);
    service.updateModelVisibility();
    expect(host.model.visible).toBe(true);
    host.room.model.userData.visActive = false;
    service.updateModelVisibility();
    expect(host.model.visible).toBe(false);
  });

  it('follows the frustum test with no room', () => {
    expect(setup(undefined, true).host.model.visible).toBe(true);
    expect(setup(undefined, false).host.model.visible).toBe(false);
  });

  it('records whether the model was off screen before the update', () => {
    const { host } = setup(false, true);
    host.model.visible = false;
    new GameObjectPresentationService(host, { getMode: () => EngineMode.INGAME } as any).updateModelVisibility();
    expect(host.model.wasOffscreen).toBe(true);
  });

  it.each([EngineMode.INGAME, EngineMode.DIALOG])('stays hidden while rendering is switched off (mode %s)', (mode) => {
    const host: any = { model: { visible: true }, enableRendering: false, isOnScreen: () => true, isPartyMember: () => true };
    new GameObjectPresentationService(host, { getMode: () => mode } as any).updateModelVisibility();
    expect(host.model.visible).toBe(false);
  });
});
