/**
 * @jest-environment node
 *
 * Taris apartment wake-up: the PC's CUT002W keys cutscenedummy at
 * (91.91, 143.8, -0.17), area coordinates. The next clip, listen, has no keys
 * on cutscenedummy, so the node kept those coordinates and the body was drawn
 * the PC's own position away, off screen, until pause put it back.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Node } from '@gpu';
import { Quaternion, Vector3 } from "@math";
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import type { OdysseyModelAnimation } from '@engine/odyssey/OdysseyModelAnimation';

function controller(type: number, data: Record<string, number>){
  return { type, frameCount: 1, data: [{ time: 0, ...data }], setFrame: jest.fn(), animate: jest.fn() } as any;
}

function clip(name: string, keyed: Record<string, any[]>): OdysseyModelAnimation {
  return {
    type: 'OdysseyModelAnimation',
    name,
    length: 1,
    transition: 0,
    nodes: Object.entries(keyed).map(([nodeName, controllers]) => ({
      name: nodeName,
      nodeNumber: -1,
      controllers: new Map(controllers.map((c) => [c.type, c])),
    })),
    events: [],
  } as unknown as OdysseyModelAnimation;
}

/** A node at its rest pose from the model file, then moved by a clip. */
function node(name: string, rest: Vector3, moved: Vector3){
  const n: any = new Node();
  n.name = name;
  n.odysseyModelNode = { position: rest.clone(), quaternion: new Quaternion() };
  n.position.copy(moved);
  n.quaternion.set(0, 0, 0.7071, 0.7071);
  return n;
}

function setup(){
  const cutscenedummy = node('cutscenedummy', new Vector3(0, 0, 0), new Vector3(91.91, 143.8, -0.17));
  const rootdummy = node('rootdummy', new Vector3(0, 0, 1.05), new Vector3(-0.15, 0, 0.97));
  const model: any = {
    nodes: new Map([['cutscenedummy', cutscenedummy], ['rootdummy', rootdummy]]),
    nodesById: [],
    onNodesPosed: jest.fn(),
  };
  const manager = new OdysseyModelAnimationManager(model);
  const cut002w = clip('cut002w', {
    cutscenedummy: [
      controller(OdysseyModelControllerType.Position, { x: 91.91, y: 143.8, z: -0.17 }),
      controller(OdysseyModelControllerType.Orientation, { x: 0, y: 0, z: 0.7071, w: 0.7071 }),
    ],
    rootdummy: [
      controller(OdysseyModelControllerType.Position, { x: -0.15, y: 0, z: 0.97 }),
      controller(OdysseyModelControllerType.Orientation, { x: 0, y: 0, z: 0.7071, w: 0.7071 }),
    ],
  });
  const listen = clip('listen', {
    rootdummy: [controller(OdysseyModelControllerType.Position, { x: 0, y: 0, z: 1.02 })],
  });
  return { manager, cutscenedummy, rootdummy, cut002w, listen };
}

describe('OdysseyModelAnimationManager.resetNodesKeyedBy', () => {
  it('puts the nodes a clip moved back to their rest pose', () => {
    const { manager, cutscenedummy, rootdummy, cut002w } = setup();
    manager.resetNodesKeyedBy(cut002w);
    expect(cutscenedummy.position.toArray()).toEqual([0, 0, 0]);
    expect(cutscenedummy.quaternion.w).toBe(1);
    expect(rootdummy.position.z).toBeCloseTo(1.05, 5);
    expect(rootdummy.quaternion.w).toBe(1);
  });

  it('leaves the channels the next clip keys to that clip', () => {
    const { manager, cutscenedummy, rootdummy, cut002w, listen } = setup();
    manager.resetNodesKeyedBy(cut002w, listen);
    // listen doesn't key cutscenedummy: back to rest.
    expect(cutscenedummy.position.toArray()).toEqual([0, 0, 0]);
    // listen keys rootdummy's position, not its orientation.
    expect(rootdummy.position.x).toBeCloseTo(-0.15, 5);
    expect(rootdummy.quaternion.w).toBe(1);
  });

  it('marks the moved nodes so their matrices are rebuilt', () => {
    const { manager, cutscenedummy, cut002w } = setup();
    cutscenedummy.matrixWorldNeedsUpdate = false;
    manager.resetNodesKeyedBy(cut002w);
    expect(cutscenedummy.matrixWorldNeedsUpdate).toBe(true);
  });
});
