import { CreatureClass } from "@engine/combat/CreatureClass";
import type { Creature } from "@engine/module/creature/Creature";
import { JEDI_PATHS } from "@engine/multiplayer/hero/jediTraining";
import type { LobbyRow } from "@engine/multiplayer/lobby/lobbyRows";

/** The Jedi classes to pick from, in the game's own words. `onPick` gets none when the player puts it off for a level. */
export function pathRows(creature: Creature, onPick: (classId: number | undefined) => void): LobbyRow[] {
  const rows = JEDI_PATHS.map(({ classId }): LobbyRow => {
    const cls = new CreatureClass(classId);
    return { getName: () => cls.getName(), help: cls.getDescription(), act: () => onPick(classId) };
  });
  const current = creature.getMainClass();
  if(current && creature.canLevelUp()){
    rows.push({
      getName: () => `Another Level as ${current.getName()}`,
      help: 'Take your next level in the class you have. You can become a Jedi at the one after it.',
      act: () => onPick(undefined),
    });
  }
  return rows;
}
