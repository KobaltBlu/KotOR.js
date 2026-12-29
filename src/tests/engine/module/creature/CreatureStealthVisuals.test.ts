/**
 * Entering stealth plays the stealth sound and puts on the distortion (frame
 * buffer effects on) or the shell (off); leaving takes it off and flashes the
 * cloak removal. KotOR also plays the activate-item animation; TSL doesn't.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const applied: { row: number; removed: boolean }[] = [];
const ini: Record<string, unknown> = {};

class FakeVisual {
  row = -1;
  discardAfterApply = false;
  entry?: { row: number; removed: boolean };
  setCreator(){}
  setInt(_i: number, row: number){ this.row = row; }
  setDurationType(){}
  initialize(){}
  setAttachedObject(){}
  loadModel(){}
  onApply(){ this.entry = { row: this.row, removed: false }; applied.push(this.entry); }
  onRemove(){ if(this.entry) this.entry.removed = true; }
  update(){}
}

const state = { GameKey: 'KOTOR' };
let remote: any;
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    get GameKey(){ return state.GameKey; },
    PartyManager: { GetLivePuppetObject: (id: number) => id === 0 ? remote : undefined },
    GameEffectFactory: { EffectVisualEffect: FakeVisual },
    iniConfig: { getProperty: (key: string) => ini[key] },
  },
}));

import { SSFType } from '@core/enums/resource/SSFType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import {
  CreatureStealthVisuals, VFX_DUR_CLOAK_REMOVAL, VFX_DUR_DISTORTION, VFX_DUR_STEALTH_FIELD, stealthFieldVisual,
} from '@engine/module/creature/CreatureStealthVisuals';

function creature(){
  return { playSoundSet: jest.fn(), setAnimationState: jest.fn(), animationState: { index: ModuleCreatureAnimState.PAUSE } };
}

describe('stealth visuals', () => {
  beforeEach(() => {
    applied.length = 0;
    for(const key of Object.keys(ini)) delete ini[key];
    state.GameKey = 'KOTOR';
  });

  it('uses the distortion with frame buffer effects and the shell without', () => {
    expect(stealthFieldVisual(true)).toBe(VFX_DUR_DISTORTION);
    expect(stealthFieldVisual(false)).toBe(VFX_DUR_STEALTH_FIELD);
  });

  it('hides a puppet along with its owner in TSL', () => {
    state.GameKey = 'TSL';
    remote = creature();
    remote.stealthVisuals = new CreatureStealthVisuals(remote);
    const visuals = new CreatureStealthVisuals({ ...creature(), assignedPuppetId: 0 } as any);
    visuals.setState(true);
    expect(remote.playSoundSet).toHaveBeenCalledWith(SSFType.STEALTH);
    expect(remote.stealthVisuals.state).toBe(true);
    visuals.setState(false);
    expect(remote.stealthVisuals.state).toBe(false);
    new CreatureStealthVisuals({ ...creature(), assignedPuppetId: -1 } as any).setState(true);
    expect(remote.stealthVisuals.state).toBe(false);
  });

  it('puts the field on, then takes it off with the cloak-off flash', () => {
    const host = creature();
    const visuals = new CreatureStealthVisuals(host as any);
    ini['Graphics Options.Frame Buffer'] = '0';

    visuals.setState(true);
    expect(host.playSoundSet).toHaveBeenCalledWith(SSFType.STEALTH);
    expect(applied).toEqual([{ row: VFX_DUR_STEALTH_FIELD, removed: false }]);

    visuals.setState(true);
    expect(applied).toHaveLength(1);

    visuals.setState(false);
    expect(applied).toEqual([
      { row: VFX_DUR_STEALTH_FIELD, removed: true },
      { row: VFX_DUR_CLOAK_REMOVAL, removed: false },
    ]);
    expect(host.setAnimationState).toHaveBeenCalledTimes(2);
    expect(host.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.ACTIVATE_ITEM2);
  });

  it('changes to the other look when the option changes, without another sound or flash', () => {
    const host = creature();
    const visuals = new CreatureStealthVisuals(host as any);
    visuals.refreshField();
    expect(applied).toEqual([]);

    visuals.setState(true);
    const [worn] = applied;
    const other = worn.row === VFX_DUR_DISTORTION ? VFX_DUR_STEALTH_FIELD : VFX_DUR_DISTORTION;
    ini['Graphics Options.Frame Buffer'] = other === VFX_DUR_DISTORTION ? 1 : 0;
    visuals.refreshField();
    expect(applied).toEqual([{ row: worn.row, removed: true }, { row: other, removed: false }]);
    expect(host.playSoundSet).toHaveBeenCalledTimes(1);
  });

  it('keeps walking instead of playing the animation', () => {
    const walker = creature();
    walker.animationState.index = ModuleCreatureAnimState.WALKING;
    new CreatureStealthVisuals(walker as any).setState(true);
    expect(walker.setAnimationState).not.toHaveBeenCalled();
  });

  it('skips the animation in TSL and when restoring', () => {
    state.GameKey = 'TSL';
    const tsl = creature();
    new CreatureStealthVisuals(tsl as any).setState(true);
    expect(tsl.setAnimationState).not.toHaveBeenCalled();
    expect(applied[0].row).toBe(VFX_DUR_DISTORTION);

    state.GameKey = 'KOTOR';
    const restored = creature();
    new CreatureStealthVisuals(restored as any).setState(true, true);
    expect(restored.setAnimationState).not.toHaveBeenCalled();
  });
});
