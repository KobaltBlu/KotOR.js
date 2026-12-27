/**
 * @jest-environment node
 *
 * TSL's Peragus hangar turret: shots against the area's walkmesh, creatures and placeables.
 */
import { describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { Node } from '@gpu';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { BULLET_BOX_MARGIN, findShotTarget, shotHitsModel, shotHitsWalkmesh } from '@engine/module/minigame/areaBulletHit';

const Mesh = OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh;

function modelAt(x: number, y: number, nodeType: number = Mesh): Node {
  const root = new Node();
  root.position.set(x, y, 0);
  const part = new Node();
  part.position.set(0, 0, 1);
  (part as any).odysseyModelNode = {
    nodeType,
    vertices: [0, 0, 0],
    boundingBox: { min: new Vector3(-0.5, -0.5, -0.5), max: new Vector3(0.5, 0.5, 0.5) },
  };
  root.add(part);
  return root;
}

const thing = (model: Node, inParty = false): any => ({ model, isPartyMember: () => inParty });
const from = new Vector3(0, 0, 1);
const to = new Vector3(0, 10, 1);

describe('shotHitsModel', () => {
  it('hits a solid part on the way', () => {
    expect(shotHitsModel(modelAt(0, 5), from, to)).toBe(true);
  });

  it('misses a model beside, beyond or behind the shot', () => {
    expect(shotHitsModel(modelAt(2, 5), from, to)).toBe(false);
    expect(shotHitsModel(modelAt(0, 12), from, to)).toBe(false);
    expect(shotHitsModel(modelAt(0, -5), from, to)).toBe(false);
  });

  it('widens each part by the margin only', () => {
    expect(shotHitsModel(modelAt(0.5 + BULLET_BOX_MARGIN * 0.5, 5), from, to)).toBe(true);
    expect(shotHitsModel(modelAt(0.5 + BULLET_BOX_MARGIN * 2, 5), from, to)).toBe(false);
  });

  it('hits when the shot starts inside the part', () => {
    expect(shotHitsModel(modelAt(0, 0), from, to)).toBe(true);
  });

  it('passes through skinned meshes and blades', () => {
    expect(shotHitsModel(modelAt(0, 5, Mesh | OdysseyModelNodeType.Skin), from, to)).toBe(false);
    expect(shotHitsModel(modelAt(0, 5, Mesh | OdysseyModelNodeType.Saber), from, to)).toBe(false);
  });

  it('copes with an object that has no model', () => {
    expect(shotHitsModel(undefined, from, to)).toBe(false);
  });
});

describe('findShotTarget', () => {
  it('skips the party and finds the creature behind it', () => {
    const friend = thing(modelAt(0, 3), true), foe = thing(modelAt(0, 6));
    expect(findShotTarget({ creatures: [friend, foe], placeables: [] } as any, from, to)).toBe(foe);
  });

  it('finds placeables, after creatures', () => {
    const foe = thing(modelAt(0, 6)), barrel = thing(modelAt(0, 3));
    expect(findShotTarget({ creatures: [foe], placeables: [barrel] } as any, from, to)).toBe(foe);
    expect(findShotTarget({ creatures: [], placeables: [barrel] } as any, from, to)).toBe(barrel);
  });

  it('finds nothing on a clear path', () => {
    expect(findShotTarget({ creatures: [thing(modelAt(4, 4))], placeables: [] } as any, from, to)).toBeUndefined();
  });
});

describe('shotHitsWalkmesh', () => {
  const areaWithWall = (y: number): any => ({
    rooms: [{ collisionManager: { walkmesh: {
      raycast: ({ ray, far }: any) => {
        const distance = (y - ray.origin.y) / ray.direction.y;
        return distance >= 0 && distance <= far ? [{ distance }] : [];
      },
    } } }],
  });

  it('stops at a wall within this step of the shot, not beyond it', () => {
    expect(shotHitsWalkmesh(areaWithWall(8), from, to)).toBe(true);
    expect(shotHitsWalkmesh(areaWithWall(12), from, to)).toBe(false);
  });

  it('ignores a shot that has not moved, and rooms without a walkmesh', () => {
    expect(shotHitsWalkmesh(areaWithWall(0), from, from)).toBe(false);
    expect(shotHitsWalkmesh({ rooms: [{}, undefined] } as any, from, to)).toBe(false);
  });
});
