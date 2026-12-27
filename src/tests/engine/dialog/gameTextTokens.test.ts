/**
 * Bracketed words in game text, through the real conversation line and the
 * rows the games ship in stringtokens.2da.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { DLGNode } from '@engine/dialog/DLGNode';
import { expandGameTokens } from '@engine/dialog/gameTextTokens';
import { GameState } from '@engine/runtime/GameState';

const HEADER = ['token', 'actioncode', 'default', 'strref1', 'strref2'];
const ROWS = [
  ['FirstName', '3', '-1', '-1', '-1'],
  ['FullName', '2', '-1', '-1', '-1'],
  ['LastName', '4', '-1', '-1', '-1'],
  ['he/she', '1', '-1', '32086', '32088'],
  ['man/woman', '1', '-1', '32102', '32104'],
  ['PlayerName', '23', '-1', '-1', '-1'],
  ['StartAction', '19', '-1', '-1', '-1'],
  ['abutton', '24', '16', '-1', '-1'],
  ['Equip', '25', '54', '-1', '-1'],
  ['BountyValue', '27', '-1', '-1', '-1'],
];
const STRINGS: Record<number, string> = { 32086: 'he', 32088: 'she', 32102: 'man', 32104: 'woman' };

const player = (fields?: Record<string, unknown>) => {
  (GameState as any).PartyManager = {
    ActualPlayerTemplate: fields && { getFieldByLabel: (label: string) => (label in fields ? { getValue: () => fields[label] } : undefined) },
  };
};

function line(text: string){
  const node = new DLGNode();
  node.text = text;
  return node.getOwnText();
}

describe('words in brackets', () => {
  beforeEach(() => {
    const table = Object.assign(Object.create(TwoDAObject.prototype), {
      rows: Object.fromEntries(ROWS.map((row, i) => [i, Object.fromEntries(HEADER.map((h, c) => [h, row[c]]))])),
    });
    Object.assign(GameState as any, {
      GameKey: GameEngineType.KOTOR,
      TwoDAManager: { datatables: new Map([['stringtokens', table]]) },
      TLKManager: { GetStringById: (id: number) => ({ Value: STRINGS[id] ?? '' }) },
      GlobalVariableManager: { GetGlobalNumber: jest.fn((name: string) => (name === '300NAR_Bounty' ? 3 : 0)) },
      module: { getCustomToken: (n: number) => `token ${n}` },
    });
    player({ FirstName: 'Dara', LastName: 'Vey', Gender: 1 });
  });

  it('follow the player: name and gender', () => {
    expect(line('Smart <man/woman>. Until <he/she> stood here, <FullName>.')).toBe('Smart woman. Until she stood here, Dara Vey.');
    player({ FirstName: 'Dara', Gender: 0 });
    expect(line('Smart <man/woman>, <PlayerName>.')).toBe('Smart man, Dara.');
  });

  it('are empty, not "undefined", without a player', () => {
    player();
    expect(line('Hello <FullName><FirstName><StartAction>.')).toBe('Hello .');
  });

  it('split the name at its first space in TSL only', () => {
    const parts = () => line('<FirstName>|<LastName>|<FullName>');
    player({ FirstName: 'Jan Tor' });
    expect(parts()).toBe('Jan Tor||Jan Tor');
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(parts()).toBe('Jan|Tor|Jan Tor');
    player({ FirstName: 'Jan', LastName: 'van Tor' });
    expect(parts()).toBe('Jan|van Tor|Jan van Tor');
    player({ FirstName: 'Jan' });
    expect(parts()).toBe('Jan|Jan|Jan');
  });

  it('become the pad button symbol', () => {
    expect(line('Push <abutton> to')).toBe('Push \x10 to');
  });

  it('show the bounty in TSL only', () => {
    expect(line('Bounty = <BountyValue> credits.')).toBe('Bounty = <UNRECOGNIZED TOKEN> credits.');
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(line('Bounty = <BountyValue> credits.')).toBe('Bounty = 1500 credits.');
  });

  it('that mean nothing are marked in a conversation line, and left alone in menu text', () => {
    expect(line("I didn't mean to... <Sigh> Fine.")).toBe("I didn't mean to... <UNRECOGNIZED TOKEN> Fine.");
    expect(expandGameTokens('<Sigh> <UNRECOGNIZED TOKEN> 1 < 2')).toBe('<Sigh> <UNRECOGNIZED TOKEN> 1 < 2');
  });

  it('show nothing for a blank custom token, and mark one that was never set', () => {
    const tokens = new Map([[1, '']]);
    (GameState as any).module = { getCustomToken: (n: number) => tokens.get(n) };
    expect(line('a<CUSTOM1>b<CUSTOM2>')).toBe('ab<UNRECOGNIZED TOKEN>');
  });

  it('writers\' notes in braces are hidden in TSL and shown in KotOR', () => {
    expect(line('Door{Korriban Door 1}')).toBe('Door{Korriban Door 1}');
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(line('Door{Korriban\nDoor 1}s')).toBe('Doors');
    expect(line('Cut here{and all of this')).toBe('Cut here');
    expect(line('A {{brace')).toBe('A {brace');
  });

  it('a doubled bracket is a plain one', () => {
    expect(line('<< Enter text here >>')).toBe('< Enter text here >>');
    expect(line('<<FullName>')).toBe('<FullName>');
  });

  it('keep custom tokens and leave key names to the menu', () => {
    expect(line('<CUSTOM42>, press <Equip>')).toBe('token 42, press <Equip>');
  });
});
