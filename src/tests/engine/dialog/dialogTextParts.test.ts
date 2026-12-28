/**
 * Lines written in parts ("one ## two"): the first part shows on the line
 * itself and the entries after it show the rest.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { DLGNode } from '@engine/dialog/DLGNode';
import { DLGNodeType } from '@core/enums/dialog/DLGNodeType';
import { splitDialogText } from '@engine/dialog/dialogTextParts';

describe('splitting a line', () => {
  it('cuts at each mark', () => {
    expect(splitDialogText('one ## two ## three')?.map((part) => part.trim())).toEqual(['one', 'two', 'three']);
  });

  it('leaves a line without marks, or one that opens with a mark, whole', () => {
    expect(splitDialogText('one two')).toBeUndefined();
    expect(splitDialogText('## one ## two')).toBeUndefined();
  });

  it('takes at most eight parts', () => {
    const line = (parts: number) => Array.from({ length: parts }, (_, i) => `p${i}`).join(' ## ');
    expect(splitDialogText(line(8))).toHaveLength(8);
    expect(splitDialogText(line(9))).toBeUndefined();
  });
});

describe('showing the parts', () => {
  let dialog: any;
  const node = (text: string, nodeType = DLGNodeType.ENTRY) => {
    const n: any = Object.create(DLGNode.prototype);
    Object.assign(n, { nodeType, text, dialog, speakerTag: '', listenerTag: '', entries: [], replies: [], fade: {}, resetChecklist: () => {} });
    return n;
  };
  const enter = (n: any) => { n.initProperties(); return n.getCompiledString(); };

  beforeEach(() => {
    (GameState as any).PartyManager = { party: [], ActualPlayerTemplate: undefined };
    (GameState as any).CutsceneManager = { conversationEpoch: 1 };
    dialog = { heldTextParts: [] };
  });

  it('shows the held parts on the following entries, then their own text again', () => {
    expect(enter(node('To understand ## Seek wisdom ## Now go'))).toBe('To understand');
    expect(enter(node(''))).toBe('Seek wisdom');
    expect(enter(node('Own text'))).toBe('Now go');
    expect(enter(node('Own text'))).toBe('Own text');
  });

  it('logs each part with the entry that showed it', () => {
    const logged: string[] = [];
    (GameState as any).DialogMessageManager = { AddEntry: (entry: any) => logged.push(entry.message) };
    for(const text of ['One ## Two', '', '']){
      const n = node(text);
      n.awardPlotIndexXP = () => {};
      dialog.owner = { getName: () => 'Zhar' };
      enter(n);
      n.updateJournal();
    }
    expect(logged).toEqual(['One', 'Two']);
  });

  it('logs lines with their names filled in, and none that are empty', () => {
    // Notes in braces are TSL's; KotOR would show them.
    (GameState as any).GameKey = GameEngineType.TSL;
    const logged: string[] = [];
    (GameState as any).DialogMessageManager = { AddEntry: (entry: any) => logged.push(entry.message) };
    (GameState as any).PartyManager = {
      party: [], ActualPlayerTemplate: { getFieldByLabel: () => ({ getValue: () => 'Tess' }) },
    };
    dialog.owner = { getName: () => 'Zhar' };
    for(const text of ['Well met, <FirstName>. {bows}', '{nods}', '']){
      const n = node(text);
      n.awardPlotIndexXP = () => {};
      enter(n);
      n.updateJournal();
    }
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(logged).toEqual(['Well met, Tess.']);
  });

  it('leaves replies alone', () => {
    enter(node('One ## Two'));
    expect(enter(node('A reply', DLGNodeType.REPLY))).toBe('A reply');
    expect(enter(node(''))).toBe('Two');
  });

  it('starts the next conversation with nothing held', () => {
    enter(node('One ## Two'));
    (GameState as any).CutsceneManager.conversationEpoch = 2;
    expect(enter(node('Hello'))).toBe('Hello');
  });
});
