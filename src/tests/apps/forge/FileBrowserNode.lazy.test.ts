/**
 * Explorer groups can build their children on first use; search and repeated
 * expansion see the same children as an eagerly built tree.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { FileBrowserNode } from '@apps/forge/FileBrowserNode';

const resource = (name: string) => new FileBrowserNode({ name, type: 'resource' });

describe('FileBrowserNode child loader', () => {
  it('builds children once, on demand, and parents them', async () => {
    const loader = jest.fn(async () => [resource('a.utc'), resource('b.utc')]);
    const group = new FileBrowserNode({ name: 'templates', childLoader: loader });

    expect(group.hasPendingChildren).toBe(true);
    expect(group.nodes).toHaveLength(0);
    expect(loader).not.toHaveBeenCalled();

    await Promise.all([group.ensureChildren(), group.ensureChildren()]);
    await group.ensureChildren();

    expect(loader).toHaveBeenCalledTimes(1);
    expect(group.hasPendingChildren).toBe(false);
    expect(group.nodes.map((n) => n.name)).toEqual(['a.utc', 'b.utc']);
    expect(group.nodes.every((n) => n.parent === group)).toBe(true);
  });

  it('search reaches into groups that were never expanded', async () => {
    const inner = new FileBrowserNode({ name: 'inner', childLoader: async () => [resource('p_bastila.utc')] });
    const outer = new FileBrowserNode({ name: 'outer', childLoader: async () => [inner, resource('p_carth.utc')] });
    const root = new FileBrowserNode({ name: 'root', nodes: [outer] });

    const hits = await root.searchFor('bastila');
    expect(hits.map((n) => n.name)).toEqual(['p_bastila.utc']);
  });

  it('search lists matches in tree order, with or without wildcards', async () => {
    const root = new FileBrowserNode({ name: 'root', nodes: [
      new FileBrowserNode({ name: 'a', nodes: [resource('G_W_Vbro01.uti'), resource('n_vbro.utc')] }),
      resource('g_w_vbro02.uti'),
      new FileBrowserNode({ name: 'g_w_vbro.uti', childLoader: async () => [resource('g_w_vbro03.uti')] }),
    ] });
    const names = async (query: string) => (await root.searchFor(query)).map((n) => n.name);

    expect(await names('vbro')).toEqual(['G_W_Vbro01.uti', 'n_vbro.utc', 'g_w_vbro02.uti', 'g_w_vbro03.uti']);
    expect(await names('g_w_vbro??.uti')).toEqual(['G_W_Vbro01.uti', 'g_w_vbro02.uti', 'g_w_vbro03.uti']);
    expect(await names('*.utc')).toEqual(['n_vbro.utc']);
    expect(await names('g.w')).toEqual([]);
  });

  it('a failed load leaves an empty group instead of throwing', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const group = new FileBrowserNode({ name: 'broken', childLoader: async () => { throw new Error('unreadable'); } });
    await expect(group.ensureChildren()).resolves.toBeUndefined();
    expect(group.nodes).toHaveLength(0);
    expect(group.hasPendingChildren).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
