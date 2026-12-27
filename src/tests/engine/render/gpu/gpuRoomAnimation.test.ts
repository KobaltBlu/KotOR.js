import { describe, expect, it } from '@jest/globals';
import { animatedRoomNodes, isRoomLoopClip, roomHasEmitters, roomHasReferences, roomObjectNodes } from "@engine/render/gpu/gpuRoomAnimation";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

const node = (name: string, nodeType: number, children: any[] = []) => ({ name, nodeType, children });
const keys = (n: number) => new Map([[8, { frameCount: n }]]);

describe('GpuRoomAnimation', () => {
  const root = node('room', OdysseyModelNodeType.Header, [
    node('floor', OdysseyModelNodeType.Mesh),
    node('fan', OdysseyModelNodeType.Header, [node('blade', OdysseyModelNodeType.Mesh)]),
    node('still', OdysseyModelNodeType.Mesh),
    node('flag', OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Dangly),
    node('steam', OdysseyModelNodeType.Emitter),
  ]);

  it('recognises loop clips', () => {
    expect(isRoomLoopClip('animloop01')).toBe(true);
    expect(isRoomLoopClip('scriptloop03')).toBe(true);
    expect(isRoomLoopClip('default')).toBe(false);
  });

  it("marks the room object's keyframed nodes, their children and dangly meshes", () => {
    const clip = {
      name: 'animloop01',
      rootNode: { name: 'room', controllers: keys(1), children: [
        { name: 'Fan', controllers: keys(12), children: [] as any[] },
        { name: 'still', controllers: keys(1), children: [] },
      ] },
      nodes: [] as any[],
    };
    const other = { name: 'default', rootNode: { name: 'floor', controllers: keys(5), children: [] as any[] }, nodes: [] as any[] };
    const animated = (objects: any[]) => [...animatedRoomNodes({ rootNode: root, animations: [clip, other] } as any, new Set(objects))].sort();
    expect(animated([root.children[1], root.children[1].children[0]])).toEqual(['blade', 'fan', 'flag']);
    // Keyed outside it, the fan stays as it was placed.
    expect(animated([])).toEqual(['flag']);
  });

  it('finds what stands in the room as an object: all under its "a" node', () => {
    const room = node('m41ad_03b', OdysseyModelNodeType.Header, [
      node('wall', OdysseyModelNodeType.Mesh),
      node('M41ad_03bA', OdysseyModelNodeType.Header, [node('palm', OdysseyModelNodeType.Mesh, [node('leaf', OdysseyModelNodeType.Mesh)])]),
    ]);
    const names = (roomName: string) => [...roomObjectNodes({ rootNode: room } as any, roomName)].map((n) => n.name);
    expect(names('m41ad_03b')).toEqual(['M41ad_03bA', 'palm', 'leaf']);
    expect(names('m41ad_03c')).toEqual([]);
  });

  it('finds emitters', () => {
    expect(roomHasEmitters({ rootNode: root } as any)).toBe(true);
    expect(roomHasEmitters({ rootNode: node('r', OdysseyModelNodeType.Header) } as any)).toBe(false);
  });

  it('finds reference nodes', () => {
    const withRef = node('room', OdysseyModelNodeType.Header, [
      node('holo', OdysseyModelNodeType.Header, [node('omenref01', OdysseyModelNodeType.Header | OdysseyModelNodeType.Reference)]),
    ]);
    expect(roomHasReferences({ rootNode: withRef } as any)).toBe(true);
    expect(roomHasReferences({ rootNode: root } as any)).toBe(false);
  });
});
