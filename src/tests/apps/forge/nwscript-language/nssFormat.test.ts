import { describe, expect, test } from '@jest/globals';
import { formatNss } from '@apps/forge/nwscript-language/nssFormat';
import { NWScriptASTCodeGen } from '@core/nwscript/compiler/NWScriptASTCodeGen';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';

const format = (source: string, options = {}) => {
  const result = formatNss(source, options);
  if (result.ok === false) throw new Error(`${result.reason} (line ${result.line})`);
  return result.text;
};
const flat = (text: string) => text.split('\n').map((line) => line.trim()).join('\n');

const SCRIPT = `// Opens the door for the leader.
struct tRound
{
  int nTurn; // how many
};
struct tRound tLast;
void main()
{
  int a = 1;
  /* A longer note
     that wraps. */
  if (a == 1) {
    if (a == 2) {
      a = 3;
    }
  } else {
    a = 4;
  }
  if (a == 1)
    if (a == 2)
      a = 3;
    else
      a = 5;
  else if (a == 7)
    a = 8;
  do
    a--;
  while (a > 0);
  a = 9;
  switch (a)
  {
    case 1:
      a = 2;
      break;
    case 2:
    {
      a = 3;
    }
    default:
      a = 4;
  }
  DelayCommand(1.0,
               AssignCommand(OBJECT_SELF, PrintString("{ // not code")));
}
`;

describe('Format Document', () => {
  test('a tidy script is left alone', () => {
    expect(format(SCRIPT)).toBe(SCRIPT);
  });

  test('a script with no indentation is laid out, keeping every word and comment', () => {
    const bare = SCRIPT.replace(/^[ \t]+/gm, '');
    const formatted = format(bare);
    expect(flat(formatted)).toBe(flat(SCRIPT));
    // Only wrapped lines can't get their old alignment back.
    expect(formatted.split('\n').slice(0, 41).filter((l) => l !== '  that wraps. */'))
      .toEqual(SCRIPT.split('\n').slice(0, 41).filter((l) => l !== '     that wraps. */'));
    expect(format(formatted)).toBe(formatted);
  });

  test('tabs, Windows line endings and spaces at the end of lines', () => {
    expect(format('void main()\r\n{\r\nint a;  \r\n\r\n}\r\n', { insertSpaces: false, tabSize: 4 }))
      .toBe('void main()\r\n{\r\n\tint a;\r\n\r\n}\r\n');
  });

  test.each([
    ['void main()\n{\n  if (1) {\n}\n', 2, 'a { is never closed'],
    ['void main()\n{\n}\n}\n', 4, 'there is a } with no { before it'],
    ['void main()\n{\n  PrintString("a";\n}\n', 4, 'a ( is never closed'],
    ['void main() {}\n/* note\n', 2, 'a comment is never closed'],
  ])('an unfinished script is refused with a reason', (source, line, reason) => {
    expect(formatNss(source, {})).toEqual({ ok: false, line, reason });
  });
});

describe('writing a script from its parsed form', () => {
  const generate = (source: string) => {
    const ast = new NWScriptParser('', source).parseAST(source);
    return new NWScriptASTCodeGen({ tabSize: 2, insertSpaces: true }).generate(ast!);
  };

  test('an else stays with its own if', () => {
    const written = generate('void main() { int a; if (a == 1) { if (a == 2) { a = 3; } } else { a = 4; } }');
    expect(written.replace(/\s+/g, ' ')).toContain('if (a == 1) { if (a == 2) a = 3; } else a = 4;');
  });

  test('a struct variable keeps the word struct', () => {
    expect(generate('struct tRound { int n; };\nstruct tRound tLast;\nvoid main() { }')).toContain('struct tRound tLast;');
  });
});
