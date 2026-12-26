/**
 * What multiplayer mods let each player have for themselves: globals that a
 * private talk may change for one player alone, and story items that are not
 * shared. Everything else in the story belongs to all players.
 */
const globals = new Set<string>();
const items = new Set<string>();
const kinds: Readonly<Record<string, Set<string>>> = { global: globals, item: items };

/** Takes in the mods' lists, in place of what was there. Each line is `global <name>` or `item <tag>`; the rest of a line after // is a remark. */
export function setPrivateThings(lists: readonly string[]): void {
  globals.clear();
  items.clear();
  for(const line of lists.flatMap((list) => list.split(/\r?\n/))){
    const words = line.replace(/\/\/.*/, '').trim().toLowerCase().split(/\s+/);
    if(!words[0]) continue;
    const things = Object.hasOwn(kinds, words[0]) ? kinds[words[0]] : undefined;
    if(things && words.length === 2) things.add(words[1]);
    else console.warn('This line in a list of private things makes no sense:', line);
  }
}

export const isPrivateGlobal = (name: string): boolean => globals.has(name.toLowerCase());

/** Whether each player has their own of the story item with this tag. */
export const isPrivateItem = (tag: string): boolean => items.has(tag.toLowerCase());
