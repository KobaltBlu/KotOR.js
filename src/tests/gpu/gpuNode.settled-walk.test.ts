import { Node } from '@gpu/scene/Node';

interface Tagged extends Node { drawn?: boolean }
const keep = (node: Node): boolean => (node as Tagged).drawn === true;

function rig() {
  const container = new Node(), model = new Node(), bone = new Node(), hand = new Node() as Tagged, skin = new Node() as Tagged;
  container.name = 'container'; model.name = 'model'; bone.name = 'bone'; hand.name = 'hand'; skin.name = 'skin';
  hand.drawn = skin.drawn = true;
  container.add(model); model.add(bone, skin); bone.add(hand);
  hand.position.x = 1;
  const walk = (): string[] => {
    const seen: string[] = [];
    container.updateVisibleMatrixWorldAndVisitSettled((node) => seen.push(node.name), keep);
    return seen;
  };
  const x = (node: Node) => node.matrixWorld.elements[12];
  return { container, model, bone, hand, skin, walk, x };
}

describe('settled walks', () => {
  it('settling composes the whole subtree, parents first', () => {
    const r = rig();
    r.bone.position.x = 10;
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(11);
    r.model.position.x = 100;
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(111);
  });

  it('replays the kept nodes without walking a settled subtree', () => {
    const r = rig();
    r.walk();
    r.model.settleMatrixWorld();
    const walked = jest.spyOn(r.bone, 'updateVisibleMatrixWorldAndVisitSettled');
    expect(r.walk()).toEqual(['hand', 'skin']);
    expect(walked).not.toHaveBeenCalled();
  });

  it('walks again when a node was flagged after settling', () => {
    const r = rig();
    r.walk();
    r.model.settleMatrixWorld();
    r.bone.position.x = 5;
    r.bone.updateMatrix();
    expect(r.walk()).toEqual(['hand', 'skin']);
    expect(r.x(r.hand)).toBe(6);
  });

  it('follows a container moved after settling', () => {
    const r = rig();
    r.walk();
    r.model.settleMatrixWorld();
    r.container.position.x = 50;
    r.walk();
    expect(r.x(r.hand)).toBe(51);
  });

  it('sees nodes shown, hidden, added and removed', () => {
    const r = rig();
    r.model.settleMatrixWorld();
    r.walk();
    r.bone.visible = false;
    r.model.settleMatrixWorld();
    expect(r.walk()).toEqual(['skin']);
    r.bone.visible = true;
    const sword = new Node() as Tagged;
    sword.name = 'sword'; sword.drawn = true; sword.position.x = 2;
    r.hand.add(sword);
    r.model.settleMatrixWorld();
    expect(r.walk()).toEqual(['hand', 'sword', 'skin']);
    expect(r.x(sword)).toBe(3);
    r.hand.remove(sword);
    r.model.settleMatrixWorld();
    expect(r.walk()).toEqual(['hand', 'skin']);
    r.model.visible = false;
    expect(r.walk()).toEqual([]);
  });

  it('says when a container move has left a model behind', () => {
    const r = rig();
    r.container.updateMatrixWorld();
    expect(r.model.isWorldStale()).toBe(false);
    r.container.position.x = 3;
    r.container.updateMatrix();
    r.container.updateWorldMatrix(true, false, true);
    expect(r.model.isWorldStale()).toBe(true);
  });
});
