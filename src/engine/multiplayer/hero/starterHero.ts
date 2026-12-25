import type { GFFObject } from "@core/resource/GFFObject";
import type { PlayerCharacter } from "@engine/module/PlayerCharacter";
import { describeHero } from "@engine/multiplayer/hero/describeHero";
import { GameState } from "@engine/runtime/GameState";

/** The female scout's place on the class screen. */
const SCOUT_CHOICE = 4;

/** A level 1 character with the usual choices made, for a guest who has not made one. */
export function makeStarterHero(name: string): GFFObject {
  const { CharGenManager, PartyManager } = GameState;
  const { selectedClass, selectedCreature } = CharGenManager;
  const template = CharGenManager.GetPlayerTemplate(SCOUT_CHOICE);
  // A plain creature: saving a player character would replace the host's.
  const hero = new GameState.Module.Area.Creature(template);
  hero.load();
  try{
    CharGenManager.selectedClass = SCOUT_CHOICE;
    CharGenManager.selectedCreature = hero as PlayerCharacter;
    CharGenManager.setCreatureName(name);
    CharGenManager.doQuickStats();
    CharGenManager.seedInitialLevelStat(hero as PlayerCharacter);
    // Someone who joins later has their levels to catch up on ready to take.
    hero.experience = PartyManager.Player?.experience ?? 0;
    return PartyManager.TemplateWithoutObjectIds(describeHero(hero));
  }finally{
    CharGenManager.selectedClass = selectedClass;
    CharGenManager.selectedCreature = selectedCreature;
    hero.destroy();
  }
}
