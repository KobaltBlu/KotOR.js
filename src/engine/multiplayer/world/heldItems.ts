import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

export function heldItems(creature: Creature): Item[] {
  const { RIGHTHAND, LEFTHAND } = creature.equipment ?? {};
  return [RIGHTHAND, LEFTHAND].filter((item) => !!item);
}
