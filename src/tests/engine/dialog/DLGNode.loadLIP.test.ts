/**
 * Only creatures lip sync, so a computer or placeable speaker does not look
 * up a lip file for its line.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/runtime/GameState';
import { DLGNode } from '@engine/dialog/DLGNode';
import { LIPObject } from '@core/resource/LIPObject';
import { GameObjectType } from '@core/enums/module/GameObjectType';

afterEach(() => jest.restoreAllMocks());

describe('DLGNode.loadLIP', () => {
  it('skips the lookup for a non-creature speaker', async () => {
    const load = jest.spyOn(LIPObject, 'Load').mockResolvedValue(undefined as any);
    const node = Object.create(DLGNode.prototype) as DLGNode;
    (node as any).speaker = { objectType: GameObjectType.Placeable };
    await expect(node.loadLIP('001comcon008')).resolves.toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it('loads and applies lips for a creature speaker', async () => {
    const lip = {} as LIPObject;
    const load = jest.spyOn(LIPObject, 'Load').mockResolvedValue(lip);
    const setLIP = jest.fn();
    const node = Object.create(DLGNode.prototype) as DLGNode;
    (node as any).speaker = { objectType: GameObjectType.Creature, setLIP };
    await node.loadLIP('kreia001');
    expect(load).toHaveBeenCalledWith('kreia001');
    expect(setLIP).toHaveBeenCalledWith(lip);
  });
});
