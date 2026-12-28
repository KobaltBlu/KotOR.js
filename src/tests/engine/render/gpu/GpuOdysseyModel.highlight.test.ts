/**
 * The red flash of a newly targeted enemy: the model is lit in pure red, and
 * gets its own lighting back.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { TargetFlash } from '@engine/managers/TargetFlash';

function model(attachments: any[] = []): any {
  const params = new Float32Array(47).map((_, i) => i / 100);
  return Object.assign(Object.create(GpuOdysseyModel.prototype), {
    meshes: [{ material: { params, markDataChanged: jest.fn() } }],
    unlitByHighlight: new Map(), attachments, params,
  });
}

describe('target flash', () => {
  it('turns the model and what it holds red for a quarter second', () => {
    const weapon = model(), body = model([weapon]);
    const before = [...body.params];
    TargetFlash.start({ model: body } as any);
    for(const lit of [body, weapon]){
      expect([...lit.params.slice(3, 6)]).toEqual([1, 0, 0]);
      expect([...lit.params.slice(31, 38)]).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect([...lit.params.slice(6, 31)]).toEqual(before.slice(6, 31));
    }
    TargetFlash.update(0.2);
    TargetFlash.start({ model: body } as any);
    TargetFlash.update(0.2);
    expect(body.params[3]).toBe(1);
    TargetFlash.update(0.1);
    expect([...body.params]).toEqual(before);
    expect([...weapon.params]).toEqual(before);
  });
});
