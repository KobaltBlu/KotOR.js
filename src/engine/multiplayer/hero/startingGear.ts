import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GFFObject } from "@core/resource/GFFObject";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import { numberOf, structsIn } from "@engine/multiplayer/guest-saves/multiplayerFile";
import { GameState } from "@engine/runtime/GameState";

/**
 * The footlocker in the first room of the Endar Spire. The game fills it to
 * suit the main character's class, so every player finds a set of their own in
 * it. No other container in either game goes by class.
 */
export const START_AREA = 'end_m01aa';
export const STARTING_LOCKER = 'end_locker01';
/** Where the extra file keeps what is left of a player's own set. */
export const LOCKER_FIELD = 'Locker';
export const WORN_FIELD = 'Equip_ItemList';

const SOLDIER = 0;
const SCOUT = 1;
const SCOUNDREL = 2;
const STEALTH_SKILL = 2;

const CLOTHES = 'g_a_clothes01';
const FOR_EVERYONE = ['g_i_medeqpmnt01', 'g_i_medeqpmnt01', CLOTHES, 'g_w_shortswrd01'];
const BY_CLASS: Record<number, string[]> = {
  [SOLDIER]: ['g_w_blstrrfl001', 'g_i_adrnaline003'],
  [SCOUT]: ['g_w_blstrpstl001', 'g_i_adrnaline002', 'g_i_implant101'],
  [SCOUNDREL]: ['g_w_blstrpstl001', 'g_i_secspike01', 'g_i_progspike01'],
};
const STEALTH_BELT = 'g_i_belt010';

export function isAtStart(): boolean {
  return GameState.GameKey !== GameEngineType.TSL && GameState.module?.filename?.toLowerCase() === START_AREA;
}

export function isStartingLocker(container: GameObject): boolean {
  return isAtStart() && container.getTag().toLowerCase() === STARTING_LOCKER;
}

/** What the first game gives a new character of this class. The second gives its hero nothing by class. */
export function startingGear(hero: GFFObject): Item[] {
  if(GameState.GameKey === GameEngineType.TSL) return [];
  const [firstClass] = structsIn(hero.RootNode, 'ClassList');
  const stealth = structsIn(hero.RootNode, 'SkillList')[STEALTH_SKILL];
  const names = [
    ...FOR_EVERYONE, ...(firstClass && BY_CLASS[numberOf(firstClass, 'Class')]) ?? [],
    ...(stealth && numberOf(stealth, 'Rank') > 0 ? [STEALTH_BELT] : []),
  ];
  const isDressed = structsIn(hero.RootNode, WORN_FIELD).length > 0;
  const gear: Item[] = [];
  for(const name of new Set(names)){
    if(isDressed && name === CLOTHES) continue;
    const item = GameState.Module.Area.Item.FromResRef(name);
    if(!item) continue;
    item.load();
    const count = names.filter((n) => n === name).length;
    if(count > 1) item.setStackSize(count);
    gear.push(item);
  }
  return gear;
}
