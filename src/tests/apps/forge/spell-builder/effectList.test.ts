import { describe, expect, test } from '@jest/globals';
import { readTokens, constantsOf } from '@apps/forge/combat-sim/sourceValues';
import { layerCall, placesFor, spellScript, type EffectPlace } from '@apps/forge/spell-builder/effectLine';
import { listEffects, matches, type StageEffect } from '@apps/forge/spell-builder/effectList';
import { layerFrom } from '@apps/forge/spell-builder/spell';

const constants = constantsOf(readTokens(`
int VFX_NONE = -1;
int VFX_IMP_CURE = 1005;
int VFX_BEAM_COLD_RAY = 2051;
int VFX_DUR_SHIELD = 2043;
int BODY_NODE_HAND = 0;
`));
const rows = [
  { __rowlabel: '8000', label: 'VFX_ODD', type_fd: 'F', imp_root_m_node: 'V_Gone', imp_root_s_node: 'v_gone', shaketype: '1', progfx_duration: '****' },
  { __rowlabel: '1005', label: 'VFX_IMP_CURE', type_fd: 'F', imp_impact_node: 'v_cure_imp', soundimpact: 'v_imp_cure', shaketype: '2' },
  { __rowlabel: '2051', label: 'VFX_BEAM_COLD_RAY', type_fd: 'D', progfx_duration: '617' },
  { __rowlabel: '2043', label: 'VFX_DUR_SHIELD', type_fd: 'D', progfx_duration: '1420', soundduration: '****' },
  { __rowlabel: '1036', label: 'VFX_NOTHING', type_fd: 'F' },
  { __rowlabel: '****', label: 'broken' },
];
const effects = listEffects(rows, constants, (model) => model === 'v_cure_imp');
const effectLine = (effect: StageEffect, on: EffectPlace, seconds: number) => `${layerCall(layerFrom({ effect }, { on, at: 0, seconds }))};`;
const find = (id: number) => effects.find((effect) => effect.id === id)!;

describe('the list of effects', () => {
  test('names come from nwscript.nss, and those without one are last', () => {
    expect(effects.map(({ name }) => name)).toEqual(['VFX_BEAM_COLD_RAY', 'VFX_DUR_SHIELD', 'VFX_IMP_CURE', 'VFX_NOTHING (1036)', 'VFX_ODD (8000)']);
    expect(find(8000).constant).toBeUndefined();
  });

  test('tells what kind each is and where it shows', () => {
    expect(find(1005)).toMatchObject({ kind: 'flash', places: ['Chest'], models: ['v_cure_imp'], missing: [], sounds: ['v_imp_cure'], shakes: true });
    expect(find(2051).kind).toBe('beam');
    expect(find(2043)).toMatchObject({ kind: 'lasting', places: ['Whole body'], sounds: [] });
  });

  test('marks models the game lacks and rows with nothing in them', () => {
    expect(find(8000)).toMatchObject({ models: ['v_gone'], missing: ['v_gone'], isEmpty: false, shakes: false });
    expect(effects.filter(({ isEmpty }) => isEmpty).map(({ id }) => id)).toEqual([1036]);
  });

  test('a search needs every word, in any order and case', () => {
    expect(matches('ray cold', 'VFX_BEAM_COLD_RAY')).toBe(true);
    expect(matches('ray 2051', 'VFX_BEAM_COLD_RAY', 2051)).toBe(true);
    expect(matches('ray fire', 'VFX_BEAM_COLD_RAY')).toBe(false);
    expect(matches('  ', 'anything')).toBe(true);
  });
});

describe('the line of script for an effect', () => {
  test('by kind and place', () => {
    expect(effectLine(find(1005), 'target', 3)).toBe('ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_CURE), oTarget);');
    expect(effectLine(find(1005), 'ground', 3)).toBe('ApplyEffectAtLocation(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_CURE), GetLocation(oTarget));');
    expect(effectLine(find(2043), 'caster', 2.5)).toBe('ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectVisualEffect(VFX_DUR_SHIELD), OBJECT_SELF, 2.5);');
    expect(effectLine(find(2051), 'target', 3)).toBe('ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectBeam(VFX_BEAM_COLD_RAY, OBJECT_SELF, BODY_NODE_HAND), oTarget, 3.0);');
  });

  test('an effect without a constant is used by its number', () => {
    expect(effectLine(find(8000), 'target', 3)).toContain('EffectVisualEffect(8000)');
  });

  test('only what has a model of its own can be on the ground, and a beam always goes to the target', () => {
    expect(placesFor(find(1005))).toContain('ground');
    expect(placesFor(find(2043))).toEqual(['target', 'caster']);
    expect(placesFor(find(2051))).toEqual(['target']);
  });

  test('the script around it has the target the line names', () => {
    expect(spellScript('DoIt(oTarget);')).toMatch(/object oTarget = GetSpellTargetObject\(\);\s+DoIt\(oTarget\);/);
  });
});
