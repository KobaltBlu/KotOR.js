/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { VISObject } from '@core/resource/VISObject';

function read(text: string, rooms?: string[]){
  const vis = new VISObject(new TextEncoder().encode(text));
  if(rooms) vis.area = { rooms: rooms.map((roomName) => ({ roomName })) };
  vis.read();
  return (room: string) => vis.getRoom(room)?.rooms;
}

describe('VISObject', () => {
  it('takes as many rooms as the number says, however they are indented', () => {
    const seen = read('A 2\r\n  B\r\nC\r\n  D\r\nB 1\r\n\tA\r\n');
    expect(seen('a')).toEqual(['b', 'c']);
    expect(seen('b')).toEqual(['a']);
  });

  it('a number too high takes in the next room\'s own line', () => {
    const seen = read('a 2\n  b\nb 1\n  a\nc 1\n  a\n');
    expect(seen('a')).toEqual(['b', 'b']);
    expect(seen('b')).toBeUndefined();
    expect(seen('c')).toEqual(['a']);
  });

  it('a room listed twice sees both lists', () => {
    expect(read('a 1\n  b\na 1\n  c\n')('a')).toEqual(['b', 'c']);
  });

  it('does not count lines for a room the area does not have', () => {
    const seen = read('x 2\na 1\n  b\n', ['a', 'b']);
    expect(seen('x')).toBeUndefined();
    expect(seen('a')).toEqual(['b']);
  });
});
