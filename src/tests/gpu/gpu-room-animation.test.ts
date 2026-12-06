import { describe, expect, it } from '@jest/globals';
import { animatedRoomNodes, isRoomLoopClip, roomHasEmitters, roomHasReferences } from "@engine/render/gpu/GpuRoomAnimation";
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

  it('marks keyframed nodes, their children and dangly meshes', () => {
    const clip = {
      name: 'animloop01',
      rootNode: { name: 'room', controllers: keys(1), children: [
        { name: 'Fan', controllers: keys(12), children: [] as any[] },
        { name: 'still', controllers: keys(1), children: [] },
      ] },
      nodes: [] as any[],
    };
    const other = { name: 'default', rootNode: { name: 'floor', controllers: keys(5), children: [] as any[] }, nodes: [] as any[] };
    const animated = animatedRoomNodes({ rootNode: root, animations: [clip, other] } as any);
    expect([...animated].sort()).toEqual(['blade', 'fan', 'flag']);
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
