/**
 * Free look on a controller: Y (which opened it from the quick menu) is
 * processed in free look so it can leave it, and the right stick turns
 * faster than the camerastyle keyboard rate.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@core/managers/TwoDAManager', () => ({
  TwoDAManager: {
    datatables: new Map([['keymap', { rows: { 0: { __rowlabel: 'Freelook', icfreelook: '1', icpc: '1' } } }]]),
  },
}));

import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { KeyMapper } from '@engine/controls/KeyMapper';

describe('pad free look', () => {
  it('runs the quick menu button in free look', () => {
    KeyMapper.Init();
    const quick = KeyMapper.Actions[KeyMapAction.GamepadQuickMenu];
    expect(quick).toBeDefined();
    expect(KeyMapper.ACTIONS_FREELOOK).toContain(quick);
    expect(KeyMapper.ACTIONS_INGAME).toContain(quick);

    const calls: EngineMode[] = [];
    quick.setProcessor(() => { calls.push(EngineMode.FREELOOK); });
    KeyMapper.ProcessMappings(EngineMode.FREELOOK, 0);
    expect(calls).toHaveLength(1);
  });
});
