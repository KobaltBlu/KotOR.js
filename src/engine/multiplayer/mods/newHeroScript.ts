import type { GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { NEW_HERO_HOOK } from "@engine/multiplayer/hero/storyParty";
import { GameState } from "@engine/runtime/GameState";

/** The script a multiplayer mod gives new heroes their things with. */
const NEW_HERO_SCRIPT = 'mp_newhero';

/**
 * Runs the mod's script for a hero who has just come into the game for the
 * first time, with the hero as the entering object. The area's own scripts have
 * run by then, whether the game is new or the guest came late.
 */
export function welcomeHero(hero: GuestHero): void {
  if(!hero.isNew || !hero.live) return;
  hero.isNew = false;
  const script = GameState.NWScript.Load(NEW_HERO_SCRIPT);
  if(!script){
    console.warn(`There is no ${NEW_HERO_SCRIPT} script, so ${hero.owner} starts with nothing`);
    return;
  }
  script.scriptKey = NEW_HERO_HOOK;
  script.enteringObject = hero.live;
  script.run(GameState.module.area, 0);
}
