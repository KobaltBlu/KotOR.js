/**
 * The Spell Builder's own state: what Ctrl+Z takes back, and what becomes of copied layers.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => ({
  ...jest.requireActual<object>('../spell-designer/modelsOnly'),
  GameState: { GameKey: 1 }, GameEngineType: { TSL: 2 }, ResourceTypes: {}, ResourceLoader: {},
}));
jest.mock('@/KotOR', () => ({ ...jest.requireActual<object>('../spell-designer/modelsOnly') }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({ ProjectFileSystem: { rootDirectoryPath: 'one', hasRoot: () => true } }));
jest.mock('@apps/forge/combat-sim/editorsOf', () => ({ mustBeSaved: (): void => undefined }));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => {
  const { TwoDAObject } = jest.requireActual<typeof import('@core/resource/TwoDAObject')>('@core/resource/TwoDAObject');
  const file: { bytes?: Uint8Array } = {};
  return {
    file,
    ProjectTables: class {
      paths = async () => ({ effects: 'visualeffects.2da' });
      read = async () => ({ effects: file.bytes });
      effects = async () => new TwoDAObject(file.bytes);
      async changeEffects(change: (table: InstanceType<typeof TwoDAObject>) => unknown) {
        const table = await this.effects();
        const value = change(table);
        file.bytes = table.toExportBuffer();
        return value;
      }
    },
  };
});
jest.mock('@apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder', () => ({ TabSpellBuilder: (): null => null }));
jest.mock('@apps/forge/managers/EditorTabManager', () => ({ EditorTabManager: { GetNewTabID: () => 1 } }));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: { hasGameData: false, addEventListener: (): void => undefined, removeEventListener: (): void => undefined } }));
jest.mock('@apps/forge/spell-builder/shareStage', () => ({ openStage: async () => { throw new Error('There is no game here.'); }, leaveStage: (): void => undefined }));
jest.mock('@apps/forge/spell-builder/copyModel', () => ({}));
jest.mock('@apps/forge/spell-builder/layersFromCast', () => ({}));
jest.mock('@apps/forge/spell-builder/OwnCode', () => ({}));
jest.mock('@apps/forge/spell-builder/spellPower', () => ({}));
jest.mock('@apps/forge/spell-builder/powerList', () => ({}));
jest.mock('@apps/forge/spell-builder/loadLists', () => ({
  namesByNumber: () => new Map(),
  loadEffects: (table: { rows: Record<string, Record<string, string>> }) => Object.values(table.rows)
    .map((row) => ({ id: Number(row.__rowlabel), name: row.label, kind: 'flash', models: [] as string[], places: [] as string[], missing: [] as string[], sounds: [] as string[] })),
}));
jest.mock('@apps/forge/helpers/ForgeNWScriptCompile', () => ({}));
jest.mock('@apps/forge/helpers/SoundPreview', () => ({ SoundPreview: class { stop(): void { /* silent */ } } }));
jest.mock('@apps/forge/messages/ForgeMessages', () => ({ askConfirm: async () => true }));

import { TwoDAObject } from '@core/resource/TwoDAObject';
import { ProjectFileSystem } from '@apps/forge/ProjectFileSystem';
import { TabSpellBuilderState } from '@apps/forge/states/tabs/TabSpellBuilderState';

const COLUMNS = [
  'label', 'type_fd', 'orientwithground', 'imp_headcon_node', 'imp_impact_node', 'imp_root_s_node', 'imp_root_m_node', 'imp_root_l_node', 'imp_root_h_node',
  'progfx_impact', 'soundimpact', 'progfx_duration', 'soundduration', 'shaketype', 'shakedelay', 'shakeduration',
];
const { file } = jest.requireMock<{ file: { bytes: Uint8Array } }>('@apps/forge/combat-sim/ProjectTables');
/** Each effect of the project's file, by number. */
const inFile = () => Object.fromEntries(Object.values(new TwoDAObject(file.bytes).rows).map(({ __index, __rowlabel, ...cells }: any) => [__rowlabel, cells]));
const settle = () => new Promise((done) => setTimeout(done, 20));

describe('the Spell Builder', () => {
  let tab: TabSpellBuilderState;
  beforeEach(async () => {
    const table = new TwoDAObject();
    table.columns = ['__index', '__rowlabel', ...COLUMNS];
    table.ColumnCount = COLUMNS.length;
    table.rows[0] = { ...Object.fromEntries(COLUMNS.map((column) => [column, '****'])), __index: 0, __rowlabel: '1005', label: 'VFX_IMP_CURE', type_fd: 'F' };
    table.RowCount = 1;
    table.CellCount = COLUMNS.length;
    file.bytes = table.toExportBuffer();
    ProjectFileSystem.rootDirectoryPath = 'one';
    tab = new TabSpellBuilderState();
    await tab.makeEffect();
    tab.addLayer({ sound: 'boom' });
  });

  it('takes back a change to an effect before the layer that was added earlier', async () => {
    await tab.changeEffect(10000, { shake: 1 });
    expect(inFile()[10000].shakeduration).toBe('1');
    tab.undo();
    await settle();
    expect(inFile()[10000].shakeduration).toBe('****');
    expect(tab.spell.layers).toHaveLength(1);
    tab.redo();
    await settle();
    expect(inFile()[10000].shakeduration).toBe('1');
  });

  it('takes back a name together with what the layers call it, in one step', async () => {
    tab.addLayer({ effect: tab.effects.find(({ id }) => id === 10000)! });
    await tab.changeEffect(10000, { name: 'Cold flame' });
    expect(tab.spell.layers[1].called).toBe('VFX_COLD_FLAME');
    tab.undo();
    await settle();
    expect(inFile()[10000].label).toBe('VFX_NEW_EFFECT');
    expect(tab.spell.layers).toHaveLength(2);
    expect(tab.spell.layers[1].called).not.toBe('VFX_COLD_FLAME');
  });

  it('brings a deleted effect back, and goes all the way to before it was made', async () => {
    const made = inFile()[10000];
    await tab.deleteEffect(tab.effects.find(({ id }) => id === 10000)!);
    expect(inFile()[10000]).toBeUndefined();
    tab.undo();
    await settle();
    expect(inFile()[10000]).toEqual(made);
    tab.undoSteps(10);
    await settle();
    expect(Object.keys(inFile())).toEqual(['1005']);
    expect(tab.spell.layers).toHaveLength(0);
  });

  it('leaves the effects of another project alone', async () => {
    const before = inFile();
    ProjectFileSystem.rootDirectoryPath = 'two';
    tab.undoSteps(10);
    await settle();
    expect(inFile()).toEqual(before);
    expect(tab.spell.layers).toHaveLength(0);
  });

  it('pastes a copied layer at the playhead, into another spell too', () => {
    expect(tab.copySelected()).toBe(true);
    const other = new TabSpellBuilderState();
    other.held = 2;
    expect(other.paste()).toBe(true);
    expect(other.spell.layers).toMatchObject([{ kind: 'sound', what: 'boom', at: 2 }]);
    expect(other.spell.layers[0].id).not.toBe(tab.spell.layers[0].id);
    expect(other.selected).toBe(other.spell.layers[0].id);
  });

  it('has what is for everyone near reach the same people as the last that was', () => {
    const near = { around: 'caster', within: 7, who: 'everyone', spares: true } as const;
    tab.addLayer({ deed: 'push' }, 'near');
    tab.changeLayer(tab.selected!, { near });
    tab.addLayer({ deed: 'damage' }, 'near');
    expect(tab.layer?.near).toEqual(near);
    tab.addLayer({ deed: 'stun' }, 'target');
    expect(tab.layer?.near).toBeUndefined();
    tab.changeLayer(tab.selected!, { on: 'near' });
    expect(tab.layer?.near).toEqual(near);
    // Friends are healed, whoever was hurt before.
    tab.addLayer({ deed: 'heal' }, 'near');
    expect(tab.layer?.near?.who).toBe('friends');
  });

  it('keeps what was added picked in the list, and lets go of the layer first', () => {
    tab.picked = { sound: 'boom' };
    tab.addLayer({ sound: 'boom' });
    expect(tab.picked).toEqual({ sound: 'boom' });
    expect(tab.deselect()).toBe(true);
    expect([tab.selected, tab.picked]).toEqual([undefined, { sound: 'boom' }]);
    // What is only looked at is not in the spell.
    expect(tab.removeSelected()).toBe(false);
    expect(tab.deselect()).toBe(true);
    expect(tab.deselect()).toBe(false);
  });
});
