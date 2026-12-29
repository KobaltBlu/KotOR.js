/**
 * @jest-environment node
 *
 * A Pazaak match step by step: when the player may act, how long each step
 * holds, what is heard, and what the setup screen keeps.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { PazaakCards } from '@core/enums/minigames/PazaakCards';
import { PazaakTurnMode } from '@core/enums/minigames/PazaakTurnMode';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { PazaakConfig as K1Config } from '@engine/games/kotor/minigames/pazaakConfig';
import { PazaakConfig as TSLConfig } from '@engine/games/tsl/minigames/pazaakConfig';
import { PazaakManager as PM } from '@engine/managers/PazaakManager';
import { PazaakTutorial } from '@engine/minigames/PazaakTutorial';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
let sounds: string[];
let box: any;
let gold: number;
const player = PazaakTurnMode.PLAYER, opponent = PazaakTurnMode.OPPONENT;

/** Run the match for `seconds`, stopping while a box is open, as the menu does. */
function run(seconds: number){
  for(let i = 0; i < Math.round(seconds * 100); i++){
    if(!box.visible) PM.ProcessActionQueue(0.01);
  }
}

/** The next cards off the main deck, in order. */
function stack(...values: number[]){
  PM.MainDeck = [...values].reverse().map((v) => PM.Config.data.mainDeckCards[v - 1]);
  PM.MainDeckIndex = values.length - 1;
}

function begin(game: GameEngineType, ...deck: number[]){
  G.GameKey = game;
  PM.Config = (game == GameEngineType.TSL ? TSLConfig : K1Config) as any;
  for(let i = 0; i < 10; i++){
    PM.PlayerSideDeck.set(i, PazaakCards.PLUS_1);
    PM.OpponentSideDeck.set(i, PazaakCards.MINUS_1);
  }
  for(const table of PM.Tables) table.winCount = 0;
  PM.BeginGame();
  stack(...deck);
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  sounds = [];
  gold = 100;
  box = {
    visible: false, shown: [] as any[],
    fromStringRef(id: number){ this.shown.push(id); this.visible = true; },
    showHelp(pages: number[], onClose: (accepted: boolean) => void){ this.shown.push(...pages); this.visible = true; this.onClose = onClose; },
    press(accepted: boolean){ this.visible = false; this.onClose(accepted); },
  };
  G.guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
  G.MenuManager = { InGameConfirm: box, MenuPazaakGame: { close: jest.fn() } };
  G.StatusSummaryManager = { UpdateStatus: jest.fn() };
  G.PartyManager = { Player: { getGold: () => gold, addGold: (n: number) => { gold += n; } } };
  PM.EndScriptInstance = undefined as any;
  PazaakTutorial.reset();
  PazaakTutorial.setEnabled(false);
});

describe('the player\'s turn', () => {
  it.each([[GameEngineType.KOTOR, 0.4], [GameEngineType.TSL, 0.1]])('draws after a short wait and may act at once (%s)', (game, wait) => {
    begin(game, 5);
    run(wait - 0.05);
    expect([sounds, PM.canEndTurn()]).toEqual([['mgs_startturn'], false]);
    run(0.1);
    expect(sounds).toEqual(['mgs_startturn', 'mgs_drawmain']);
    expect([PM.Tables[player].points, PM.canPlayHandCard(), PM.canEndTurn()]).toEqual([5, true, true]);
  });

  it('allows one hand card, then the turn may still be ended during its wait', () => {
    begin(GameEngineType.KOTOR, 5, 6);
    run(1);
    PM.AddPlayHandCardAction(player, 0);
    run(0.02);
    expect([PM.Tables[player].points, PM.canPlayHandCard(), PM.canEndTurn()]).toEqual([6, false, true]);
    PM.AddEndTurnAction(player);
    expect(PM.canEndTurn()).toBe(false);
    run(0.3);
    expect(PM.TurnLight).toBe(player);
    run(0.2);
    expect([PM.TurnLight, PM.Tables[player].stand]).toEqual([opponent, false]);
  });

  it('stands by itself on 20', () => {
    begin(GameEngineType.KOTOR, 10);
    PM.Tables[player].points = 0;
    run(0.2);
    PM.Tables[player].points = 10;
    run(0.4);
    expect([PM.Tables[player].stand, PM.canEndTurn()]).toEqual([true, false]);
    expect(PM.ButtonFlashes.stand?.player).toBe(true);
    run(0.5);
    expect(PM.TurnLight).toBe(opponent);
  });
});

describe('the opponent\'s turn', () => {
  it.each([[GameEngineType.KOTOR, 0.4, 0.8], [GameEngineType.TSL, 0.1, 0.2]])('draws, holds the card, then clicks its choice (%s)', (game, start, hold) => {
    begin(game, 5, 6);
    run(1);
    PM.AddEndTurnAction(player);
    run(0.45);
    sounds.length = 0;
    run(start + 0.05);
    expect(sounds).toEqual(['mgs_drawmain']);
    run(hold - 0.1);
    expect(sounds).toEqual(['mgs_drawmain']);
    run(0.15);
    expect(sounds).toEqual(['mgs_drawmain', 'gui_click']);
    expect(PM.ButtonFlashes.endTurn?.player).toBe(false);
  });

  it('is passed over in silence when it stands', () => {
    begin(GameEngineType.KOTOR, 5, 6);
    run(1);
    PM.Tables[opponent].stand = true;
    PM.AddEndTurnAction(player);
    sounds.length = 0;
    run(0.45);
    expect([sounds, PM.TurnLight]).toEqual([['mgs_startturn'], player]);
  });

  it('opens a TSL set without a turn sound', () => {
    begin(GameEngineType.TSL, 5);
    PM.PlayerOpensNextSet = false;
    run(0.05);
    expect([sounds, PM.TurnLight]).toEqual([['mgs_drawmain'], player]);
  });
});

describe('the end of a set', () => {
  function finish(){
    run(1);
    PM.Tables[player].points = 19;
    PM.Tables[opponent].points = 18;
    PM.Tables[opponent].stand = true;
    PM.AddStandAction(player);
    run(0.6);
  }

  it('marks the win and shows the result, then starts the next set once it closes', () => {
    begin(GameEngineType.KOTOR, 5, 6);
    finish();
    expect([PM.Tables[player].winCount, PM.SetOver, box.shown]).toEqual([1, true, [32334]]);
    expect(sounds[sounds.length - 1]).toBe('mgs_winset');
    box.visible = false;
    run(0.1);
    expect([PM.SetOver, PM.Tables[player].points]).toEqual([false, 0]);
  });

  it('shows the tutorial after the result, and End Tutorial ends the match', () => {
    begin(GameEngineType.KOTOR, 5, 6);
    PazaakTutorial.setEnabled(true);
    PazaakTutorial.drawnCardHelpShown = true;
    PM.MaxWager = 0;
    finish();
    expect(box.shown).toEqual([32334]);
    box.visible = false;
    run(0.1);
    expect(box.shown).toEqual([32334, 0x96f8]);
    box.press(false);
    run(0.1);
    expect([PM.Won, G.MenuManager.MenuPazaakGame.close.mock.calls.length]).toEqual([true, 1]);
  });

  it('ends the turn without standing when the warning is accepted', () => {
    begin(GameEngineType.KOTOR, 5, 6);
    run(1);
    PazaakTutorial.setEnabled(true);
    PM.queueTutorialHelp(PazaakTutorial.beginContinueHighWarn());
    box.press(true);
    expect(PM.Tables[player].stand).toBe(false);
    run(0.5);
    expect(PM.TurnLight).toBe(opponent);
  });
});

describe('setup screen', () => {
  beforeEach(() => {
    G.GameKey = GameEngineType.KOTOR;
    PM.ResetCollection();
    PM.PlayerSideDeck.set(0, PazaakCards.PLUS_1);
    PM.PlayerSideDeck.set(1, PazaakCards.MINUS_6);
    PM.BeginSetup();
  });

  it('works on a copy: owned counts include the side deck and never change', () => {
    expect([PM.SetupCards.get(PazaakCards.PLUS_1), PM.SetupSideDeck.get(0)]).toEqual([1, PazaakCards.PLUS_1]);
    // A card no longer owned leaves its slot.
    expect(PM.SetupSideDeck.get(1)).toBe(PazaakCards.INVALID);

    PM.MoveCardToSideDeck(PazaakCards.PLUS_2, 0);
    expect([PM.SetupCards.get(PazaakCards.PLUS_1), PM.SetupCards.get(PazaakCards.PLUS_2)]).toEqual([2, 1]);
    expect([PM.Cards.get(PazaakCards.PLUS_2)!.count, PM.PlayerSideDeck.get(0)]).toEqual([2, PazaakCards.PLUS_1]);

    PM.CommitSetup();
    expect([PM.Cards.get(PazaakCards.PLUS_2)!.count, PM.PlayerSideDeck.get(0)]).toEqual([2, PazaakCards.PLUS_2]);
  });

  it.each([
    [GameEngineType.KOTOR, false, 100], [GameEngineType.TSL, false, 99], [GameEngineType.TSL, true, 80],
  ])('quitting costs the wager in TSL only (%s, placed %s)', (game, placed, left) => {
    G.GameKey = game;
    PM.MaxWager = 50;
    PM.Wager = 20;
    PM.WagerPlaced = placed;
    PM.CancelPazaak();
    expect([gold, PM.Won]).toEqual([left, false]);
  });
});
