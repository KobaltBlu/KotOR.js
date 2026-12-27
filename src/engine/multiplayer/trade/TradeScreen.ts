import { EngineMode } from "@engine/enums/engine/EngineMode";
import { TradeOffer } from "@engine/games/TradeOffer";
import type { Item } from "@engine/module/Item";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { packWork } from "@engine/multiplayer/orders/workOrders";
import type { TradeNews } from "@engine/multiplayer/trade/HostTrade";
import { showTradeNews } from "@engine/multiplayer/trade/tradeNews";
import { TRADE_OFFER, TradeMove, TradeStage } from "@engine/multiplayer/trade/tradeTypes";
import type { TradeLook } from "@engine/multiplayer/trade/tradeTypes";
import { GameState } from "@engine/runtime/GameState";

/** What the trade window shows and what its buttons do. */
export interface TradeDeal {
  readonly partner: string;
  readonly offer: TradeOffer;
  readonly accepted: boolean;
  readonly theirs: readonly Item[];
  readonly theirCredits: number;
  readonly theyAccepted: boolean;
  /** Call after changing `offer`. */
  changed(): void;
  accept(): void;
  leave(): void;
}

/**
 * Shows this player the trade they are in, on the host as on a guest, and
 * passes on what they do. Only the host's side of it decides anything.
 */
export class TradeScreen implements TradeDeal {
  #look?: TradeLook;
  /** The trade this player was last asked about, or shown the window for. */
  #asked = 0;
  #opened = 0;
  #answer?: () => void;
  #isWindowUp = false;
  #news?: TradeNews;
  /** Counts the changes made here; the host's answer to an older one is behind the times. */
  #edit = 0;
  offer = this.#newOffer();

  constructor(private send: (order: Order) => void){}

  #newOffer(): TradeOffer {
    return new TradeOffer(() => GameState.InventoryManager.getNonQuestInventory(), () => GameState.PartyManager.Gold);
  }

  get partner(): string { return this.#look?.partner ?? ''; }
  get theirs(): readonly Item[] { return this.#look?.theirs ?? []; }
  get theirCredits(): number { return this.#look?.theirCredits ?? 0; }
  get theyAccepted(): boolean { return !!this.#look?.theyAccepted && this.#isSettled; }
  get accepted(): boolean { return !!this.#look?.accepted && this.#isSettled; }

  /** The host has the offer as it is shown here. */
  get #isSettled(): boolean {
    return this.#look?.edit === this.#edit;
  }

  #tell(value: TradeMove, fields: Partial<Order> = {}): void {
    if(this.#look) this.send(makeOrder(OrderKind.Trade, { ...fields, value, item: this.#look.serial }));
  }

  changed(): void {
    this.#tell(TradeMove.Offer, { data: packWork(TRADE_OFFER, { edit: ++this.#edit, items: this.offer.entries, credits: this.offer.credits }) });
  }

  accept(): void {
    // A change that is still on its way will make a new revision.
    if(this.#look && this.#isSettled) this.#tell(TradeMove.Accept, { extra: this.#look.revision });
  }

  leave(): void {
    if(this.#look?.stage === TradeStage.Trading) this.#tell(TradeMove.Leave);
  }

  show(look: TradeLook): void {
    const isNew = look.serial !== this.#look?.serial;
    this.#look = look;
    if(isNew){
      this.#edit = 0;
      this.offer = this.#newOffer();
    }
    if(this.#isSettled) this.offer.load(look.items, look.credits);
    if(look.stage !== TradeStage.Asked) this.#dropQuestion();
    if(look.stage !== TradeStage.Trading) this.#closeWindow();
    else if(this.#isWindowUp) GameState.MenuManager.MenuTrade?.refresh();
  }

  #dropQuestion(): void {
    const { InGameConfirm } = GameState.MenuManager;
    if(this.#answer && InGameConfirm?.isVisible() && InGameConfirm.onOk === this.#answer) InGameConfirm.close();
    this.#answer = undefined;
  }

  #closeWindow(): void {
    const wasUp = this.#isWindowUp;
    this.#isWindowUp = false;
    const { MenuTrade } = GameState.MenuManager;
    if(wasUp && MenuTrade?.isVisible()) MenuTrade.close();
  }

  /** How a trade went. Kept until the player is out of any menu, where it would not be seen. */
  tell(news: TradeNews): void {
    this.#news = news;
  }

  /** Call every frame. */
  update(): void {
    if(this.#news && GameState.Mode === EngineMode.INGAME){
      showTradeNews(this.#news);
      this.#news = undefined;
    }
    const look = this.#look;
    if(!look) return;
    if(look.stage === TradeStage.Asked) this.#ask(look);
    if(look.stage !== TradeStage.Trading) return;
    if(this.#opened !== look.serial){
      this.#opened = look.serial;
      void this.#openWindow(look.serial);
    }else if(this.#isWindowUp && !GameState.MenuManager.MenuTrade?.isVisible()){
      // Closed by its button, or by whatever closed every window.
      this.#isWindowUp = false;
      this.leave();
    }
  }

  /** Once nothing else needs the player's attention. */
  #ask({ serial, partner }: TradeLook): void {
    const { InGameConfirm } = GameState.MenuManager;
    if(this.#asked === serial || GameState.Mode !== EngineMode.INGAME || !InGameConfirm || InGameConfirm.isVisible()) return;
    this.#asked = serial;
    const isStill = () => this.#look?.serial === serial;
    this.#answer = () => { if(isStill()) this.#tell(TradeMove.Yes); };
    InGameConfirm.showConfirmString(`${partner} would like to trade with you.\n\nTrade now?`, this.#answer, () => { if(isStill()) this.#tell(TradeMove.No); });
  }

  async #openWindow(serial: number): Promise<void> {
    const hasWindow = await GameState.MenuManager.openTrade(this);
    if(this.#look?.serial !== serial || this.#look.stage !== TradeStage.Trading){
      const { MenuTrade } = GameState.MenuManager;
      if(hasWindow && !this.#isWindowUp && MenuTrade?.isVisible()) MenuTrade.close();
      return;
    }
    if(hasWindow){
      this.#isWindowUp = true;
      return;
    }
    this.leave();
    GameState.MenuManager.InGameConfirm?.fromString('Trading needs the multiplayer mod, which is not installed here.');
  }

  /** The game goes away or is loaded anew. */
  end(): void {
    this.#dropQuestion();
    this.#closeWindow();
    this.#look = undefined;
    this.#news = undefined;
    this.#asked = this.#opened = this.#edit = 0;
  }
}
