import { ConversationState } from "@core/enums/dialog/ConversationState";
import { InventoryDisturbType } from "@core/enums/nwscript/InventoryDisturbType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import type { Item } from "@engine/module/Item";
import { decodeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { LevelUpManager } from "@engine/managers/LevelUpManager";
import { breakDownItem, CraftKind, craftItem } from "@engine/multiplayer/orders/craftItem";
import { raiseLevel } from "@engine/multiplayer/orders/raiseLevel";
import { upgradeItem } from "@engine/multiplayer/orders/upgradeItem";
import { LEVEL_CHOICES, unpackWork, UPGRADE_CHOICES } from "@engine/multiplayer/orders/workOrders";
import { RemoteScreen } from "@engine/multiplayer/multiplayerRole";
import type { RemoteScreenRequest } from "@engine/multiplayer/multiplayerRole";
import { buyFromStore, sellToStore, StoreBuySellFlag } from "@engine/items/storeTrade";
import type { Store } from "@engine/module/Store";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { runOrder } from "@engine/multiplayer/orders/runOrder";
import type { Guest } from "@engine/multiplayer/session/HostSession";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { shareItem } from "@engine/multiplayer/shared/sharedTopics";
import type { QueueSerials } from "@engine/multiplayer/shared/QueueSerials";
import { GameState } from "@engine/runtime/GameState";

/** Metres a guest's character may be from a container and still reach into it. */
const CONTAINER_REACH = 8;

interface Desk {
  creatureOf(playerId: number): Creature | undefined;
  /** Sends the party's things to this player again. */
  resend(playerId: number, withItems: boolean): void;
  share(guest: Guest, kind: SharedEvent, data: Uint8Array): void;
  /** Items this player already has. */
  known(playerId: number): Map<number, string>;
}

/** On the host: carries out what guests ask for, one guest at a time and only for their own character. */
export class GuestOrders {
  #containers = new Map<number, GameObject>();
  /** The shop or workbench each guest was last let into. */
  #screens = new Map<number, RemoteScreenRequest>();

  constructor(private serials: QueueSerials, private desk: Desk){}

  openContainer(guest: Guest, container: GameObject): void {
    this.#containers.set(guest.id, container);
    this.#showContainer(guest, container);
  }

  openScreen(guest: Guest, request: RemoteScreenRequest): void {
    this.#screens.set(guest.id, request);
    this.#showScreen(guest, request, true);
  }

  #showScreen(guest: Guest, request: RemoteScreenRequest, open: boolean): void {
    const store = request.screen === RemoteScreen.Store ? this.#store(request) : undefined;
    const known = this.desk.known(guest.id);
    this.desk.share(guest, SharedEvent.Screen, encodeShared(SharedEvent.Screen, {
      screen: request.screen, open, target: request.target ?? 0, markUp: request.markUp ?? 0, markDown: request.markDown ?? 0,
      noCreate: !!request.noCreate, noUpgrade: !!request.noUpgrade, recipes: request.recipes ?? '',
      stock: (store?.inventory ?? []).map((item) => shareItem(item, known)),
    }));
  }

  #store(request: RemoteScreenRequest): Store | undefined {
    return GameState.GameObjectManager.GetClientObjectById(request.target ?? 0) as Store | undefined;
  }

  /** The guest left for another area, so whatever was open is behind them. */
  forget(playerId: number): void {
    this.#containers.delete(playerId);
    this.#screens.delete(playerId);
  }

  /** Runs an order. Returns why not, if it is refused. */
  run(guest: Guest, kind: number, data: Uint8Array): string | undefined {
    const order = decodeOrder(kind, data);
    if(!order) return 'The host\'s game doesn\'t know that order';
    try{
      this.#run(guest, order);
      return undefined;
    }catch(e){
      if(e instanceof OrderRefused) return e.message;
      console.error('Multiplayer: an order failed', OrderKind[order.kind], e);
      return 'That didn\'t work';
    }
  }

  #run(guest: Guest, order: Order): void {
    switch(order.kind){
      case OrderKind.Resync: this.desk.resend(guest.id, order.value === 1); return;
      case OrderKind.ChooseReply:
      case OrderKind.SkipLine:
      case OrderKind.AbortTalk: this.#talk(guest, order); return;
      case OrderKind.TakeAll:
      case OrderKind.GiveItem:
      case OrderKind.CloseContainer: this.#useContainer(guest, order); return;
    }
    const creature = this.desk.creatureOf(guest.id);
    if(!creature) throw new OrderRefused('You are only watching');
    if(this.#work(guest, creature, order)) return;
    if(GameState.CutsceneManager.active) throw new OrderRefused('Wait until the conversation is over');
    runOrder(creature, order, (serial) => creature.combatRound?.scheduledActionList.find((a) => this.serials.of(a) === serial));
  }

  /** Shops, workbenches and new levels. False when the order is something else. */
  #work(guest: Guest, creature: Creature, order: Order): boolean {
    const request = this.#screens.get(guest.id);
    const carried = () => {
      const item = GameState.InventoryManager.getNonQuestInventory().find((i: Item) => i.id === order.item);
      if(!item) throw new OrderRefused('The party no longer has that item');
      return item;
    };
    switch(order.kind){
      case OrderKind.LevelUp:
        if(order.target !== creature.id) throw new OrderRefused('That is not your character');
        raiseLevel(creature, unpackWork(LEVEL_CHOICES, order.data));
        return true;
      case OrderKind.AutoLevelUp:
        if(order.target !== creature.id) throw new OrderRefused('That is not your character');
        LevelUpManager.autoLevelUp(creature);
        return true;
      case OrderKind.Buy:
      case OrderKind.Sell: {
        const store = request?.screen === RemoteScreen.Store ? this.#store(request) : undefined;
        if(!request || !store) throw new OrderRefused('You are not at a store');
        if(order.kind === OrderKind.Buy){
          const item = store.inventory.find((i: Item) => i.id === order.item);
          if(!item) throw new OrderRefused('That has been sold');
          if(store.buySellFlag === StoreBuySellFlag.SELL_ONLY || !buyFromStore(store, item, request.markUp)) throw new OrderRefused('The party can\'t afford that');
        }else{
          if(store.buySellFlag === StoreBuySellFlag.BUY_ONLY) throw new OrderRefused('This store buys nothing');
          sellToStore(store, carried(), request.markDown);
        }
        this.#showScreen(guest, request, false);
        return true;
      }
      case OrderKind.Upgrade:
        if(request?.screen !== RemoteScreen.Workbench || request.noUpgrade) throw new OrderRefused('You are not at a workbench');
        upgradeItem(order.item, unpackWork(UPGRADE_CHOICES, order.data));
        return true;
      case OrderKind.Craft:
      case OrderKind.Breakdown: {
        const needed = order.extra === CraftKind.Chemicals ? RemoteScreen.Chemicals : RemoteScreen.Workbench;
        if(request?.screen !== needed || request.noCreate) throw new OrderRefused('You are not at a workbench');
        const kind = order.extra === CraftKind.Chemicals ? CraftKind.Chemicals : CraftKind.Components;
        if(order.kind === OrderKind.Craft) craftItem(creature, kind, order.value, request.recipes);
        else breakDownItem(creature, kind, carried());
        return true;
      }
      default: return false;
    }
  }

  /** Only the player whose character is talking runs the conversation. */
  #talk(guest: Guest, order: Order): void {
    const cutscene = GameState.CutsceneManager;
    const creature = this.desk.creatureOf(guest.id);
    // A line that has just ended, or someone else's to skip: nothing to undo.
    if(!cutscene.active || !creature) return;
    if(cutscene.listener !== creature && cutscene.owner !== creature) return;
    if(order.kind === OrderKind.SkipLine) cutscene.playerSkipEntry(cutscene.currentEntry);
    else if(order.kind === OrderKind.AbortTalk) cutscene.endConversation(true);
    else if(cutscene.state === ConversationState.WAITING_FOR_PC_CHOICE){
      const reply = cutscene.currentReplies[order.value];
      if(reply) cutscene.onReplySelect(reply);
    }
  }

  #useContainer(guest: Guest, order: Order): void {
    const container = this.#containers.get(guest.id);
    const creature = this.desk.creatureOf(guest.id);
    if(!container || !creature) return;
    if(order.kind === OrderKind.CloseContainer || container.destroyed){
      this.#close(guest, container, creature);
      return;
    }
    if(container.position.distanceTo(creature.position) > CONTAINER_REACH) throw new OrderRefused('That is too far away');
    if(order.kind === OrderKind.TakeAll){
      (container as GameObject & { retrieveInventory(): void }).retrieveInventory();
      this.#close(guest, container, creature);
      return;
    }
    const item = GameState.InventoryManager.getNonQuestInventory().find((i: Item) => i.id === order.item);
    if(!item) throw new OrderRefused('The party no longer has that item');
    const count = Math.min(Math.max(1, order.value), item.getStackSize());
    GameState.InventoryManager.removeItem(item, count);
    const given = item.clone();
    given.setStackSize(count);
    const stored = (container as GameObject & { addItem(item: Item): Item | undefined }).addItem(given) || given;
    if(isPlaceable(container)) container.signalInventoryDisturbed(InventoryDisturbType.ADDED, stored, creature);
    this.#showContainer(guest, container);
  }

  #close(guest: Guest, container: GameObject, creature: Creature): void {
    this.#containers.delete(guest.id);
    if(isPlaceable(container) && !container.destroyed) container.close(creature);
  }

  #showContainer(guest: Guest, container: GameObject): void {
    const known = this.desk.known(guest.id);
    const items = (container.inventory as Item[]).map((item) => shareItem(item, known));
    this.desk.share(guest, SharedEvent.Container, encodeShared(SharedEvent.Container, { object: container.id, items }));
  }
}
