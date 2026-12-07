/**
 * @jest-environment node
 *
 * The cheat console reads a line the way the game does, and every command
 * comes from one table: the game's own 37 (the same in both games) and the
 * KotOR.js additions.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { ConsoleInterpreter, type ConsoleCommand } from '@engine/console/ConsoleInterpreter';
import { buildConsoleCommands, helpText, intArg } from '@engine/console/consoleCommands';
import { SkillType } from '@core/enums/nwscript/SkillType';

function command(name: string, run: (args: string) => string | void = () => {}, extra: Partial<ConsoleCommand> = {}): ConsoleCommand {
  return { name, help: name, cheat: true, origin: 'original', run, ...extra };
}

describe('ConsoleInterpreter.run', () => {
  it('splits the name at a space or =, skipping spaces and = after it', () => {
    const seen: string[] = [];
    const i = new ConsoleInterpreter([command('givecredits', (a) => { seen.push(a); })]);
    i.run('givecredits 500');
    i.run('givecredits=500');
    i.run('  givecredits = 500   ');
    expect(seen).toEqual(['500', '500', '500']);
  });

  it('answers an unknown name the way the game does', () => {
    const i = new ConsoleInterpreter([]);
    expect(i.run('flyaway 3').text).toBe('Function flyaway not found');
  });

  it('runs [command] first and puts its result in its place', () => {
    const seen: string[] = [];
    const i = new ConsoleInterpreter([command('five', () => '5'), command('addexp', (a) => { seen.push(a); })]);
    i.run('addexp [five]00');
    expect(seen).toEqual(['500']);
    expect(i.run('addexp [five').text).toBe("missing ']'");
  });

  it('leaves [brackets] inside quotes alone', () => {
    const seen: string[] = [];
    const i = new ConsoleInterpreter([command('say', (a) => { seen.push(a); })]);
    i.run('say "[x]"');
    expect(seen).toEqual(['"[x]"']);
  });

  it('matches names whatever their case, and aliases', () => {
    const run = jest.fn(() => {});
    const i = new ConsoleInterpreter([command('addexp', run, { aliases: ['addxp'] })]);
    i.run('AddExp 1');
    i.run('addxp 1');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('tells onRun which command ran, and nothing for an unknown one', () => {
    const ran: string[] = [];
    const i = new ConsoleInterpreter([command('heal')]);
    i.onRun = (c) => ran.push(c.name);
    i.run('heal');
    i.run('nope');
    expect(ran).toEqual(['heal']);
  });
});

describe('ConsoleInterpreter history', () => {
  it('keeps each line once in a row, without its leading spaces', () => {
    const i = new ConsoleInterpreter([command('heal')]);
    i.submit('  heal');
    i.submit('heal');
    i.submit('nope');
    i.submit('heal');
    expect(i.history).toEqual(['heal', 'nope', 'heal']);
  });
});

describe('ConsoleInterpreter.complete', () => {
  const i = new ConsoleInterpreter([
    command('givemed'), command('giverepair'), command('givecredits'), command('heal'),
    command('warp', () => {}, { complete: (p) => ['tar_m02aa', 'tar_m02ab', 'end_m01aa'].filter((n) => n.startsWith(p)) }),
  ]);

  it('completes one match with a space after it', () => {
    expect(i.complete('he')).toEqual({ line: 'heal ', matches: ['heal'] });
  });

  it('completes several matches as far as they agree', () => {
    const result = i.complete('giv');
    expect(result.line).toBe('give');
    expect(result.matches).toEqual(['givecredits', 'givemed', 'giverepair']);
  });

  it('completes a command\'s own arguments where it offers them', () => {
    expect(i.complete('warp tar_m02').line).toBe('warp tar_m02a');
    expect(i.complete('warp e').line).toBe('warp end_m01aa');
  });

  it('leaves the line alone when nothing matches', () => {
    expect(i.complete('zzz')).toEqual({ line: 'zzz', matches: [] });
  });
});

describe('the command table', () => {
  const calls: string[] = [];
  const manager = new Proxy({}, {
    get: (_t, key: string) => key === 'clampGiveItemCount'
      ? (raw?: string) => { const n = parseInt(raw ?? '', 10) || 0; return n === 0 || n > 99 ? 99 : n; }
      : (...args: unknown[]) => { calls.push(`${key}(${args.map((a) => JSON.stringify(a)).join(',')})`); return [] as string[]; },
  }) as any;
  const commands = buildConsoleCommands(manager);

  // The console commands both games register, read from their executables.
  const GAME_COMMANDS = [
    'heal', 'setcomputeruse', 'setdemolitions', 'setstealth', 'setawareness', 'setpersuade', 'setrepair',
    'setsecurity', 'settreatinjury', 'setstrength', 'setdexterity', 'setconstitution', 'setintelligence',
    'setwisdom', 'setcharisma', 'addexp', 'turbo', 'invulnerability', 'restartminigame', 'bright',
    'addlightside', 'adddarkside', 'revealmap', 'givecredits', 'giveitem', 'givemed', 'giverepair',
    'givecomspikes', 'givesecspikes', 'givesitharmour', 'warp', 'infiniteuses', 'whereami', 'addlevel',
    'dancedancemalak',
  ];

  it('has exactly the game\'s own commands as originals, each a cheat', () => {
    const originals = commands.filter((c) => c.origin === 'original');
    expect(originals.map((c) => c.name).sort()).toEqual([...GAME_COMMANDS].sort());
    expect(originals.every((c) => c.cheat)).toBe(true);
  });

  it('does not count viewing and controller settings as cheats', () => {
    const notCheats = commands.filter((c) => !c.cheat).map((c) => c.name).sort();
    expect(notCheats).toEqual(['help', 'lightget', 'lightreset', 'lightset', 'padglyphs', 'padinfo',
      'padprompts', 'padrumble', 'padselect', 'padsim', 'touchhud']);
  });

  it('passes arguments the way each command expects', () => {
    const i = new ConsoleInterpreter(commands);
    calls.length = 0;
    i.run('givecredits 250');
    i.run('setstrength 18');
    i.run('settreatinjury 7');
    i.run('giveitem G_W_BLSTRPSTL001 3');
    i.run('givemed');
    i.run('givemed 5');
    i.run('warp TAR_M02AA extra');
    i.run('addxp 100');
    expect(calls).toEqual([
      'giveCredits(250)',
      'setAbility(0,"18")',
      `setSkill(${SkillType.TREAT_INJURY},"7")`,
      'giveItem("g_w_blstrpstl001",3)',
      'giveMedPacks(99)',
      'giveMedPacks(5)',
      'warp("tar_m02aa")',
      'addEXP(100)',
    ]);
  });

  it('explains one command or lists them all', () => {
    expect(helpText(commands, 'addxp')).toBe('addexp <points> (also addxp): Give the controlled character experience.');
    expect(helpText(commands, 'nope')).toBe('help: no command nope');
    expect(helpText(commands, '').split(' ')).toContain('warp');
  });
});

describe('intArg', () => {
  it('reads a leading number, else the fallback', () => {
    expect(intArg('42abc')).toBe(42);
    expect(intArg('')).toBe(0);
    expect(intArg('x', 1)).toBe(1);
  });
});
