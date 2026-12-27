/**
 * Load and save screen hints, with real column names and the start of the
 * tables the games ship.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { LoadScreen as K1LoadScreen } from '@engine/games/kotor/menu/LoadScreen';
import { LoadScreen as TSLLoadScreen } from '@engine/games/tsl/menu/LoadScreen';
import { DialogMessageManager } from '@engine/managers/DialogMessageManager';
import { DialogMessageEntry } from '@engine/world/DialogMessageEntry';
import { GameState } from '@engine/runtime/GameState';
import { CurrentGame } from '@engine/save/CurrentGame';

const table = (columns: string[], cells: string[][]) => Object.assign(Object.create(TwoDAObject.prototype), {
  RowCount: cells.length,
  rows: Object.fromEntries(cells.map((row, i) => [i, { __index: i, ...Object.fromEntries(columns.map((c, n) => [c, row[n]])) }])),
});

let shown = '';
function screen(Type: typeof K1LoadScreen): K1LoadScreen {
  const made = Object.create(Type.prototype);
  made.LBL_HINT = { setText: (text: string) => { shown = text; }, show(){}, hide(){} };
  made.setProgress = () => {};
  return made;
}
let party: any;
const visited = new Set<string>();

beforeEach(() => {
  shown = '';
  visited.clear();
  party = { GameplayHint: 0, StoryHint: 0, StoryHints: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  jest.spyOn(CurrentGame, 'IsModuleSaved').mockImplementation(async (name) => visited.has(name!));
  Object.assign(GameState as any, {
    GameKey: GameEngineType.KOTOR,
    PartyManager: party,
    TLKManager: { GetStringById: (id: number) => ({ Value: String(id) }), TLKStrings: [] },
    TwoDAManager: { datatables: new Map<string, any>([
      ['loadscreenhints', table(['gameplayhint', 'storyhint'], [['48412', '38103'], ['48405', '38104'], ['38030', '****']])],
      ['modulesave', table(['modulename', 'includeinsave'], [['m12ab', '0']])],
    ]) },
  });
});

describe('KotOR hints', () => {
  it('are for gameplay in a new module and for the story in one visited before', async () => {
    const load = screen(K1LoadScreen);
    await load.showLoadingMessage('tar_m02aa');
    expect([shown, party.GameplayHint, party.StoryHint]).toEqual(['48412', 1, 0]);
    visited.add('tar_m02aa');
    await load.showLoadingMessage('tar_m02aa');
    expect([shown, party.GameplayHint, party.StoryHint]).toEqual(['38103', 1, 1]);
  });

  it('never tell the story in a module that saves leave out', async () => {
    visited.add('m12ab');
    await screen(K1LoadScreen).showLoadingMessage('m12ab');
    expect(shown).toBe('48412');
  });

  it('tell the story whenever a save is loaded', async () => {
    await screen(K1LoadScreen).showLoadingMessage('tar_m02aa', true);
    expect([shown, party.GameplayHint, party.StoryHint]).toEqual(['38103', 0, 1]);
  });

  it('move on with each save, and start over after the last', async () => {
    const save = screen(K1LoadScreen);
    const seen: string[] = [];
    for(let i = 0; i < 4; i++){ await save.showSavingMessage('tar_m02aa'); seen.push(shown); }
    expect(seen).toEqual(['48412', '48405', '38030', '48412']);
    visited.add('tar_m02aa');
    seen.length = 0;
    for(let i = 0; i < 3; i++){ await save.showSavingMessage('tar_m02aa'); seen.push(shown); }
    expect(seen).toEqual(['38103', '38104', '38103']);
  });

  it('go to the message log once, when the screen closes', async () => {
    (GameState as any).DialogMessageManager = DialogMessageManager;
    (GameState as any).scene_gui = { remove(){} };
    (GameState as any).FadeOverlayManager = { plane: {} };
    DialogMessageManager.ClearEntries();
    const load = screen(K1LoadScreen);
    await load.showLoadingMessage('tar_m02aa');
    load.hide();
    expect(DialogMessageManager.Entries).toHaveLength(0);
    load.bVisible = true;
    load.hide();
    load.hide();
    expect(DialogMessageManager.Entries).toEqual([new DialogMessageEntry('', '48412')]);
  });
});

describe('a load that takes long', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it.each([[GameEngineType.KOTOR, K1LoadScreen, 80, '38103'], [GameEngineType.TSL, TSLLoadScreen, 95, '48360']] as const)(
    'moves on to a story hint every ten seconds, until the bar is nearly full (%s)', async (game, Type, limit, next) => {
      let now = 1000;
      jest.spyOn(performance, 'now').mockImplementation(() => now);
      (GameState as any).GameKey = game;
      GameState.TwoDAManager.datatables.set('loadstoryhints', table(['storyhint', 'areanumber'], [['48360', '1'], ['48361', '1']]));
      const load: any = screen(Type);
      delete load.setProgress;
      load.hintUntilProgress = (new Type() as any).hintUntilProgress;
      load.bVisible = true;
      await load.showLoadingMessage('101per');
      expect(shown).toBe('48412');
      now += 9999;
      load.setProgress(20);
      expect(shown).toBe('48412');
      now += 1;
      load.setProgress(limit);
      expect(shown).toBe('48412');
      load.setProgress(limit - 1);
      expect(shown).toBe(next);
      load.setProgress(limit - 1);
      expect(shown).toBe(next);
    });
});

it('the message log keeps the newest 64 lines', () => {
  DialogMessageManager.ClearEntries();
  for(let i = 0; i < 70; i++) DialogMessageManager.AddEntry(new DialogMessageEntry('', String(i)));
  expect(DialogMessageManager.Entries.map((entry) => entry.message)).toEqual(Array.from({ length: 64 }, (_, i) => String(i + 6)));
});

describe('TSL story hints', () => {
  beforeEach(() => {
    (GameState as any).GameKey = GameEngineType.TSL;
    GameState.TwoDAManager.datatables.set('loadstoryhints', table(['storyhint', 'areanumber'], [
      ['48337', '0'], ['48338', '0'], ['48360', '1'], ['48361', '1'], ['48370', '2'],
    ]));
  });

  it('follow the first digit of the module, each area with its own place', async () => {
    const load = screen(TSLLoadScreen);
    const seen: string[] = [];
    for(const name of ['101per', '001ebo', '102per', '103per', '201tel']){
      await load.showLoadingMessage(name, true);
      seen.push(shown);
    }
    expect(seen).toEqual(['48360', '48337', '48361', '48360', '48370']);
    expect(party.StoryHints).toEqual([1, 3, 5, 0, 0, 0, 0, 0, 0, 0]);
    expect(party.GameplayHint).toBe(0);
  });

  it('are empty for an area without any', async () => {
    await screen(TSLLoadScreen).showLoadingMessage('901mal', true);
    expect(shown).toBe('');
  });
});
