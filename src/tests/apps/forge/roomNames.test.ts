/**
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { nextRoomName, roomNamePrefix, roomNameSuffix } from '@apps/forge/module-editor/room/roomNames';

const none = () => false;

describe('room copy names', () => {
  test('a copy takes the area prefix and the source room\'s suffix', () => {
    expect(nextRoomName('newmod', 'm01aa_01a', new Set(), none)).toBe('newmod_01a');
  });

  test('a taken name moves on to the next free number and letter', () => {
    const taken = new Set(['newmod_01a', 'newmod_02a']);
    expect(nextRoomName('newmod', 'm01aa_01a', taken, none)).toBe('newmod_03a');
  });

  test('names the game has are skipped', () => {
    const game = (name: string) => name === 'm01aa_01a' || name === 'm01aa_01b';
    expect(nextRoomName('m01aa', 'm01aa_01a', new Set(), game)).toBe('m01aa_02a');
  });

  test('a source with no suffix still gets one', () => {
    expect(nextRoomName('newmod', 'bigroom', new Set(), none)).toBe('newmod_01a');
  });

  test('prefixes are cleaned and leave room for a suffix', () => {
    expect(roomNamePrefix('My-Module_')).toBe('mymodule');
    expect(roomNamePrefix('averyveryverylongname')).toHaveLength(12);
    expect(nextRoomName('averyveryverylongname', 'm01aa_01a', new Set(), none).length).toBeLessThanOrEqual(16);
    expect(roomNamePrefix('!!!')).toBe('room');
  });

  test('suffixes are the short part after the last underscore', () => {
    expect(roomNameSuffix('m01aa_01a')).toBe('01a');
    expect(roomNameSuffix('tar_m02ac_12b')).toBe('12b');
    expect(roomNameSuffix('room')).toBe('');
    expect(roomNameSuffix('m01aa_toolong')).toBe('');
  });
});
