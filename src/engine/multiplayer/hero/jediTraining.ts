import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { CreatureClass } from "@engine/combat/CreatureClass";
import type { DLGNode } from "@engine/dialog/DLGNode";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { mainBag, withBag } from "@engine/multiplayer/bags/guestBags";
import type { GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";
import { Planetary } from "@engine/world/Planetary";
import { GameState } from "@engine/runtime/GameState";

/**
 * In the first game the story turns the player into a Jedi. Guests' heroes are
 * trained along with them, each on the path their own player picks. This is for
 * games without a mod that lets every player go through the training, and for
 * guests who come when it can no longer be reached.
 */
interface JediPath {
  classId: number;
  /** What the game runs when the player picks this path. */
  script: string;
  lightsaber: string;
}

export const JEDI_PATHS: readonly JediPath[] = [
  { classId: 3, script: 'k_pdan_saber12', lightsaber: 'g_w_lghtsbr01' },
  { classId: 5, script: 'k_pdan_saber14', lightsaber: 'g_w_lghtsbr04' },
  { classId: 4, script: 'k_pdan_saber13', lightsaber: 'g_w_lghtsbr03' },
];
const ROBE = 'g_a_jedirobe01';
/** The player carries this from picking a path until the lightsaber is built. */
export const CRYSTAL_TAG = 'dan13_plotcrys';

export const isJedi = (creature: Creature): boolean => creature.classes.some((cls) => cls.isJedi());

const DANTOOINE = 3;

/** Once Dantooine is gone it is still on the galaxy map, but nobody can go there. */
function isDantooineGone(): boolean {
  const planet = Planetary.planets?.[DANTOOINE];
  return !!planet?.enabled && !planet.selectable;
}

/** Whether a mod has every player trained by the masters themselves: then each has a crystal of their own. */
export const isTaughtInPerson = (): boolean => isPrivateItem(CRYSTAL_TAG) && !isDantooineGone();

/** The story has trained the player, but not yet this guest's hero. */
export function isAwaitingTraining(creature: Creature | undefined): creature is Creature {
  const { Player } = GameState.PartyManager;
  return !isTaughtInPerson() && GameState.GameKey !== GameEngineType.TSL && isGuestHero(creature) && !!Player && isJedi(Player) && !isJedi(creature);
}

/** Trained, with the first level as a Jedi still to take. */
export function isNewJedi(creature: Creature): boolean {
  const cls = creature.classes[creature.classes.length - 1];
  return !!cls && !cls.level && cls.isJedi();
}

/** The class that comes with this reply, when it is the one that picks the player's path. */
export function pathOf(reply: DLGNode): number | undefined {
  for(const { index } of reply.entries ?? []){
    const script = reply.dialog?.getEntryByIndex(index)?.script?.name?.toLowerCase();
    const path = JEDI_PATHS.find((p) => p.script === script);
    if(path) return path.classId;
  }
  return undefined;
}

/** Makes the hero a Jedi. As for the player, the first level comes with it but is theirs to spend. */
export function trainHero(creature: Creature, classId: number): void {
  if(!isAwaitingTraining(creature)) throw new OrderRefused('Your character can\'t be trained now');
  if(!JEDI_PATHS.some((path) => path.classId === classId)) throw new OrderRefused('There is no such path');
  const cls = new CreatureClass(classId);
  cls.level = 0;
  creature.classes.push(cls);
  creature.updateAlignmentMastery();
  if(!creature.canLevelUp()){
    const needed = GameState.SWRuleSet.expTable.expList.find((xp: number) => xp > creature.experience);
    if(needed) creature.experience = needed;
  }
}

/** What a trained hero has yet to be given: a robe, then a lightsaber once the player has built theirs. */
export function takeJediGear(hero: GuestHero): Item[] {
  const { live } = hero;
  if(!live || GameState.GameKey === GameEngineType.TSL || !isJedi(live)) return [];
  if(isTaughtInPerson()){
    hero.hasRobe = hero.hasLightsaber = true;
    return [];
  }
  const given: Item[] = [];
  const give = (name: string, slot: number) => {
    const item: Item | undefined = GameState.Module.Area.Item.FromResRef(name);
    if(!item) return;
    item.load();
    withBag(hero.bag, () => {
      GameState.InventoryManager.acquireItem(item);
      void live.equipItem(slot, item);
    });
    given.push(item);
  };
  if(!hero.hasRobe){
    hero.hasRobe = true;
    give(ROBE, ModuleCreatureArmorSlot.ARMOR);
  }
  if(!hero.hasLightsaber && !mainBag().some((item) => item.getTag().toLowerCase() === CRYSTAL_TAG)){
    hero.hasLightsaber = true;
    const path = JEDI_PATHS.find(({ classId }) => live.classes.some((cls) => cls.id === classId));
    if(path) give(path.lightsaber, ModuleCreatureArmorSlot.RIGHTHAND);
  }
  return given;
}
