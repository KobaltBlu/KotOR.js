import { InventoryDisturbType } from "@core/enums/nwscript/InventoryDisturbType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import type { Item } from "@engine/module/Item";
import { decodeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { LevelUpManager } from "@engine/managers/LevelUpManager";
import { breakDownItem, CraftKind, craftItem } from "@engine/multiplayer/orders/craftItem";
import { trainHero } from "@engine/multiplayer/hero/jediTraining";
import { raiseLevel } from "@engine/multiplayer/orders/raiseLevel";
import { upgradeItem } from "@engine/multiplayer/orders/upgradeItem";
import { LEVEL_CHOICES, RESPEC_CHOICES, unpackWork, UPGRADE_CHOICES } from "@engine/multiplayer/orders/workOrders";
import type { RespecChoices } from "@engine/multiplayer/orders/workOrders";
import { withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { isItem } from "@engine/module/guards/isItem";
import { RemoteScreen } from "@engine/multiplayer/multiplayerRole";
import { Planetary } from "@engine/world/Planetary";
import type { RemoteScreenRequest } from "@engine/multiplayer/multiplayerRole";
import { buyFromStore, sellToStore, StoreBuySellFlag } from "@engine/items/storeTrade";
import type { Store } from "@engine/module/Store";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { contentsKey, takeFrom } from "@engine/multiplayer/orders/takeFrom";
import { runOrder } from "@engine/multiplayer/orders/runOrder";
import type { Guest } from "@engine/multiplayer/session/HostSession";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { shareItem } from "@engine/multiplayer/shared/sharedTopics";
import { TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import type { QueueSerials } from "@engine/multiplayer/shared/QueueSerials";
import { GameState } from "@engine/runtime/GameState";

/** Metres a guest's character may be from a container and still reach into it. */
const CONTAINER_REACH = 8;
/** Metres from the middle of a door, the widest of which let several people through at once. */
const DOOR_REACH = 5;

/** What is in it, for one guest, and what they were last told of that. */
interface OpenContainer {
  container: GameObject;
  shown: string;
}

const isCombatScript = (value: number): boolean => Object.values(GameState.TwoDAManager.datatables.get('aiscripts')?.rows ?? {})
  .some((row) => parseInt((row as Record<string, string>).AISTATE ?? (row as Record<string, string>).aistate) === value);

const inTheHostsHands = (container: GameObject): boolean => {
  const menu = GameState.MenuManager.MenuContainer;
  return !!menu?.bVisible && menu.container === container;
};

interface Desk {
  creatureOf(playerId: number): Creature | undefined;
  /** Sends the party's things to this player again. */
  resend(playerId: number, withItems: boolean): void;
  share(guest: Guest, kind: SharedEvent, data: Uint8Array): void;
  bagOf(playerId: number): Bag | undefined;
  /** Items this player already has. */
  known(playerId: number): Map<number, string>;
  talk(playerId: number, move: TalkMove, reply: number): void;
  pazaak(playerId: number, order: Order): void;
  askToSave(guest: Guest): void;
  askToLeave(playerId: number): void;
  askToTravel(playerId: number, planet: number): void;
  pickCompanion(playerId: number, npcId: number): void;
  play(playerId: number, creature: number): void;
  playerAction(playerId: number, creature: number, action: string): void;
  trade(playerId: number, order: Order): void;
  answer(playerId: number, request: number, isYes: boolean): void;
  respec(playerId: number, choices: RespecChoices): void;
  challenge(playerId: number, rival: number, wager: number): void;
  sawTip(playerId: number, id: number): void;
  /** Hands something from the bag in use to another player. */
  give(from: number, item: Item | undefined, to: number, count: number): void;
  /** Hands credits of the player whose bag is in use to another. */
  giveCredits(from: number, amount: number, to: number): void;
}

/** On the host: carries out what guests ask for, one guest at a time and only for their own character. */
export class GuestOrders {
  #containers = new Map<number, OpenContainer>();
  /** The shop or workbench each guest was last let into. */
  #screens = new Map<number, RemoteScreenRequest>();
  /** What each guest was last told of the shop they are in. */
  #stock = new Map<number, string>();

  constructor(private serials: QueueSerials, private desk: Desk){}

  openContainer(guest: Guest, container: GameObject): void {
    this.#containers.set(guest.id, { container, shown: '' });
    this.#showContainer(guest);
  }

  isInUse(container: GameObject): boolean {
    return [...this.#containers.values()].some((open) => open.container === container);
  }

  /** Everyone looking into a container sees what the others take. */
  refreshContainers(guests: readonly Guest[]): void {
    for(const guest of guests){
      const open = this.#containers.get(guest.id);
      if(!open) continue;
      if(open.container.destroyed){
        this.#containers.delete(guest.id);
        this.desk.share(guest, SharedEvent.Container, encodeShared(SharedEvent.Container, { object: open.container.id, open: false, items: [] }));
      }else if(contentsKey(open.container.inventory as Item[]) !== open.shown){
        this.#showContainer(guest);
      }
    }
  }

  openScreen(guest: Guest, request: RemoteScreenRequest): void {
    this.#screens.set(guest.id, request);
    this.#showScreen(guest, request, true);
  }

  #showScreen(guest: Guest, request: RemoteScreenRequest, open: boolean): void {
    const store = request.screen === RemoteScreen.Store ? this.#store(request) : undefined;
    const target = request.screen === RemoteScreen.Workbench && request.target ? GameState.GameObjectManager.GetClientObjectById(request.target) : undefined;
    const known = this.desk.known(guest.id);
    if(store) this.#stock.set(guest.id, contentsKey(store.inventory as Item[]));
    this.desk.share(guest, SharedEvent.Screen, encodeShared(SharedEvent.Screen, {
      screen: request.screen, open, target: request.target ?? 0, markUp: request.markUp ?? 0, markDown: request.markDown ?? 0,
      noCreate: !!request.noCreate, noUpgrade: !!request.noUpgrade, recipes: request.recipes ?? '',
      // The one item to work on may be new to them.
      stock: (store?.inventory ?? [target].filter(isItem)).map((item) => shareItem(item as Item, known)),
      endless: (store?.inventory ?? []).filter((item) => item.isInfinite()).map((item) => item.id),
      planets: request.screen === RemoteScreen.GalaxyMap ? Planetary.GetMask() : 0, planet: Planetary.selectedIndex ?? -1,
    }));
  }

  /** Everyone in a shop sees what the others buy and sell. */
  refreshShops(guests: readonly Guest[]): void {
    for(const guest of guests){
      const request = this.#screens.get(guest.id);
      const store = request?.screen === RemoteScreen.Store ? this.#store(request) : undefined;
      if(request && store && contentsKey(store.inventory as Item[]) !== this.#stock.get(guest.id)) this.#showScreen(guest, request, false);
    }
  }

  #store(request: RemoteScreenRequest): Store | undefined {
    return GameState.GameObjectManager.GetClientObjectById(request.target ?? 0) as Store | undefined;
  }

  /** The guest left, or is in another area, so whatever was open is behind them. */
  forget(playerId: number): void {
    this.#close(playerId);
    this.#screens.delete(playerId);
  }

  /** Runs an order. Returns why not, if it is refused. */
  run(guest: Guest, kind: number, data: Uint8Array): string | undefined {
    const order = decodeOrder(kind, data);
    if(!order) return 'The host\'s game doesn\'t know that order';
    try{
      withBag(this.desk.bagOf(guest.id), () => this.#run(guest, order));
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
      case OrderKind.ChooseReply: this.desk.talk(guest.id, TalkMove.Reply, order.value); return;
      case OrderKind.SkipLine: this.desk.talk(guest.id, TalkMove.Skip, -1); return;
      case OrderKind.AbortTalk: this.desk.talk(guest.id, TalkMove.Leave, -1); return;
      case OrderKind.Give:
        this.desk.give(guest.id, GameState.InventoryManager.inventory.find((i: Item) => i.id === order.item), order.value, order.extra);
        return;
      case OrderKind.GiveCredits: this.desk.giveCredits(guest.id, order.extra, order.value); return;
      case OrderKind.PlayerAction: this.desk.playerAction(guest.id, order.target, new TextDecoder().decode(order.data)); return;
      case OrderKind.Trade: this.desk.trade(guest.id, order); return;
      case OrderKind.Answer: this.desk.answer(guest.id, order.item, order.value === 1); return;
      case OrderKind.Respec: this.desk.respec(guest.id, unpackWork(RESPEC_CHOICES, order.data)); return;
      case OrderKind.Challenge: this.desk.challenge(guest.id, order.value, order.extra); return;
      case OrderKind.SawTip: this.desk.sawTip(guest.id, order.value); return;
      case OrderKind.Pazaak: this.desk.pazaak(guest.id, order); return;
      case OrderKind.AskToSave: this.desk.askToSave(guest); return;
      case OrderKind.AskToLeave: this.desk.askToLeave(guest.id); return;
      case OrderKind.PickCompanion: this.desk.pickCompanion(guest.id, order.value); return;
      case OrderKind.Play: this.desk.play(guest.id, order.target); return;
      case OrderKind.TakeAll:
      case OrderKind.TakeItem:
      case OrderKind.GiveItem:
      case OrderKind.CloseContainer: this.#useContainer(guest, order); return;
    }
    const creature = this.desk.creatureOf(guest.id);
    if(!creature) throw new OrderRefused('You are only watching');
    if(this.#work(guest, creature, order)) return;
    if(order.kind === OrderKind.Exit){
      const door = GameState.module?.area?.doors.find((d) => d.id === order.target);
      if(door && door.position.distanceTo(creature.position) <= DOOR_REACH) door.transitNPC(creature);
      return;
    }
    if(GameState.CutsceneManager.active) throw new OrderRefused('Wait until the conversation is over');
    runOrder(creature, order, (serial) => creature.combatRound?.scheduledActionList.find((a) => this.serials.of(a) === serial));
  }

  /** Shops, workbenches and new levels. False when the order is something else. */
  #work(guest: Guest, creature: Creature, order: Order): boolean {
    const request = this.#screens.get(guest.id);
    const carried = () => {
      const item = GameState.InventoryManager.getNonQuestInventory().find((i: Item) => i.id === order.item);
      if(!item) throw new OrderRefused('You no longer have that item');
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
      case OrderKind.CombatScript:
        if(order.target !== creature.id) throw new OrderRefused('That is not your character');
        if(!isCombatScript(order.value)) throw new OrderRefused('The host\'s game doesn\'t know that script');
        creature.aiState = order.value;
        return true;
      case OrderKind.Train: trainHero(creature, order.value); return true;
      case OrderKind.Buy:
      case OrderKind.Sell: {
        const store = request?.screen === RemoteScreen.Store ? this.#store(request) : undefined;
        if(!request || !store) throw new OrderRefused('You are not at a store');
        if(order.kind === OrderKind.Buy){
          const item = store.inventory.find((i: Item) => i.id === order.item);
          if(!item) throw new OrderRefused('That has been sold');
          if(store.buySellFlag === StoreBuySellFlag.SELL_ONLY || !buyFromStore(store, item, request.markUp)) throw new OrderRefused('You can\'t afford that');
        }else{
          if(store.buySellFlag === StoreBuySellFlag.BUY_ONLY) throw new OrderRefused('This store buys nothing');
          sellToStore(store, carried(), request.markDown);
        }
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
      case OrderKind.Travel:
        if(request?.screen !== RemoteScreen.GalaxyMap) throw new OrderRefused('You are not at a galaxy map');
        this.desk.askToTravel(guest.id, order.value);
        return true;
      default: return false;
    }
  }

  #useContainer(guest: Guest, order: Order): void {
    const container = this.#containers.get(guest.id)?.container;
    const creature = this.desk.creatureOf(guest.id);
    if(!container || !creature) return;
    if(order.kind === OrderKind.CloseContainer || container.destroyed){
      this.#close(guest.id, creature);
      return;
    }
    if(container.position.distanceTo(creature.position) > CONTAINER_REACH) throw new OrderRefused('That is too far away');
    const contents = container.inventory as Item[];
    if(order.kind === OrderKind.TakeAll){
      takeFrom(container, contents, contents.slice(), creature);
      this.#close(guest.id, creature);
      return;
    }
    if(order.kind === OrderKind.TakeItem){
      const wanted = contents.find((i) => i.id === order.item);
      if(!wanted) throw new OrderRefused('That is already gone');
      takeFrom(container, contents, [wanted], creature);
      return;
    }
    const item = GameState.InventoryManager.getNonQuestInventory().find((i: Item) => i.id === order.item);
    if(!item) throw new OrderRefused('You no longer have that item');
    const count = Math.min(Math.max(1, order.value), item.getStackSize());
    GameState.InventoryManager.removeItem(item, count);
    const given = item.clone();
    given.setStackSize(count);
    if(contents !== container.inventory){
      given.load();
      GameState.GameObjectManager.RegisterObject(given);
      contents.push(given);
      return;
    }
    const stored = (container as GameObject & { addItem(item: Item): Item | undefined }).addItem(given) || given;
    if(isPlaceable(container)) container.signalInventoryDisturbed(InventoryDisturbType.ADDED, stored, creature);
  }

  /** It shuts once nobody is looking into it any more. */
  #close(playerId: number, creature = this.desk.creatureOf(playerId)): void {
    const container = this.#containers.get(playerId)?.container;
    this.#containers.delete(playerId);
    if(!creature || !isPlaceable(container) || container.destroyed || container.area !== GameState.module?.area) return;
    if(!this.isInUse(container) && !inTheHostsHands(container)) container.close(creature);
  }

  #showContainer(guest: Guest): void {
    const open = this.#containers.get(guest.id);
    if(!open) return;
    const known = this.desk.known(guest.id);
    const contents = open.container.inventory as Item[];
    open.shown = contentsKey(contents);
    const items = contents.map((item) => shareItem(item, known));
    this.desk.share(guest, SharedEvent.Container, encodeShared(SharedEvent.Container, { object: open.container.id, open: true, items }));
  }
}
