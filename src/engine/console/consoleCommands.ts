import { SkillType } from "@core/enums/nwscript/SkillType";
import { ODYSSEY_LIGHTING_DEBUG_KEYS } from "@engine/render/odysseyLightingDebug";
import type { ConsoleCommand } from "@engine/console/ConsoleInterpreter";
import type { CheatConsoleManager } from "@engine/managers/CheatConsoleManager";

/**
 * Every cheat console command, in one table: the game's own (the same 37 in
 * both games) and KotOR.js additions, each with its help line and whether
 * running it marks the game as cheated. The game marks a save whenever one
 * of its own commands runs; additions that only change how the game is
 * shown or read (lighting knobs, gamepad and touch settings, help) don't.
 *
 * @file consoleCommands.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

type Manager = typeof CheatConsoleManager;

/** Integer argument the way the game reads one (`%d`): leading number, else 0. */
export function intArg(args: string, fallback = 0): number {
  const n = parseInt(args, 10);
  return Number.isFinite(n) ? n : fallback;
}

/** The first word of the arguments. */
function firstWord(args: string): string {
  return args.split(/\s+/)[0] || '';
}

/** Words of the arguments. */
function words(args: string): string[] {
  return args.split(/\s+/).filter(Boolean);
}

const ABILITIES: [string, number][] = [
  ['setstrength', 0], ['setdexterity', 1], ['setconstitution', 2],
  ['setintelligence', 3], ['setwisdom', 4], ['setcharisma', 5],
];

const SKILLS: [string, number, string][] = [
  ['setcomputeruse', SkillType.COMPUTER_USE, 'Computer Use'],
  ['setdemolitions', SkillType.DEMOLITIONS, 'Demolitions'],
  ['setstealth', SkillType.STEALTH, 'Stealth'],
  ['setawareness', SkillType.AWARENESS, 'Awareness'],
  ['setpersuade', SkillType.PERSUADE, 'Persuade'],
  ['setrepair', SkillType.REPAIR, 'Repair'],
  ['setsecurity', SkillType.SECURITY, 'Security'],
  ['settreatinjury', SkillType.TREAT_INJURY, 'Treat Injury'],
];

const ABILITY_NAMES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];

export function buildConsoleCommands(m: Manager): ConsoleCommand[] {
  const original = (name: string, help: string, run: (args: string) => string | void, usage?: string): ConsoleCommand =>
    ({ name, help, run, usage, cheat: true, origin: 'original' });

  const commands: ConsoleCommand[] = [
    original('heal', 'Restore the controlled character\'s vitality and Force points.', () => m.heal()),
    ...ABILITIES.map(([name, index]) =>
      original(name, `Set the controlled character's ${ABILITY_NAMES[index]} (0-99).`, (args) => m.setAbility(index, args), '<value>')),
    ...SKILLS.map(([name, skill, label]) =>
      original(name, `Set the controlled character's ${label} rank (0-99).`, (args) => m.setSkill(skill, args), '<rank>')),
    { ...original('addexp', 'Give the controlled character experience.', (args) => m.addEXP(intArg(args)), '<points>'), aliases: ['addxp'] },
    original('addlevel', 'Give the controlled character enough experience for the next level.', () => m.addLevel()),
    original('turbo', 'Toggle running faster.', () => m.turbo()),
    original('invulnerability', 'Toggle the party taking no damage.', () => m.invulnerability()),
    original('restartminigame', 'Restart the current minigame.', () => { void m.restartMiniGame(); }),
    original('bright', 'Force the area\'s sun and moon to full brightness.', () => m.bright()),
    { ...original('addlightside', 'Move the controlled character toward the light side (up to 100).', (args) => m.addLightSide(intArg(args)), '<points>'), aliases: ['addlight'] },
    { ...original('adddarkside', 'Move the controlled character toward the dark side (up to 100).', (args) => m.addDarkSide(intArg(args)), '<points>'), aliases: ['adddark'] },
    original('revealmap', 'Toggle revealing the whole area map.', () => m.revealmap()),
    original('givecredits', 'Give credits (at least 99).', (args) => m.giveCredits(intArg(args)), '<credits>'),
    { ...original('giveitem', 'Give an item by its resref.', (args) => {
      const [resref, count] = words(args);
      m.giveItem((resref || '').toLowerCase(), intArg(count || '', 1));
    }, '<resref> [count]'), complete: (prefix) => m.itemResRefs(prefix) },
    original('givemed', 'Give medpacs (99 by default).', (args) => m.giveMedPacks(m.clampGiveItemCount(args || undefined)), '[count]'),
    original('giverepair', 'Give repair kits (99 by default).', (args) => m.giveRepairKits(m.clampGiveItemCount(args || undefined)), '[count]'),
    original('givecomspikes', 'Give computer spikes (99 by default).', (args) => m.giveComputerSpikes(m.clampGiveItemCount(args || undefined)), '[count]'),
    original('givesecspikes', 'Give security spikes (99 by default).', (args) => m.giveSecuritySpikes(m.clampGiveItemCount(args || undefined)), '[count]'),
    original('givesitharmour', 'Give a suit of Sith armour.', () => m.giveSithArmour()),
    { ...original('warp', 'Travel to a module.', (args) => m.warp(firstWord(args).toLowerCase()), '<module>'), complete: (prefix) => m.moduleNames(prefix) },
    original('infiniteuses', 'Toggle items not being used up.', () => m.infiniteUses()),
    original('whereami', 'Show the module and the controlled character\'s position.', () => m.whereami()),
    original('dancedancemalak', 'Dance, dance, Malak.', () => m.danceDanceMalak()),

    // KotOR.js additions.
    { name: 'giverandomloot', usage: '[count]', help: 'Give random items.', cheat: true, origin: 'kotorjs',
      run: (args) => m.giveRandomLoot(intArg(args, 1)) },
    { name: 'shipbuild', help: 'Toggle what scripts see from ShipBuild() (on in a shipping build).', cheat: true, origin: 'kotorjs',
      run: () => m.shipBuild() },
    { name: 'lightget', usage: '[key]', help: 'Show lighting debug knobs.', cheat: false, origin: 'kotorjs',
      run: (args) => m.lightGet(firstWord(args) || undefined), complete: (prefix) => lightKeys(prefix) },
    { name: 'lightset', usage: '<key> <value>', help: 'Set a lighting debug knob.', cheat: false, origin: 'kotorjs',
      run: (args) => { const [key, value] = words(args); m.lightSet(key, value); }, complete: (prefix) => lightKeys(prefix) },
    { name: 'lightreset', usage: '[key]', help: 'Reset one or every lighting debug knob.', cheat: false, origin: 'kotorjs',
      run: (args) => m.lightReset(firstWord(args) || undefined), complete: (prefix) => lightKeys(prefix) },
    { name: 'padinfo', help: 'Show connected gamepads and what they are pressing.', cheat: false, origin: 'kotorjs',
      run: () => m.padInfo() },
    { name: 'padselect', usage: '<index>', help: 'Read this gamepad.', cheat: false, origin: 'kotorjs',
      run: (args) => m.padSelect(firstWord(args) || undefined) },
    { name: 'padglyphs', usage: '<auto|xbox|ps|switch>', help: 'Choose which button symbols are drawn.', cheat: false, origin: 'kotorjs',
      run: (args) => m.padGlyphs(firstWord(args) || undefined), complete: () => ['auto', 'xbox', 'ps'] },
    { name: 'padprompts', usage: '[on|off]', help: 'Show or hide on-screen gamepad prompts.', cheat: false, origin: 'kotorjs',
      run: (args) => m.padPrompts(firstWord(args) || undefined), complete: () => ['on', 'off'] },
    { name: 'padrumble', usage: '[ms] [strong] [weak]', help: 'Test the gamepad\'s rumble.', cheat: false, origin: 'kotorjs',
      run: (args) => { const [ms, strong, weak] = words(args); m.padRumble(ms, strong, weak); } },
    { name: 'padsim', usage: '<off|xbox|ps|switch>', help: 'Pretend a gamepad is plugged in.', cheat: false, origin: 'kotorjs',
      run: (args) => m.padSim(firstWord(args) || undefined), complete: () => ['off', 'xbox', 'ps'] },
    { name: 'touchhud', usage: '[on|off]', help: 'Show or set when the touch HUD is used.', cheat: false, origin: 'kotorjs',
      run: (args) => m.touchHud(firstWord(args) || undefined), complete: () => ['on', 'off'] },
  ];

  commands.push({
    name: 'help', usage: '[command]', help: 'List the commands, or explain one.', cheat: false, origin: 'kotorjs',
    run: (args) => helpText(commands, firstWord(args)),
    complete: (prefix) => commands.map((c) => c.name).filter((n) => n.startsWith(prefix.toLowerCase())),
  });
  return commands;
}

function lightKeys(prefix: string): string[] {
  const lower = prefix.toLowerCase();
  return ODYSSEY_LIGHTING_DEBUG_KEYS.filter((key) => key.toLowerCase().startsWith(lower));
}

/** `help` alone lists every command; `help <name>` explains one. */
export function helpText(commands: ConsoleCommand[], name: string): string {
  if(name){
    const lower = name.toLowerCase();
    const command = commands.find((c) => c.name === lower || c.aliases?.includes(lower));
    if(!command) return `help: no command ${name}`;
    const aliases = command.aliases?.length ? ` (also ${command.aliases.join(', ')})` : '';
    return `${command.name}${command.usage ? ' ' + command.usage : ''}${aliases}: ${command.help}`;
  }
  return commands.map((c) => c.name).sort((a, b) => a.localeCompare(b)).join(' ');
}
