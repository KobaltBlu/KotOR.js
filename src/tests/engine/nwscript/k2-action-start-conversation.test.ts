/**
 * ActionStartConversation always clears the party leader's actions. TSL also
 * clears the caller unless bDontClearAllActions is set; K1 never does. While a
 * conversation is active nothing is queued and the caller keeps its actions.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { EngineMode } from '@engine/enums/engine/EngineMode';

jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isCreature }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: { Mode: 0, CutsceneManager: undefined as any } }));

import { GameState } from '@engine/runtime/GameState';
import {
  clearActionsForStartConversation,
  isConversationActive,
  prepareStartConversation,
} from '@engine/nwscript/start-conversation-clear';

const obj = (isCreature = true) => ({ isCreature, clearAllActions: jest.fn() }) as any;
const state = GameState as any;

beforeEach(() => {
  state.Mode = EngineMode.INGAME;
  state.CutsceneManager = { active: false, dialog: undefined, ended: false };
});

describe('clearActionsForStartConversation', () => {
  it('clears the leader and the caller', () => {
    const leader = obj(), caller = obj();
    clearActionsForStartConversation(caller, leader, true);
    expect(leader.clearAllActions).toHaveBeenCalledWith(true);
    expect(caller.clearAllActions).toHaveBeenCalledWith(true);
  });

  it('still clears the leader when the caller is kept', () => {
    const leader = obj(), caller = obj(false);
    clearActionsForStartConversation(caller, leader, false);
    expect(leader.clearAllActions).toHaveBeenCalledTimes(1);
    expect(caller.clearAllActions).not.toHaveBeenCalled();
  });

  it('clears a leader that is also the caller once', () => {
    const leader = obj();
    clearActionsForStartConversation(leader, leader, true);
    expect(leader.clearAllActions).toHaveBeenCalledTimes(1);
  });
});

describe('isConversationActive', () => {
  it('is false in game with no dialog', () => {
    expect(isConversationActive()).toBe(false);
  });

  it('is true in dialog mode', () => {
    state.Mode = EngineMode.DIALOG;
    expect(isConversationActive()).toBe(true);
  });

  it('is true while a bark conversation runs outside dialog mode', () => {
    state.CutsceneManager = { active: true, dialog: {}, ended: false };
    expect(isConversationActive()).toBe(true);
  });

  it('is false once the conversation has ended', () => {
    state.CutsceneManager = { active: true, dialog: {}, ended: true };
    expect(isConversationActive()).toBe(false);
  });
});

describe('prepareStartConversation', () => {
  it('clears the leader and caller and queues when no conversation is active', () => {
    const leader = obj(), caller = obj();
    expect(prepareStartConversation(caller, leader, true)).toBe(true);
    expect(leader.clearAllActions).toHaveBeenCalledWith(true);
    expect(caller.clearAllActions).toHaveBeenCalledWith(true);
  });

  it('queues nothing during a conversation, and the caller keeps its actions', () => {
    // hk50.dlg's intro reply runs a_hk50forcedlg mid-dialog; its
    // ActionStartConversation must not restart the dialog after it ends.
    state.Mode = EngineMode.DIALOG;
    const leader = obj(), caller = obj();
    expect(prepareStartConversation(caller, leader, true)).toBe(false);
    expect(leader.clearAllActions).toHaveBeenCalledWith(true);
    expect(caller.clearAllActions).not.toHaveBeenCalled();
  });

  it('never clears the caller when asked to keep it', () => {
    const leader = obj(), caller = obj();
    expect(prepareStartConversation(caller, leader, false)).toBe(true);
    expect(caller.clearAllActions).not.toHaveBeenCalled();
  });
});

describe('ActionStartConversation wiring', () => {
  const action = (file: string) => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', file), 'utf8');
    return src.match(/name: ["']ActionStartConversation["'][\s\S]*?actionDialogObject/)?.[0] ?? '';
  };

  it('TSL keeps the caller only for bDontClearAllActions and stops during a conversation', () => {
    expect(action('NWScriptDefK2.ts')).toMatch(/if\(!prepareStartConversation\(this\.caller, GameState\.PartyManager\.party\[0\], !args\[14\]\)\)\{\s*return;/);
  });

  it('K1 never clears the caller and stops during a conversation', () => {
    expect(action('NWScriptDefK1.ts')).toMatch(/if\(!prepareStartConversation\(this\.caller, GameState\.PartyManager\.party\[0\], false\)\)\{\s*return;/);
  });

  it('GetIsConversationActive uses the same check', () => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const body = src.match(/name: "GetIsConversationActive"[\s\S]*?\n  \},/)?.[0] ?? '';
    expect(body).toMatch(/isConversationActive\(\)/);
  });
});
