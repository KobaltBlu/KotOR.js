/**
 * One Will save per viewer decides whether it sees a creature in Sanctuary.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { getSanctuaryState, rollSanctuarySave } from '@engine/effects/sanctuary';

const setup = (saves: boolean) => {
  const target: any = { id: 2, pacifyCreature: jest.fn() };
  const viewer: any = {
    id: 1,
    willSave: jest.fn(() => (saves ? 1 : 0)),
    perceptionList: [{ object: target, objectId: 2, data: PerceptionMask.SEEN }],
  };
  return { viewer, target };
};

describe('Sanctuary', () => {
  it('hides the creature from a viewer that fails, and stops it fighting', () => {
    const { viewer, target } = setup(false);
    expect(getSanctuaryState(viewer, target)).toBeUndefined();
    expect(rollSanctuarySave(viewer, target, 20)).toBe(false);
    expect(viewer.willSave).toHaveBeenCalledWith(20, 0, target);
    expect(getSanctuaryState(viewer, target)).toBe('hidden');
    expect(target.pacifyCreature).toHaveBeenCalledWith(viewer);
  });

  it('is seen through by a viewer that saves', () => {
    const { viewer, target } = setup(true);
    expect(rollSanctuarySave(viewer, target, 20)).toBe(true);
    expect(getSanctuaryState(viewer, target)).toBe('noticed');
    expect(viewer.perceptionList[0].data & PerceptionMask.SEEN).toBeTruthy();
    expect(target.pacifyCreature).not.toHaveBeenCalled();
  });

  it('remembers a viewer that had not noticed the creature before', () => {
    const { viewer, target } = setup(false);
    viewer.perceptionList = [];
    rollSanctuarySave(viewer, target, 20);
    expect(getSanctuaryState(viewer, target)).toBe('hidden');
  });
});
