import type { GFFObject } from "@core/resource/GFFObject";
import type { Creature } from "@engine/module/creature/Creature";
import { LevelStatListSerializer } from "@engine/module/serialization/LevelStatListSerializer";

/**
 * A hero as it is now, with the history of their levels. That is otherwise only
 * written for the main character, which this hero is in its player's own save:
 * without it they would have next to no vitality there.
 */
export function describeHero(hero: Creature): GFFObject {
  const file = hero.save();
  if(hero.levelStats?.length && !file.RootNode.hasField('LvlStatList')) LevelStatListSerializer.writeField(file.RootNode, hero.levelStats);
  return file;
}
