import { describe, expect, it } from '@jest/globals';
import { Geometry, Group, Material, Mesh } from '@gpu';
import { GpuHighlights } from '@engine/render/gpu/GpuHighlights';

function model(): { root: Group; body: Mesh; particles: Mesh } {
  const root = new Group();
  const body = new Mesh(new Geometry(), new Material());
  body.name = 'body';
  const particles = new Mesh(new Geometry(), new Material());
  particles.topology = 'point-list';
  root.add(body, particles);
  return { root, body, particles };
}

describe('GpuHighlights', () => {
  it('grows a back-face hull on each outlinable mesh, follows strength changes and drops it when unhighlighted', () => {
    const { root, body, particles } = model();
    const highlights = new GpuHighlights();
    const owner = {};
    highlights.sync([{ root: owner, color: 0x0000ff, opacity: 0.35, scale: 1.035 }], (r) => (r === owner ? [root] : []));

    expect(particles.children.length).toBe(0);
    expect(body.children.length).toBe(1);
    const hull = body.children[0] as Mesh;
    expect(hull.geometry).toBe(body.geometry);
    expect(hull.material.side).toBe('back');
    expect(hull.material.depthWrite).toBe(false);
    expect(hull.pickable).toBe(false);
    expect(hull.scale.x).toBeCloseTo(1.035);
    expect(hull.material.color.b).toBe(1);

    highlights.sync([{ root: owner, color: 0xffff00, opacity: 0.85, scale: 1.075 }], () => [root]);
    expect(body.children[0]).toBe(hull);
    expect(hull.scale.x).toBeCloseTo(1.075);
    expect(hull.material.opacity).toBeCloseTo(0.85);

    highlights.sync([], () => [root]);
    expect(body.children.length).toBe(0);
  });
});
