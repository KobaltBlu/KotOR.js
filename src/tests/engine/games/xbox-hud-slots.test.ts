import { ActionMenuPanel } from '@engine/menu/ActionMenuPanel';
import {
  K1_XBOX_SLOTS, TSL_XBOX_SLOTS, nextFilledSlot, resolveActiveSource,
  slotActionCount, slotSelectedAction, stepSlotAction,
} from '@engine/games/xbox-hud/xbox-hud-slots';

function panel(names: string[], keyed = false): ActionMenuPanel {
  const p = new ActionMenuPanel();
  names.forEach((name, i) => p.addAction((keyed ? { id: 100 + i, name } : { name }) as any));
  return p;
}

describe('xbox HUD slots', () => {
  it('puts every PC panel on the bar exactly once', () => {
    const key = (r: { isTarget: boolean; index: number }) => `${r.isTarget ? 't' : 's'}${r.index}`;
    expect(K1_XBOX_SLOTS).toHaveLength(6);
    expect(K1_XBOX_SLOTS.flat().map(key).sort()).toEqual(['s0', 's1', 's2', 's3', 't0', 't1', 't2']);
    expect(TSL_XBOX_SLOTS).toHaveLength(7);
    expect(TSL_XBOX_SLOTS.flat().map(key).sort()).toEqual(['s0', 's1', 's2', 's3', 's4', 's5', 't0', 't1', 't2']);
  });

  it('counts actions across a slot', () => {
    expect(slotActionCount([panel(['a', 'b']), panel([]), panel(['c'])])).toBe(3);
    expect(slotActionCount([undefined, panel([])])).toBe(0);
  });

  it('shows the first panel with actions when the remembered one is empty', () => {
    const panels = [panel([]), panel(['medpac'])];
    expect(resolveActiveSource(panels, 0)).toBe(1);
    expect(slotSelectedAction(panels, 0)).toEqual({ source: 1, action: { name: 'medpac' } });
    expect(resolveActiveSource([panel([])], 0)).toBe(-1);
  });

  it('runs on from one panel into the next and wraps back', () => {
    const panels = [panel(['a', 'b'], true), panel(['c'])];
    let active = 0;
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('c');
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('a');
    active = stepSlotAction(panels, active, -1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('c');
    active = stepSlotAction(panels, active, -1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
  });

  it('cycles inside a single panel', () => {
    const panels = [panel(['a', 'b']), panel([])];
    const active = stepSlotAction(panels, 0, -1);
    expect(active).toBe(0);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
  });

  it('skips empty slots when moving along the bar', () => {
    expect(nextFilledSlot([2, 0, 1, 0], -1, 1)).toBe(0);
    expect(nextFilledSlot([2, 0, 1, 0], -1, -1)).toBe(2);
    expect(nextFilledSlot([2, 0, 1, 0], 0, 1)).toBe(2);
    expect(nextFilledSlot([2, 0, 1, 0], 2, 1)).toBe(0);
    expect(nextFilledSlot([0, 0], -1, 1)).toBe(-1);
  });
});
