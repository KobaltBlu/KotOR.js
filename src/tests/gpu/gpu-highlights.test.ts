import { describe, expect, it } from '@jest/globals';
import { Geometry, Group, Material, Mesh } from '@gpu';
import { GpuHighlights } from '@engine/render/gpu/GpuHighlights';

function model(): { root: Group; body: Mesh; head: Mesh; particles: Mesh } {
  const root = new Group();
  const body = new Mesh(new Geometry(), new Material());
  body.name = 'body';
  const head = new Mesh(new Geometry(), new Material());
  head.name = 'head';
  body.add(head);
  const particles = new Mesh(new Geometry(), new Material());
  particles.topology = 'point-list';
  root.add(body, particles);
  return { root, body, head, particles };
}

describe('GpuHighlights', () => {
  it('outlines all of an object\'s triangle meshes as one group, leaving the model untouched', () => {
    const { root, body, head } = model();
    const owner = {};
    const groups = new GpuHighlights().groups(
      [{ root: owner, color: 0xffee66, opacity: 1, width: 2.5, hiddenOpacity: 0.45, priority: 2 }],
      (r) => (r === owner ? [root] : []),
      2,
    );
    expect(groups).toHaveLength(1);
    expect([...groups[0].meshes]).toEqual([body, head]);
    expect(groups[0].width).toBe(5);
    expect(groups[0].priority).toBe(2);
    expect(groups[0].hiddenOpacity).toBe(0.45);
    expect(body.children).toEqual([head]);
  });

  it('skips objects with nothing to outline', () => {
    const particles = new Mesh(new Geometry(), new Material());
    particles.topology = 'point-list';
    const groups = new GpuHighlights().groups([{ root: {}, color: 0, opacity: 1, width: 1 }], () => [particles]);
    expect(groups).toEqual([]);
  });
});
