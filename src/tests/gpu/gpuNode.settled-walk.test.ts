import { Matrix4 } from '@math';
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

  it('follows a container move that a reader of one bone brought up to date first', () => {
    const r = rig();
    r.walk();
    r.model.settleMatrixWorld();
    r.container.position.x = 50;
    r.container.updateMatrix();
    r.bone.updateWorldMatrix(true, false);
    r.walk();
    expect(r.x(r.hand)).toBe(51);
    expect(r.x(r.skin)).toBe(50);
    // And when settled rather than walked.
    r.container.position.x = 70;
    r.bone.updateWorldMatrix(true, false);
    expect(r.model.isWorldStale()).toBe(true);
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(71);
    expect(r.model.isWorldStale()).toBe(false);
  });

  it('settles nothing when nothing was touched, and everything it must when something was', () => {
    const r = rig();
    r.model.settleMatrixWorld();
    const before = r.x(r.hand), checked = jest.spyOn(r.hand as any, 'worldStale');
    r.model.settleMatrixWorld();
    expect(checked).not.toHaveBeenCalled();
    r.bone.position.x = 4;                       // a plain write, no updateMatrix
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(before + 4);
    r.bone.matrixAutoUpdate = false;
    r.bone.position.x = 6;
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(before + 4);
    r.bone.matrixAutoUpdate = true;              // catches up with the write above
    r.model.settleMatrixWorld();
    expect(r.x(r.hand)).toBe(before + 6);
  });

  it('a plain write to a settled bone is seen by the next walk', () => {
    const r = rig();
    r.walk();
    r.model.settleMatrixWorld();
    r.bone.position.x = 5;
    r.walk();
    expect(r.x(r.hand)).toBe(6);
  });

  it('replays again after moving as a whole', () => {
    const r = rig();
    r.model.settleMatrixWorld();
    r.walk();
    r.container.position.x = 50;
    r.walk();
    const walked = jest.spyOn(r.bone, 'updateVisibleMatrixWorldAndVisitSettled');
    expect(r.walk()).toEqual(['hand', 'skin']);
    expect(walked).not.toHaveBeenCalled();
    expect(r.x(r.hand)).toBe(51);
  });

  it('matches a from-scratch composition through any mix of writes, reads, walks and settles', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
    for (let round = 0; round < 60; round++) {
      const container = new Node(), model = new Node(), nodes: Node[] = [model];
      container.add(model);
      for (let i = 0; i < 9; i++) { const n = new Node(); nodes[rnd(nodes.length)].add(n); nodes.push(n); }
      const all = [container, ...nodes], draw = () => true;
      const check = (what: string, hidden: boolean) => {
        const go = (node: Node, parent: Matrix4 | null): void => {
          if (!hidden && !node.visible) return;
          const local = new Matrix4().compose(node.position, node.quaternion, node.scale);
          const world = parent ? new Matrix4().multiplyMatrices(parent, local) : local;
          for (let e = 0; e < 16; e++) if (Math.abs(world.elements[e] - node.matrixWorld.elements[e]) > 1e-6) throw new Error(`${what}, round ${round}`);
          for (const child of node.children) go(child, world);
        };
        go(container, null);
      };
      for (let step = 0; step < 80; step++) {
        const node = all[rnd(all.length)];
        switch (rnd(9)) {
          case 0: node.position.x += rnd(5); break;
          case 1: node.rotation.z += rnd(5) / 10; break;
          case 2: node.position.set(rnd(9), rnd(9), rnd(9)); node.updateMatrix(); break;
          case 3: node.updateWorldMatrix(true, false); break;
          case 4: if (node !== container && node !== model) node.visible = !node.visible; break;
          case 5: { const to = all[1 + rnd(nodes.length)]; let up: Node | null = to; while (up && up !== node) up = up.parent; if (!up && node !== container && node !== model) to.add(node); break; }
          case 6: container.position.y += rnd(4); container.updateMatrix(); container.updateWorldMatrix(true, false, true); break;
          case 7: container.updateWorldMatrix(true, false); model.settleMatrixWorld(); check('settled', true); break;
          case 8: container.updateVisibleMatrixWorldAndVisitSettled(() => {}, draw); check('walked', false); break;
        }
      }
    }
  });
});
