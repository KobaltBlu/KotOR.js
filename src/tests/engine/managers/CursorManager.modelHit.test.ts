/**
 * What the mouse finds: the first model under it, and what may stand in the way.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { PerspectiveCamera } from "@gpu/scene/Camera";
import { Node } from '@gpu/scene/Node';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { GameObjectType } from '@core/enums/module/GameObjectType';

import { GameState } from '@engine/runtime/GameState';
import { Mouse } from '@engine/controls/Mouse';
import { CursorManager } from '@engine/managers/CursorManager';

/** A 2 m wide, 2 m tall wall standing on its position, facing the camera at -y. */
const object = (objectType: number, y: number, extra: object = {}): any => {
  const model: any = new Node();
  model.odysseyModelNode = {
    type: OdysseyModelNodeType.Mesh,
    vertices: [-1, 0, 0, 1, 0, 0, 1, 0, 2, -1, 0, 2],
    faceIndices: Uint16Array.from([0, 1, 2, 0, 2, 3]),
    faceCount: 2,
    boundingBox: { min: new Vector3(-1, 0, 0), max: new Vector3(1, 0, 2) },
  };
  model.position.set(0, y, 0);
  return { objectType: GameObjectType.GameObject | objectType, model, position: new Vector3(0, y, 0), isDead: () => false, isUseable: () => true, ...extra };
};
const creature = (y: number, extra = {}) => object(GameObjectType.Creature, y, extra);
const placeable = (y: number, extra = {}) => object(GameObjectType.Placeable, y, extra);
const mine = (y: number, trapDetected: boolean) => {
  const trigger = object(GameObjectType.Trigger, y, { trapDetected });
  trigger.trapModel = trigger.model;
  delete trigger.model;
  return trigger;
};

const player = creature(-1);
const area: any = {};
const game = GameState as any;

/** Everything in `selectable` can be picked; whatever else is passed only stands there. */
const pick = (selectable: any[], others: any[] = [], party: any[] = [player]) => {
  const all = [...selectable, ...others];
  area.creatures = all.filter((o) => o.objectType & GameObjectType.Creature);
  area.placeables = all.filter((o) => o.objectType & GameObjectType.Placeable);
  area.triggers = all.filter((o) => o.objectType & GameObjectType.Trigger);
  game.PartyManager.party = party;
  game.GameObjectManager.playerSelectableObjects = selectable;
  return CursorManager.onMouseHitInteractive();
};

describe('the object under the mouse', () => {
  beforeEach(() => {
    const camera = new PerspectiveCamera(55, 2, 0.1, 10000);
    camera.position.set(0, -5, 1);
    camera.up.set(0, 0, 1);
    camera.lookAt(new Vector3(0, 0, 1));
    camera.updateMatrixWorld(true);
    Object.assign(game, {
      module: { area },
      currentCamera: camera,
      PartyManager: { party: [player], getCurrentPlayer: () => player },
      GameObjectManager: { playerSelectableObjects: [], canSeeObject: () => true },
      ResolutionManager: { getViewportWidth: () => 1000, getViewportHeight: () => 500 },
    });
    Object.assign(area, { rooms: [], creatures: [], placeables: [], doors: [], triggers: [] });
    Mouse.position.set(0, 0);
    // Far from every target marker, so only a hit on a model counts.
    Mouse.positionViewport.set(-5000, -5000);
    jest.restoreAllMocks();
  });

  it('is the nearest model, and never the leader', () => {
    const near = creature(2), far = creature(4);
    expect(pick([player, far, near])).toBe(near);
  });

  it('is nothing when something that cannot be used stands in front', () => {
    const chest = placeable(4);
    expect(pick([chest], [placeable(2, { isUseable: () => false })])).toBeUndefined();
    expect(pick([chest], [creature(2)])).toBeUndefined();
  });

  it('is what stands behind a cage', () => {
    const cage = placeable(2, { isUseable: () => false, placeableAppearance: { ignorestatichitcheck: true } });
    const prisoner = creature(4);
    expect(pick([prisoner], [cage])).toBe(prisoner);
  });

  it('is a mine only once it is spotted', () => {
    const hidden = mine(2, false), spotted = mine(2, true), chest = placeable(4);
    expect(pick([hidden, chest])).toBe(chest);
    expect(pick([spotted, chest])).toBe(spotted);
  });

  it('is a companion who stands in front', () => {
    const friend = creature(2), door = placeable(4);
    expect(pick([friend, door], [], [player, friend])).toBe(friend);
  });

  it('falls back to the nearest target marker behind a prop, but not behind a person', () => {
    Mouse.positionViewport.set(500, 250);
    const chest = placeable(4);
    expect(pick([chest], [placeable(2, { isUseable: () => false })])).toBe(chest);
    expect(pick([chest], [creature(2)])).toBeUndefined();
    expect(pick([chest], [creature(2, { isDead: () => true })])).toBe(chest);
  });
});
