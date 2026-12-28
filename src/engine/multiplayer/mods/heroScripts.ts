import type { GameObject } from "@engine/module/game-object/GameObject";
import type { GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { HERO_HOOK } from "@engine/multiplayer/hero/storyParty";
import { isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GameState } from "@engine/runtime/GameState";

/** The script a multiplayer mod gives new heroes their things with. */
const NEW_HERO_SCRIPT = 'mp_newhero';
/** What a mod does whenever a guest's hero comes into an area, and what it does when they leave it. */
const ENTER_SCRIPT = 'mp_enter';
const LEAVE_SCRIPT = 'mp_leave';

const here = (): string => GameState.module?.filename?.toLowerCase() ?? '';

function run(script: NWScriptInstance | undefined, walker: 'enteringObject' | 'exitingObject', hero: GameObject): void {
  if(!script) return;
  script.scriptKey = HERO_HOOK;
  script[walker] = hero;
  script.run(GameState.module.area, 0);
}

/**
 * Runs the mod's script for a hero who has just come into the game for the
 * first time, with the hero as the entering object. The area's own scripts have
 * run by then, whether the game is new or the guest came late.
 */
export function welcomeHero(hero: GuestHero): void {
  if(!hero.isNew || !hero.live) return;
  hero.isNew = false;
  const script = GameState.NWScript.Load(NEW_HERO_SCRIPT);
  if(!script) console.warn(`There is no ${NEW_HERO_SCRIPT} script, so ${hero.owner} starts with nothing`);
  run(script, 'enteringObject', hero.live);
}

/** Reads a script as it is for another module. */
type ReadScript = (moduleName: string, scriptName: string) => Promise<NWScriptInstance | undefined>;

/** Runs the mod's script for a hero who came into this area: with the party, with a saved game or on their own. */
export async function heroEntered(hero: GuestHero, readScript: ReadScript): Promise<void> {
  const { live } = hero;
  if(!live || !isMultiplayerHost()) return;
  if(hero.enteredIn && hero.enteredIn !== here()){
    // The story went on elsewhere while their player was away, so they never left the area they were saved in.
    const script = await readScript(hero.enteredIn, LEAVE_SCRIPT);
    if(hero.live !== live || live.destroyed || !isMultiplayerHost()) return;
    hero.enteredIn = undefined;
    run(script, 'exitingObject', live);
  }
  hero.enteredIn = here();
  run(GameState.NWScript.Load(ENTER_SCRIPT), 'enteringObject', live);
}

/** Runs the mod's script for a hero who is about to leave this area or the game, before they are put away. */
export function heroLeaves(hero: GuestHero): void {
  if(!hero.live || !isMultiplayerHost() || !hero.enteredIn || hero.enteredIn !== here()) return;
  hero.enteredIn = undefined;
  run(GameState.NWScript.Load(LEAVE_SCRIPT), 'exitingObject', hero.live);
}
