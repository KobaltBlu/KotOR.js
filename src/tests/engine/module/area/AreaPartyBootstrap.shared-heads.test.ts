/**
 * Area creatures with the player's head switch to the spare one.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {} }));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({
  getDefaultAreaLoadContext: () => { throw new Error('pass a context'); },
}));

import { AreaPartyBootstrap } from '@engine/module/area/AreaPartyBootstrap';

const rows: Record<number, { normalhead: number }> = { 91: { normalhead: 26 }, 204: { normalhead: 26 }, 209: { normalhead: 31 }, 13: { normalhead: -1 } };
const creature = (fields: object): any => ({ useBackupHead: 0, pm_IsDisguised: false, loadHead: jest.fn(async () => undefined), ...fields });

async function run(creatures: any[], playerHead = 26){
  const context: any = {
    getPartyManager: () => ({ Player: { creatureAppearance: { normalhead: playerHead } } }),
    getCreatureAppearance: (id: number) => rows[id],
  };
  await AreaPartyBootstrap.replaceSharedHeads({ creatures } as any, context);
  return creatures.map((c) => [c.useBackupHead, c.loadHead.mock.calls.length]);
}

describe('AreaPartyBootstrap.replaceSharedHeads', () => {
  it('changes only creatures with the player\'s head', async () => {
    expect(await run([creature({ appearance: 204 }), creature({ appearance: 209 })])).toEqual([[1, 1], [0, 0]]);
  });

  it('judges a disguised creature by the appearance underneath', async () => {
    expect(await run([
      creature({ appearance: 209, pm_IsDisguised: true, pm_Appearance: 204 }),
      creature({ appearance: 204, pm_IsDisguised: true, pm_Appearance: 209 }),
    ])).toEqual([[1, 1], [0, 0]]);
  });

  it('does nothing for a player without a separate head, or for a head already swapped', async () => {
    expect(await run([creature({ appearance: 13 })], -1)).toEqual([[0, 0]]);
    expect(await run([creature({ appearance: 204, useBackupHead: 1 })])).toEqual([[1, 0]]);
  });
});
