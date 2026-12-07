/**
 * The cheat console's command interpreter, following the game's own:
 *
 * - leading spaces are skipped and each line run goes into the history
 *   (not when it repeats the line before it);
 * - `[command]` anywhere in the line runs that command first and puts its
 *   result in its place (not inside "quotes");
 * - the command name ends at a space or `=`; spaces and `=` after it are
 *   skipped, and trailing spaces are dropped from what is left;
 * - an unknown name answers "Function <name> not found".
 *
 * Tab completion completes the last word of the line against the command
 * names: one match becomes the name and a space, several their longest
 * common start.
 *
 * Unlike the game, names match whatever their case.
 *
 * @file ConsoleInterpreter.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Where a command comes from. */
export type ConsoleCommandOrigin = 'original' | 'kotorjs';

export interface ConsoleCommand {
  /** What is typed (lower case). */
  name: string;
  /** Other names that run it (KotOR.js additions). */
  aliases?: string[];
  /** Its arguments as shown in help, e.g. `<points>`. */
  usage?: string;
  /** One line on what it does. */
  help: string;
  /** Whether running it marks the game as cheated. */
  cheat: boolean;
  /** One of the game's own commands, or a KotOR.js addition. */
  origin: ConsoleCommandOrigin;
  /** Run with everything typed after the name. Returns text to show, if any. */
  run(args: string): string | void;
  /** Candidates for the argument being typed (KotOR.js addition). */
  complete?(prefix: string): string[];
}

/** What a line runs to. */
export interface ConsoleRunResult {
  /** Text to show for it (may be empty). */
  text: string;
  /** The command that ran, if one did. */
  command?: ConsoleCommand;
}

/** Tab completion of a line. */
export interface ConsoleCompletion {
  /** The line, completed as far as every match agrees. */
  line: string;
  /** Every name (or argument) that matched. */
  matches: string[];
}

/** Longest characters per stored history line (as the game copies it back). */
export const CONSOLE_HISTORY_LINE_MAX = 80;

export class ConsoleInterpreter {
  readonly commands: ConsoleCommand[];
  private readonly byName = new Map<string, ConsoleCommand>();
  readonly history: string[] = [];
  /** Commands that ran, in order (for whoever wants to react, such as the cheat flag). */
  onRun: (command: ConsoleCommand) => void = () => {};

  constructor(commands: ConsoleCommand[]){
    this.commands = commands;
    for(const command of commands){
      this.byName.set(command.name.toLowerCase(), command);
      for(const alias of command.aliases || []) this.byName.set(alias.toLowerCase(), command);
    }
  }

  /** Every name that runs a command (names and aliases), sorted. */
  get names(): string[] {
    return [...this.byName.keys()].sort((a, b) => a.localeCompare(b));
  }

  find(name: string): ConsoleCommand | undefined {
    return this.byName.get(name.toLowerCase());
  }

  /** Run a line typed at the console and keep it in the history. */
  submit(line: string): ConsoleRunResult {
    const trimmed = line.replace(/^[ \t]+/, '');
    if(trimmed && this.history[this.history.length - 1] !== trimmed) this.history.push(trimmed);
    return this.run(trimmed);
  }

  /** Run a line without keeping it in the history. */
  run(line: string): ConsoleRunResult {
    let text = line.replace(/^[ \t]+/, '');
    // A leading quote is dropped.
    if(text.startsWith('"')) text = ' ' + text.slice(1);
    const substituted = this.substitute(text);
    if(substituted.error) return { text: substituted.error };
    text = substituted.text.replace(/^[ \t]+/, '');
    const split = text.search(/[ =]/);
    const name = split < 0 ? text : text.slice(0, split);
    const args = (split < 0 ? '' : text.slice(split).replace(/^[= ]+/, '')).replace(/[ \t\r\n]+$/, '');
    if(!name) return { text: '' };
    const command = this.find(name);
    if(!command) return { text: `Function ${name} not found` };
    this.onRun(command);
    const out = command.run(args);
    return { text: typeof out === 'string' ? out : '', command };
  }

  /** Replace each `[command]` (outside quotes) with what it runs to. */
  private substitute(text: string): { text: string; error?: string } {
    let out = '';
    for(let i = 0; i < text.length; i++){
      const c = text[i];
      if(c === '"'){
        const close = text.indexOf('"', i + 1);
        const end = close < 0 ? text.length : close + 1;
        out += text.slice(i, end);
        i = end - 1;
        continue;
      }
      if(c === '['){
        let depth = 1;
        let j = i + 1;
        for(; j < text.length && depth; j++){
          if(text[j] === '[') depth++;
          else if(text[j] === ']') depth--;
        }
        if(depth) return { text, error: "missing ']'" };
        out += this.run(text.slice(i + 1, j - 1)).text;
        i = j - 1;
        continue;
      }
      out += c;
    }
    return { text: out };
  }

  /**
   * Complete the line being typed. The last word completes against the
   * command names, as in the game; past a command name and a space, against
   * that command's own arguments where it offers them.
   */
  complete(line: string): ConsoleCompletion {
    const lastSpace = line.lastIndexOf(' ');
    const head = line.slice(0, lastSpace + 1);
    const word = line.slice(lastSpace + 1);
    const leading = head.trim();
    const command = leading && !leading.includes(' ') ? this.find(leading) : undefined;
    const pool = command?.complete ? command.complete(word) : this.names;
    const lower = word.toLowerCase();
    const matches = pool.filter((name) => name.toLowerCase().startsWith(lower));
    if(!matches.length) return { line, matches };
    if(matches.length === 1) return { line: head + matches[0] + (command?.complete ? '' : ' '), matches };
    return { line: head + commonStart(matches), matches };
  }
}

function commonStart(words: string[]): string {
  let prefix = words[0];
  for(const word of words){
    let n = 0;
    while(n < prefix.length && n < word.length && prefix[n] === word[n]) n++;
    prefix = prefix.slice(0, n);
  }
  return prefix;
}
