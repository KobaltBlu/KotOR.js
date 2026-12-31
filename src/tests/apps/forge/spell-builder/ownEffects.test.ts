import { describe, expect, test } from '@jest/globals';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { listEffects, type StageEffect } from '@apps/forge/spell-builder/effectList';
import {
  addLook, bodyLooks, EMPTY_LOOK, freeLookName, FIRST_OWN, isOwnEffect, labelOf, lookNameProblem, nameOfLabel, readLook, removeLook, soundsIn, writeLook,
} from '@apps/forge/spell-builder/ownEffects';
import { layerFrom, readSpell, writeSpell } from '@apps/forge/spell-builder/spell';
import { writeSpellScript } from '@apps/forge/spell-builder/writeSpellScript';

const COLUMNS = [
  'label', 'type_fd', 'orientwithground', 'orientationoff', 'imp_headcon_node', 'imp_impact_node', 'imp_root_s_node', 'imp_root_m_node', 'imp_root_l_node',
  'imp_root_h_node', 'progfx_impact', 'soundimpact', 'progfx_duration', 'soundduration', 'shaketype', 'shakedelay', 'shakeduration', 'rumblepattern',
];
const ROWS: Record<string, Record<string, string>> = {
  1005: { label: 'VFX_IMP_CURE', type_fd: 'F', imp_impact_node: 'v_cure_imp', soundimpact: 'v_imp_cure', rumblepattern: '14' },
  2043: { label: 'VFX_DUR_SHIELD_BLUE_04', type_fd: 'D', progfx_duration: '1420', soundduration: 'v_dur_shldblue' },
  2051: { label: 'VFX_BEAM_COLD_RAY', type_fd: 'D', progfx_duration: '616' },
  8001: { label: 'VFX_IMP_SCREEN_SHAKE', type_fd: 'F', shaketype: '2', shakeduration: '1' },
};
function table(): TwoDAObject {
  const made = new TwoDAObject();
  made.columns = ['__index', '__rowlabel', ...COLUMNS];
  made.ColumnCount = COLUMNS.length;
  Object.entries(ROWS).forEach(([id, cells], i) => {
    made.rows[i] = { ...Object.fromEntries(COLUMNS.map((column) => [column, '****'])), __index: i, __rowlabel: id, ...cells };
  });
  made.RowCount = Object.keys(ROWS).length;
  made.CellCount = made.RowCount * COLUMNS.length;
  return made;
}
/** As its file has it. */
const reread = (from: TwoDAObject): TwoDAObject => new TwoDAObject(from.toExportBuffer());
const ids = (from: TwoDAObject) => Object.values(from.rows).map((row: any) => row.__rowlabel);

describe('names', () => {
  test('become what scripts call it, and back', () => {
    expect(labelOf('Cold flame (big)')).toBe('VFX_COLD_FLAME_BIG');
    expect(nameOfLabel('VFX_COLD_FLAME_BIG')).toBe('Cold Flame Big');
    expect(labelOf(nameOfLabel('VFX_IMP_CURE'))).toBe('VFX_IMP_CURE');
  });

  test('are not another effect’s, or a constant’s', () => {
    const effects = table();
    expect(lookNameProblem(effects, 'imp cure', [])).toContain('VFX_IMP_CURE');
    expect(lookNameProblem(effects, 'imp cure', [], 1005)).toBeUndefined();
    expect(lookNameProblem(effects, 'other', ['VFX_OTHER'])).toContain('VFX_OTHER');
    expect(lookNameProblem(effects, ' - ', [])).toBeTruthy();
    expect(freeLookName(effects, 'Imp Cure', ['VFX_IMP_CURE_2'])).toBe('Imp Cure 3');
  });
});

describe('one’s own effects', () => {
  test('get numbers past the games’, and are there when the file is read again', () => {
    const effects = table();
    const look = { ...EMPTY_LOOK, name: 'Cold flame', head: 'v_a', chest: 'V_B', feet: 'v_c', sound: 'boom', shake: 0.5 };
    expect(addLook(effects, look)).toBe(FIRST_OWN);
    expect(addLook(effects, { ...EMPTY_LOOK, name: 'Second' })).toBe(FIRST_OWN + 1);
    const again = reread(effects);
    expect(readLook(again, FIRST_OWN)).toEqual({ ...look, name: 'Cold Flame', chest: 'v_b' });
    expect(ids(again)).toEqual(['1005', '2043', '2051', '8001', '10000', '10001']);
    expect(isOwnEffect(8001)).toBe(false);
  });

  test('begin as another, with what no form shows, and leave that one as it was', () => {
    const effects = table();
    const id = addLook(effects, { ...readLook(effects, 1005)!, name: 'My Cure' }, 1005);
    const row = Object.values(effects.rows).find((each: any) => each.__rowlabel === String(id)) as any;
    expect(row).toMatchObject({ label: 'VFX_MY_CURE', imp_impact_node: 'v_cure_imp', rumblepattern: '14', type_fd: 'F' });
    writeLook(effects, id, { ...readLook(effects, id)!, chest: '' });
    expect(readLook(effects, 1005)).toMatchObject({ name: 'Imp Cure', chest: 'v_cure_imp' });
  });

  test('keep their look over the body when they change how they play', () => {
    const effects = table();
    const id = addLook(effects, { ...readLook(effects, 2043)!, name: 'Shell' }, 2043);
    writeLook(effects, id, { ...readLook(effects, id)!, lasts: false });
    const row = Object.values(effects.rows).find((each: any) => each.__rowlabel === String(id)) as any;
    expect(row).toMatchObject({ type_fd: 'F', progfx_impact: '1420', progfx_duration: '****', soundduration: '****' });
    expect(readLook(effects, id)!.body).toBe('1420');
  });

  test('stop shaking when told to', () => {
    const effects = table();
    const id = addLook(effects, { ...readLook(effects, 8001)!, name: 'Quake' }, 8001);
    expect(readLook(effects, id)!.shake).toBe(1);
    writeLook(effects, id, { ...readLook(effects, id)!, shake: 0 });
    expect(readLook(reread(effects), id)!.shake).toBe(0);
  });

  test('go without a trace, and only they do', () => {
    const effects = table();
    const first = addLook(effects, { ...EMPTY_LOOK, name: 'One' });
    addLook(effects, { ...EMPTY_LOOK, name: 'Two' });
    removeLook(effects, first);
    removeLook(effects, 1005);
    expect(ids(reread(effects))).toEqual(['1005', '2043', '2051', '8001', '10001']);
    expect(addLook(effects, { ...EMPTY_LOOK, name: 'Three' })).toBe(10002);
  });

  test('are first in the list, and show nothing over a body with a model at its feet', () => {
    const effects = table();
    const id = addLook(effects, { ...readLook(effects, 2043)!, name: 'Shell', feet: 'v_ring' }, 2043);
    const [first, second] = listEffects(Object.values(effects.rows), [], () => true);
    expect(first).toMatchObject({ id, name: 'Shell', own: 'VFX_SHELL', kind: 'lasting', places: ['Feet'] });
    expect(second.own).toBeUndefined();
  });
});

test('looks and sounds to choose from are the games’, without the beams', () => {
  const effects = table();
  expect([...bodyLooks(effects)]).toEqual([['1420', 'Shield Blue 04']]);
  expect(soundsIn(effects)).toEqual(['v_dur_shldblue', 'v_imp_cure']);
});

describe('in a spell', () => {
  const effect: StageEffect = { id: 10000, own: 'VFX_COLD_FLAME', name: 'Cold Flame', kind: 'lasting', places: [], models: ['v_a'], missing: [], sounds: [], isEmpty: false, shakes: false };
  const layer = { id: 1, ...layerFrom({ effect }, { on: 'target', at: 0, seconds: 2 }) };

  test('scripts give the number a name, once', () => {
    const script = writeSpellScript({ name: 'Frost', layers: [layer, { ...layer, id: 2, on: 'caster', at: 1 }, { ...layer, id: 3, what: '10001', at: 2 }] });
    expect(script.match(/^int VFX_COLD_FLAME.*$/gm)).toEqual([
      "int VFX_COLD_FLAME = 10000;  // In the project's visualeffects.2da", "int VFX_COLD_FLAME_2 = 10001;  // In the project's visualeffects.2da",
    ]);
    expect(script).toContain('float FROST_COLD_FLAME = 2.0;');
    expect(script).toContain('EffectVisualEffect(VFX_COLD_FLAME), oTarget, FROST_COLD_FLAME)');
  });

  test('its file keeps the name, and is refused with one that no script could have', () => {
    const file = writeSpell({ game: 'k1', name: 'Frost', layers: [layer] });
    expect(readSpell(file).layers[0]).toMatchObject({ what: '10000', called: 'VFX_COLD_FLAME', seconds: 2 });
    expect(() => readSpell(file.replace('VFX_COLD_FLAME', 'x; y'))).toThrow('called');
  });
});
