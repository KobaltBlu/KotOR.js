/**
 * The original games step from line to line of a layout by its length plus two.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { LYTObject } from '@core/resource/LYTObject';

const LAYOUT = [
  '#MAXLAYOUT ASCII', 'filedependancy danm13.max', 'beginlayout',
  '   roomcount 2', '      m13_01a 1.5 2 3', '      m13_01b -4 5 6',
  '   trackcount 1', '      track1 1 2 3',
  '   obstaclecount 1', '      rock1 4 5 6',
  '   doorhookcount 1', '      m13_01a door_01 0 1 2 3 0 0 0 1',
  'donelayout', '',
];

/** Reads the way the original games do. */
function walk(text: string): string[] {
  const lines: string[] = [];
  for(let at = 0; at < text.length;){
    const line = /^[^\r\n]*/.exec(text.slice(at))![0];
    lines.push(line);
    at += line.length + 2;
  }
  return lines;
}

describe('a written layout', () => {
  it.each(['\n', '\r\n'])('ends every line in CR LF, whatever it was read from', (ending) => {
    const text = new TextDecoder().decode(new LYTObject(new TextEncoder().encode(LAYOUT.join(ending))).export());
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(walk(text)).toEqual(LAYOUT.slice(0, -1));
  });
});
