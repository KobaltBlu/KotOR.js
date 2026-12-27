import { describe, expect, it } from "@jest/globals";
import { findInviteCode, readInviteCode, showInviteCode } from "@engine/multiplayer/lobby/inviteCode";

describe('invite codes', () => {
  it('are read however they are typed', () => {
    expect(readInviteCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(readInviteCode('ABCD 2345')).toBe('ABCD2345');
    expect(showInviteCode('ABCD2345')).toBe('ABCD-2345');
  });

  it('are undefined when mistyped', () => {
    for(const text of ['', 'ABCD234', 'ABCD23456', 'ABCD0345', 'ABCDI345']) expect(readInviteCode(text)).toBeUndefined();
  });

  it('are found in a message', () => {
    expect(findInviteCode('Join me! Code: jy6k-avxq.')).toBe('JY6K-AVXQ');
    for(const text of ['', 'well-made', 'ABCD-23456', 'my long password', 'ABCD-2345-6789']) expect(findInviteCode(text)).toBeUndefined();
  });
});
