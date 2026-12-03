/**
 * ActionStartConversation always clears the party leader's actions. TSL also
 * clears the caller unless bDontClearAllActions is set; K1 never does.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isCreature }));

import { clearActionsForStartConversation } from '@engine/nwscript/start-conversation-clear';

const obj = (isCreature = true) => ({ isCreature, clearAllActions: jest.fn() }) as any;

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

describe('ActionStartConversation wiring', () => {
  const action = (file: string) => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', file), 'utf8');
    return src.match(/name: ["']ActionStartConversation["'][\s\S]*?actionDialogObject/)?.[0] ?? '';
  };

  it('TSL keeps the caller only for bDontClearAllActions', () => {
    expect(action('NWScriptDefK2.ts')).toMatch(/clearActionsForStartConversation\(this\.caller, GameState\.PartyManager\.party\[0\], !args\[14\]\)/);
  });

  it('K1 never clears the caller', () => {
    expect(action('NWScriptDefK1.ts')).toMatch(/clearActionsForStartConversation\(this\.caller, GameState\.PartyManager\.party\[0\], false\)/);
  });
});
