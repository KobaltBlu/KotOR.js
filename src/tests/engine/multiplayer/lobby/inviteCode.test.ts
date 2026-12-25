import { describe, expect, it } from "@jest/globals";
import { readInviteCode, showInviteCode } from "@engine/multiplayer/lobby/inviteCode";

describe('invite codes', () => {
  it('are read however they are typed', () => {
    expect(readInviteCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(readInviteCode('ABCD 2345')).toBe('ABCD2345');
    expect(showInviteCode('ABCD2345')).toBe('ABCD-2345');
  });

  it('are undefined when mistyped', () => {
    for(const text of ['', 'ABCD234', 'ABCD23456', 'ABCD0345', 'ABCDI345']) expect(readInviteCode(text)).toBeUndefined();
  });
});
