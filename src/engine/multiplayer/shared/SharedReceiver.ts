import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GFFObject } from "@core/resource/GFFObject";
import { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import { setClientCombatMode } from "@engine/combat/combatEngagement";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import type { Store } from "@engine/module/Store";
import { ownHero } from "@engine/multiplayer/hero/storyParty";
import { RemoteScreen, showGift } from "@engine/multiplayer/multiplayerRole";
import { Planetary } from "@engine/world/Planetary";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import type { OrderCollector } from "@engine/multiplayer/orders/OrderCollector";
import type { ConversationSeat } from "@engine/multiplayer/shared/ConversationSeat";
import { DialogFollower } from "@engine/multiplayer/shared/DialogFollower";
import { decodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody, SharedItem, SharedQueueEntry } from "@engine/multiplayer/shared/sharedEvents";
import { followStandIn } from "@engine/multiplayer/shared/followStandIn";
import { followParty, followRoster } from "@engine/multiplayer/shared/followParty";
import { FadeFollower } from "@engine/multiplayer/shared/ScriptFade";
import { showRestricted, showTokens } from "@engine/multiplayer/shared/scriptState";
import { showArea } from "@engine/multiplayer/shared/sharedArea";
import { showBagNews } from "@engine/multiplayer/shared/bagNews";
import { showInfluence, showInfluenceChange } from "@engine/multiplayer/shared/sharedInfluence";
import { showRooms, showVideoEffect } from "@engine/multiplayer/shared/sharedScenery";
import { SoundFollower } from "@engine/multiplayer/shared/sharedSounds";
import { showLog } from "@engine/multiplayer/shared/sharedLog";
import { showEffects } from "@engine/multiplayer/shared/shownEffects";
import { VisualPlayer } from "@engine/multiplayer/shared/VisualPlayer";
import { GEAR_SLOTS, gearIn } from "@engine/multiplayer/shared/sharedTopics";
import { GameState } from "@engine/runtime/GameState";
import { TalentFeat, TalentSpell } from "@engine/talents";
import { JournalEntry } from "@engine/world/JournalEntry";

const GROWTH_FIELDS = [
  'str', 'dex', 'con', 'int', 'wis', 'cha', 'hitPoints', 'forcePoints', 'skillPoints', 'goodEvil', 'feats', 'skills', 'classes', 'levelStats', 'aiState',
] as const satisfies readonly (keyof Creature)[];

type GearMap = Map<number, number>;

const object = (id: number): GameObject | undefined =>
  id ? GameState.GameObjectManager.GetClientObjectById(id) : undefined;

/** On a guest: keeps the party's belongings, journal, queue and conversation the same as the host's. */
export class SharedReceiver {
  readonly dialog: DialogFollower;
  #visuals = new VisualPlayer();
  #fade = new FadeFollower();
  #sounds = new SoundFollower();
  #items = new Map<number, Item>();
  /** What each party member wore when the host last spoke, slot to item id. */
  #gear = new Map<number, GearMap>();
  #stock?: SharedBody<SharedEvent.Stock>;
  #actions = new Map<number, CombatRoundAction>();
  /** Gear changes take a while (models load), so they run one after another. */
  #work: Promise<void> = Promise.resolve();
  #dressing = 0;
  #ended = false;
  /** A script opened the level-up screen for this player. */
  #owesLevel = false;
  /** Something was named that isn't here; the host is asked for everything again. */
  #missing = false;

  constructor(private collector: OrderCollector, seat: ConversationSeat){
    this.dialog = new DialogFollower(seat);
    for(const item of GameState.InventoryManager.inventory) this.#items.set(item.id, item);
    for(const creature of [...GameState.PartyManager.party, ...(GameState.module?.area?.creatures ?? [])]) if(creature) this.#knowGear(creature);
    for(const creature of GameState.PartyManager.party){
      if(creature) this.#gear.set(creature.id, this.#worn(creature));
    }
  }

  #knowGear(creature: Creature): void {
    for(const slot of GEAR_SLOTS){
      const item = gearIn(creature, slot);
      if(item) this.#items.set(item.id, item);
    }
  }

  #party(body: SharedBody<SharedEvent.Party>): void {
    const { joined, isMissing, ready } = followParty(body);
    if(isMissing) this.#missing = true;
    this.#follow(joined);
    this.#work = this.#work.then(() => ready).then((): void => {}, (e: unknown) => console.error('Multiplayer: could not show a companion', e));
  }

  /** From now on these are looked after as party members, and no one who left. */
  #follow(joined: readonly Creature[]): void {
    for(const creature of joined){
      this.#knowGear(creature);
      this.#gear.set(creature.id, this.#worn(creature));
    }
    const { party } = GameState.PartyManager;
    for(const id of [...this.#gear.keys()]) if(!party.some((c) => c?.id === id)) this.#gear.delete(id);
  }

  /** Call once this player leads the party, as stand-ins take after them. */
  dressStandIns(): void {
    this.#visuals.dressStandIns(GameState.module?.area?.creatures ?? []);
  }

  /** The area is going away; its numbers will soon mean other things. */
  end(): void {
    this.#ended = true;
    this.dialog.stop();
    this.#fade.end();
  }

  apply(kind: number, data: Uint8Array): void {
    switch(kind){
      case SharedEvent.Queue: this.#queue(decodeShared(SharedEvent.Queue, data)); return;
      case SharedEvent.Gear: this.#dress(decodeShared(SharedEvent.Gear, data)); return;
      case SharedEvent.Stock:
        this.#take(decodeShared(SharedEvent.Stock, data));
        for(const item of this.#stock.items) this.#item(item);
        if(!this.#dressing) this.#restock();
        return;
      case SharedEvent.Container: this.#container(decodeShared(SharedEvent.Container, data)); return;
      case SharedEvent.Journal: this.#journal(decodeShared(SharedEvent.Journal, data)); return;
      case SharedEvent.Experience: {
        const { creature, experience } = decodeShared(SharedEvent.Experience, data);
        const member = object(creature) as Creature | undefined;
        if(member) member.experience = experience;
        this.openLevelUp();
        return;
      }
      case SharedEvent.Party: this.#party(decodeShared(SharedEvent.Party, data)); return;
      case SharedEvent.StandIn: {
        const leader = followStandIn(decodeShared(SharedEvent.StandIn, data));
        this.#follow(leader ? [leader] : []);
        return;
      }
      case SharedEvent.Roster: followRoster(decodeShared(SharedEvent.Roster, data)); return;
      case SharedEvent.Dialog: this.dialog.apply(decodeShared(SharedEvent.Dialog, data)); return;
      case SharedEvent.Growth: this.#grow(decodeShared(SharedEvent.Growth, data)); this.openLevelUp(); return;
      case SharedEvent.Screen: this.#screen(decodeShared(SharedEvent.Screen, data)); return;
      case SharedEvent.Reputation:
        for(const { id, towards } of decodeShared(SharedEvent.Reputation, data).sides){
          const faction = GameState.FactionManager.factions.get(id);
          towards.forEach((value, other) => faction?.setReputation(other, value));
        }
        return;
      case SharedEvent.Effects: {
        const { creature, effects } = decodeShared(SharedEvent.Effects, data);
        const member = object(creature) as Creature | undefined;
        if(member) showEffects(member, effects);
        return;
      }
      case SharedEvent.Area: showArea(decodeShared(SharedEvent.Area, data)); return;
      case SharedEvent.Influence: showInfluence(decodeShared(SharedEvent.Influence, data)); return;
      case SharedEvent.InfluenceChange: showInfluenceChange(decodeShared(SharedEvent.InfluenceChange, data)); return;
      case SharedEvent.Log: showLog(decodeShared(SharedEvent.Log, data)); return;
      case SharedEvent.Looks: this.#visuals.looks(decodeShared(SharedEvent.Looks, data)); return;
      case SharedEvent.Flash: this.#visuals.flash(decodeShared(SharedEvent.Flash, data)); return;
      case SharedEvent.Bolt: this.#visuals.bolt(decodeShared(SharedEvent.Bolt, data)); return;
      case SharedEvent.Hit: this.#visuals.hit(decodeShared(SharedEvent.Hit, data)); return;
      case SharedEvent.Sound: this.#visuals.sound(decodeShared(SharedEvent.Sound, data)); return;
      case SharedEvent.Float: this.#visuals.float(decodeShared(SharedEvent.Float, data)); return;
      case SharedEvent.Cast: this.#visuals.cast(decodeShared(SharedEvent.Cast, data)); return;
      case SharedEvent.CastChange: this.#visuals.castChange(decodeShared(SharedEvent.CastChange, data)); return;
      case SharedEvent.BagNews: showBagNews(decodeShared(SharedEvent.BagNews, data)); return;
      case SharedEvent.Gift: {
        const { from, item } = decodeShared(SharedEvent.Gift, data);
        showGift(from, item);
        return;
      }
      case SharedEvent.Credits: {
        const { isTransparent, music } = decodeShared(SharedEvent.Credits, data);
        GameState.MenuManager.MenuCredits.startSequence(isTransparent, music);
        return;
      }
      case SharedEvent.OpenPlace: {
        const { isLeaving, taken } = decodeShared(SharedEvent.OpenPlace, data);
        if(isLeaving){
          GameState.MenuManager.MenuPartySelection.openForGuest(taken);
          return;
        }
        GameState.MenuManager.InGameConfirm?.fromString('The host left a place in the party for you. Open the party screen from your map to choose a companion.');
        return;
      }
      case SharedEvent.Bark: this.#bark(decodeShared(SharedEvent.Bark, data)); return;
      case SharedEvent.BarkLine: GameState.MenuManager.InGameBark.barkFromStringRef(decodeShared(SharedEvent.BarkLine, data).strRef); return;
      case SharedEvent.Tokens: showTokens(decodeShared(SharedEvent.Tokens, data)); return;
      case SharedEvent.Restricted: showRestricted(decodeShared(SharedEvent.Restricted, data)); return;
      case SharedEvent.AreaSound: void this.#sounds.showArea(decodeShared(SharedEvent.AreaSound, data)); return;
      case SharedEvent.SoundObjects: this.#sounds.showObjects(decodeShared(SharedEvent.SoundObjects, data)); return;
      case SharedEvent.Rooms: showRooms(decodeShared(SharedEvent.Rooms, data)); return;
      case SharedEvent.VideoEffect: showVideoEffect(decodeShared(SharedEvent.VideoEffect, data)); return;
      case SharedEvent.NoClicks: GameState.noClickTimer = decodeShared(SharedEvent.NoClicks, data).seconds; return;
      case SharedEvent.MessageBox: {
        const { strRef, icon } = decodeShared(SharedEvent.MessageBox, data);
        // The box can't be sized around a line that is missing from this game's texts.
        if(GameState.TLKManager.GetStringById(strRef)?.Value) GameState.MenuManager.InGameConfirm?.fromStringRef(strRef, undefined, icon);
        return;
      }
      case SharedEvent.Datapad: {
        const [datapad] = this.show([decodeShared(SharedEvent.Datapad, data).item]);
        if(datapad) GameState.MenuManager.MenuDatapad?.openDatapad(datapad);
        return;
      }
      case SharedEvent.Fade: this.#fade.show(decodeShared(SharedEvent.Fade, data));
    }
  }

  #take(stock: SharedBody<SharedEvent.Stock>): void {
    if(this.#stock && stock.gold > this.#stock.gold) GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.CREDITS_RECEIVED);
    this.#stock = stock;
  }

  /** Things of another player that this one may see. */
  show(items: readonly SharedItem[]): Item[] {
    return items.map((item) => this.#item(item)).filter((item): item is Item => !!item);
  }

  /** The item with the host's number, made from its data if it is new or has changed. */
  #item({ id, stack, data }: SharedItem): Item | undefined {
    let item = this.#items.get(id);
    if(data.length){
      // Something this machine made for itself may have taken the number.
      GameState.GameObjectManager.RemoveObjectById(id);
      item = new GameState.Module.Area.Item(new GFFObject(data));
      item.load();
      if(item.id !== id){
        GameState.GameObjectManager.RemoveObjectById(item.id);
        item.id = id;
        GameState.GameObjectManager.RegisterObject(item);
      }
      this.#items.set(id, item);
    }
    if(!item) this.#missing = true;
    item?.setStackSize(stack);
    return item;
  }

  #worn(creature: Creature): GearMap {
    const worn: GearMap = new Map();
    for(const slot of GEAR_SLOTS){
      const item = gearIn(creature, slot);
      if(item) worn.set(ModuleCreatureArmorSlot[slot], item.id);
    }
    return worn;
  }

  #dress({ creature: id, slots }: SharedBody<SharedEvent.Gear>): void {
    const wanted = new Map(slots.map(({ slot, item }) => [slot, this.#item(item)]));
    const known: GearMap = new Map(slots.map(({ slot, item }) => [slot, item.id]));
    if(GameState.PartyManager.party.some((c) => c?.id === id)) this.#gear.set(id, known);
    this.#dressing++;
    this.#work = this.#work.then(async () => {
      const creature = this.#ended ? undefined : object(id) as Creature | undefined;
      if(!creature?.equipment) return;
      for(const slot of GEAR_SLOTS){
        if(this.#ended || creature.destroyed) return;
        const number = ModuleCreatureArmorSlot[slot];
        const item = wanted.get(number);
        if(gearIn(creature, slot) === item) continue;
        if(!item){
          creature.unequipSlot(number);
          continue;
        }
        // One of a stack would be split off as a new item with a number of its own.
        item.setStackSize(1);
        await creature.equipItem(number, item);
      }
    }).catch((e) => console.error('Multiplayer: could not change equipment', e)).then(() => {
      if(--this.#dressing === 0 && !this.#ended) this.#restock();
    });
  }

  /** Changing gear moves items about on this machine too, so the host's list is put back after. */
  #restock(): void {
    const stock = this.#stock;
    if(!stock) return;
    const { PartyManager, InventoryManager } = GameState;
    PartyManager.Gold = stock.gold;
    PartyManager.ChemicalCount = stock.chemicals;
    PartyManager.ComponentCount = stock.components;
    const carried = stock.items.flatMap(({ id, stack }) => {
      const item = this.#items.get(id);
      if(!item) return [];
      item.setStackSize(stack);
      return [item];
    });
    InventoryManager.inventory.splice(0, InventoryManager.inventory.length, ...carried);
    this.#refreshMenus();
  }

  /** Orders for gear this player changed in the equipment screen. */
  collectGear(own: Creature): Order[] {
    // The workbench takes an item off while it is open and puts it back after.
    if(this.#dressing || GameState.MenuManager.MenuUpgrade?.isVisible()) return [];
    const orders: Order[] = [];
    let strayed = false;
    for(const [id, known] of this.#gear){
      const creature = object(id) as Creature | undefined;
      if(!creature) continue;
      const worn = this.#worn(creature);
      const changed = [...new Set([...known.keys(), ...worn.keys()])].filter((slot) => known.get(slot) !== worn.get(slot));
      if(!changed.length) continue;
      this.#gear.set(id, worn);
      if(creature !== own){
        strayed = true;
        continue;
      }
      // Off before on, so a two-handed weapon finds both hands free.
      for(const slot of changed) if(!worn.has(slot)) orders.push(makeOrder(OrderKind.Unequip, { value: slot }));
      for(const slot of changed){
        const wornId = worn.get(slot);
        if(wornId !== undefined) orders.push(makeOrder(OrderKind.Equip, {
          value: slot, item: this.#hostId(creature, slot, wornId), data: new TextEncoder().encode(this.#wornIn(creature, slot)?.getTag() ?? ''),
        }));
      }
    }
    if(this.#missing){
      this.#missing = false;
      orders.push(makeOrder(OrderKind.Resync, { value: 1 }));
    }else if(strayed) orders.push(makeOrder(OrderKind.Resync));
    return orders;
  }

  #wornIn(creature: Creature, slot: number): Item | undefined {
    const name = GEAR_SLOTS.find((n) => ModuleCreatureArmorSlot[n] === slot);
    return name && gearIn(creature, name);
  }

  /** One taken from a stack has a number the host doesn't know; name the stack instead. */
  #hostId(creature: Creature, slot: number, id: number): number {
    if(this.#items.has(id)) return id;
    const worn = this.#wornIn(creature, slot);
    const stack = this.#stock?.items.find((i) => this.#items.get(i.id)?.getTag() === worn?.getTag());
    return stack?.id ?? id;
  }

  #action(entry: SharedQueueEntry, creature: Creature): CombatRoundAction {
    let action = this.#actions.get(entry.serial);
    if(action) return action;
    action = new CombatRoundAction(creature);
    action.actionType = entry.type << 24 >> 24;
    action.target = object(entry.target) as GameObject;
    action.item = this.#items.get(entry.item) as Item;
    if(entry.talent >= 0){
      if(entry.type === CombatActionType.ATTACK_USE_FEAT) action.setFeat(new TalentFeat(entry.talent));
      else if(entry.type === CombatActionType.CAST_SPELL || entry.type === CombatActionType.ITEM_CAST_SPELL){
        action.setSpell(new TalentSpell(entry.talent));
      }
    }
    if(entry.type === CombatActionType.ITEM_CAST_SPELL && action.item?.getIcon?.()) action.iconResRef = action.item.getIcon();
    return action;
  }

  #queue({ creature: id, fighting, current, entries }: SharedBody<SharedEvent.Queue>): void {
    const creature = object(id) as Creature | undefined;
    if(!creature?.combatRound) return;
    const shown = [...current, ...entries].map((entry) => ({ serial: entry.serial, action: this.#action(entry, creature) }));
    this.#actions = new Map(shown.map(({ serial, action }) => [serial, action]));
    creature.combatRound.action = current.length ? shown[0].action : undefined as unknown as CombatRoundAction;
    this.collector.show(creature, shown.slice(current.length));
    if(!!creature.clientCombatMode !== fighting) setClientCombatMode(creature, fighting);
  }

  #container({ object: id, open, items }: SharedBody<SharedEvent.Container>): void {
    if(!open){
      const shown = GameState.MenuManager.MenuContainer;
      if(shown.bVisible && shown.container?.id === id) shown.close();
      return;
    }
    const container = object(id);
    if(!container) return;
    container.inventory = items.map((i) => this.#item(i)).filter((i): i is Item => !!i);
    const menu = GameState.MenuManager.MenuContainer;
    menu.AttachContainer(container);
    if(menu.bVisible) menu.refreshContents();
    else menu.open();
  }

  #grow({ creature: id, data }: SharedBody<SharedEvent.Growth>): void {
    const creature = object(id) as Creature | undefined;
    if(!creature) return;
    const file = GameState.PartyManager.TemplateWithoutObjectIds(new GFFObject(data));
    for(const list of ['Equip_ItemList', 'ItemList']) file.RootNode.removeFieldByLabel(list);
    // Read the way any creature is, then only the rules part is kept.
    const grown = new GameState.Module.Area.Creature(file);
    grown.initProperties();
    for(const field of GROWTH_FIELDS) (creature as unknown as Record<string, unknown>)[field] = grown[field];
    if(grown.id !== id) GameState.GameObjectManager.RemoveObjectById(grown.id);
  }

  /** The story gave their hero a level to take, which has to wait until they play them again. */
  get owesLevel(): boolean {
    return this.#owesLevel;
  }

  /** What a level needs may arrive after the word that one is due. */
  openLevelUp(): void {
    const hero = ownHero() ?? GameState.PartyManager.party[0];
    if(!this.#owesLevel || hero !== GameState.PartyManager.party[0] || !hero?.canLevelUp()) return;
    this.#owesLevel = false;
    GameState.LevelUpManager.showLevelUpGUI(hero);
  }

  #screen(body: SharedBody<SharedEvent.Screen>): void {
    const { MenuManager, PartyManager } = GameState;
    if(body.screen === RemoteScreen.Store){
      const store = object(body.target) as Store | undefined;
      if(!store) return;
      store.inventory = body.stock.map((i) => this.#item(i)).filter((i): i is Item => !!i);
      for(const item of store.inventory) item.setInfinite(body.endless.includes(item.id) ? 1 : 0);
      const menu = MenuManager.MenuStore;
      if(!body.open){
        if(menu.isVisible() && menu.storeObject === store) menu.refreshLists();
        return;
      }
      menu.setStoreObject(store);
      menu.setCustomerObject(PartyManager.party[0]);
      menu.setBonusMarkUp(body.markUp);
      menu.setBonusMarkDown(body.markDown);
      menu.open();
      return;
    }
    if(body.screen === RemoteScreen.GalaxyMap){
      Planetary.SetMask(body.planets);
      Planetary.SetSelectedPlanet(body.planet);
      MenuManager.MenuGalaxyMap.open();
      return;
    }
    if(body.screen === RemoteScreen.LevelUp){
      this.#owesLevel = true;
      this.openLevelUp();
      return;
    }
    for(const item of body.stock) this.#item(item);
    if(body.screen === RemoteScreen.Chemicals){
      MenuManager.MenuChemicals?.open({ character: PartyManager.party[0] });
      return;
    }
    MenuManager.MenuUpgradeSelect.open({
      forcedItem: this.#items.get(body.target), skillCharacter: PartyManager.party[0],
      disableItemCreation: body.noCreate, disableUpgrade: body.noUpgrade, createItemString: body.recipes,
    });
  }

  /** Open menus list the party's things, so they are drawn again when those change. */
  #refreshMenus(): void {
    const { MenuStore, MenuInventory, MenuChemicals, MenuComponent, MenuUpgradeItems } = GameState.MenuManager;
    if(MenuStore?.isVisible()) MenuStore.refreshLists();
    if(MenuInventory?.isVisible()) MenuInventory.populateItemListBox();
    for(const menu of [MenuChemicals, MenuComponent, MenuUpgradeItems]) if(menu?.isVisible()) menu.show();
  }

  #journal({ entries }: SharedBody<SharedEvent.Journal>): void {
    const journal = GameState.JournalManager;
    const before = new Map(journal.Entries.map((e) => [e.plot_id, e]));
    let news = false;
    const next = entries.map(({ plot, state, date, time }) => {
      const old = before.get(plot);
      if(old && old.state === state) return old;
      const entry = new JournalEntry();
      Object.assign(entry, { plot_id: plot, state, date, time, isNew: true });
      entry.load();
      news = true;
      return entry;
    });
    journal.Entries.splice(0, journal.Entries.length, ...next);
    if(news && next.length) journal.journalUpdated(next[next.length - 1]);
  }

  #bark({ resref, entry, screenX, screenY }: SharedBody<SharedEvent.Bark>): void {
    const line = this.dialog.lineOf(resref, entry);
    if(line) GameState.MenuManager.InGameBark.bark(line, screenX, screenY);
  }
}
