import { describe, expect, it } from "@jest/globals";
import { LEVEL_CHOICES, packWork, unpackWork, UPGRADE_CHOICES } from "@engine/multiplayer/orders/workOrders";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

describe('work orders', () => {
  it('carry level choices, with no ability picked as -1', () => {
    const choices = { ability: -1, skills: [0, 2, 0, 1], feats: [94], powers: [6, 18] };
    expect(unpackWork(LEVEL_CHOICES, packWork(LEVEL_CHOICES, choices))).toEqual(choices);
  });

  it('carry upgrade rows, with an emptied slot as -1', () => {
    const slots = [{ slot: 0, row: 16 }, { slot: 1, row: -1 }];
    expect(unpackWork(UPGRADE_CHOICES, packWork(UPGRADE_CHOICES, slots))).toEqual(slots);
  });

  it('reject data that was cut short', () => {
    const data = packWork(LEVEL_CHOICES, { ability: 1, skills: [1], feats: [2], powers: [3] });
    expect(() => unpackWork(LEVEL_CHOICES, data.subarray(0, data.length - 2))).toThrow(ProtocolError);
  });
});
