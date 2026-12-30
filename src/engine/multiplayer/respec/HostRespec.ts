import type { Creature } from "@engine/module/creature/Creature";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";
import { withBagOf } from "@engine/multiplayer/bags/guestBags";
import { describeHero } from "@engine/multiplayer/hero/describeHero";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { RespecChoices } from "@engine/multiplayer/orders/workOrders";
import { rebuildCompanion, restartableCompanions } from "@engine/multiplayer/respec/companionStart";
import type { RespecOffer } from "@engine/multiplayer/respec/RespecScreen";
import { rebuildHero, respecObstacle } from "@engine/multiplayer/respec/startOver";
import { GEAR_SLOTS, gearIn } from "@engine/multiplayer/shared/sharedTopics";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GameState } from "@engine/runtime/GameState";

/**
 * A script offers a player to start over with a user-defined event from their
 * character to itself, numbered this plus the price. Mods use it, so never
 * change the number.
 */
export const RESPEC_EVENT = 1000000;
const HIGHEST_FEE = 999999;

interface Desk {
  /** The player whose own character this is. */
  ownerOf(creature: number): number | undefined;
  heroOf(playerId: number): Creature | undefined;
  isHost(playerId: number): boolean;
  offer(playerId: number, offer: RespecOffer): void;
  tell(playerId: number, words: string): void;
}

/** On the host: lets players start over for a price, and checks what they come back with. */
export class HostRespec {
  #offers = new Map<number, { fee: number; module: unknown }>();

  constructor(private desk: Desk){}

  /** A script signalled an event. False when it is no such offer. */
  signalled(from: number, to: number, event: number): boolean {
    const fee = event - RESPEC_EVENT;
    const player = from === to && fee >= 0 && fee <= HIGHEST_FEE ? this.desk.ownerOf(to) : undefined;
    if(player === undefined) return false;
    const hero = this.desk.heroOf(player);
    const why = GameState.PartyManager.SwitchedPlayerNPC >= 0 ? 'Go back to your own character first' : respecObstacle(hero);
    if(why || !hero){
      this.desk.tell(player, why);
      return true;
    }
    this.#offers.set(player, { fee, module: GameState.module });
    this.desk.offer(player, { fee, file: describeHero(hero), companions: () => this.desk.isHost(player) ? restartableCompanions() : [] });
    return true;
  }

  /** What a player chose: for a companion when `npcId` is given, otherwise for their own character. */
  take(player: number, choices: RespecChoices, npcId?: number): void {
    const offer = this.#offers.get(player);
    const hero = this.desk.heroOf(player);
    if(!offer || !hero || offer.module !== GameState.module) throw new OrderRefused('You can\'t start over here');
    withBagOf(hero, () => {
      const { PartyManager } = GameState;
      if(PartyManager.Gold < offer.fee) throw new OrderRefused(`Starting over costs ${offer.fee} credits`);
      if(npcId === undefined){
        rebuildHero(hero, describeHero(hero), choices);
        putAwayUnusable(hero);
      }else{
        if(!this.desk.isHost(player)) throw new OrderRefused('Only the host decides for companions');
        rebuildCompanion(npcId, choices.levels);
      }
      PartyManager.AddGold(-offer.fee, false);
    });
    this.#offers.delete(player);
  }

  forget(player: number): void {
    this.#offers.delete(player);
  }
}

/** Gear that needs feats they no longer have goes back in their bag. */
function putAwayUnusable(hero: Creature): void {
  for(const slot of GEAR_SLOTS){
    const item = gearIn(hero, slot);
    if(item && !canCreatureEquipItem(hero, item)) hero.unequipSlot(ModuleCreatureArmorSlot[slot]);
  }
}
