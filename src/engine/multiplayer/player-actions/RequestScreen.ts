import { EngineMode } from "@engine/enums/engine/EngineMode";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import type { AmountQuestion } from "@engine/games/kotor/menu/MenuAmount";
import { showNotice } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import type { PlayerNews, RequestLook, WagerPrompt } from "@engine/multiplayer/player-actions/playerRequest";
import { plain } from "@engine/multiplayer/pazaak/pazaakBoard";
import { GameState } from "@engine/runtime/GameState";

const FIRST_WAGER = 10;

/** Shows this player what others ask of them and how it went, on the host as on a guest. Only the host decides anything. */
export class RequestScreen {
  #look: RequestLook = { serial: 0, question: '' };
  /** The request this player was last asked about. */
  #asked = 0;
  #answer?: () => void;
  #news?: PlayerNews;
  #prompt?: WagerPrompt;
  #wager = FIRST_WAGER;
  #picking?: AmountQuestion;

  constructor(private send: (order: Order) => void){}

  show(look: RequestLook): void {
    if(look.serial !== this.#look.serial) this.#dropQuestion();
    this.#look = look;
  }

  #dropQuestion(): void {
    const { InGameConfirm } = GameState.MenuManager;
    if(this.#answer && InGameConfirm?.isVisible() && InGameConfirm.onOk === this.#answer) InGameConfirm.close();
    this.#answer = undefined;
  }

  /** Enter says yes. Escape says no by itself, as in any such box. */
  #onKey = (e: KeyboardEvent): void => {
    const { InGameConfirm } = GameState.MenuManager;
    if((e.code !== 'Enter' && e.code !== 'NumpadEnter') || e.repeat || !this.#answer || InGameConfirm.onOk !== this.#answer) return;
    e.preventDefault();
    InGameConfirm.BTN_OK.click();
  };

  /** Kept until the player is out of any menu, where it would not be seen. */
  tell(news: PlayerNews): void {
    this.#news = news;
  }

  askWager(prompt: WagerPrompt): void {
    this.#prompt = prompt;
  }

  /** Call every frame. */
  update(): void {
    if(GameState.Mode !== EngineMode.INGAME){
      // Another screen or a conversation has taken over.
      this.#dropWager();
      return;
    }
    if(this.#news){
      const { words, received } = this.#news;
      this.#news = undefined;
      if(received) GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.ITEM_RECEIVED);
      showNotice(words);
    }
    const { InGameConfirm, MenuAmount } = GameState.MenuManager;
    if(!InGameConfirm || InGameConfirm.isVisible() || MenuAmount?.isVisible()) return;
    if(this.#look.serial && this.#asked !== this.#look.serial) this.#ask(this.#look);
    else if(this.#prompt) this.#pickWager(this.#prompt);
  }

  #ask({ serial, question }: RequestLook): void {
    this.#asked = serial;
    const say = (value: number) => () => { if(this.#look.serial === serial) this.send(makeOrder(OrderKind.Answer, { item: serial, value })); };
    this.#answer = say(1);
    GameState.MenuManager.InGameConfirm.addEventListener('keydown', this.#onKey);
    GameState.MenuManager.InGameConfirm.showConfirmString(plain(question), this.#answer, say(0));
  }

  #pickWager({ player, name }: WagerPrompt): void {
    this.#prompt = undefined;
    this.#picking = {
      title: `Pazaak with ${name}`, have: 'You have', most: () => GameState.PartyManager.Gold, least: 0, first: this.#wager, isCredits: true, confirm: 'Wager',
      onPicked: (wager) => {
        this.#wager = wager;
        this.send(makeOrder(OrderKind.Challenge, { value: player, extra: wager }));
      },
    };
    void GameState.MenuManager.askAmount(this.#picking);
  }

  #dropWager(): void {
    const { MenuAmount } = GameState.MenuManager;
    if(MenuAmount?.isAsking(this.#picking)) MenuAmount.close();
    this.#picking = undefined;
  }

  /** The game goes away or is loaded anew. */
  end(): void {
    this.#dropQuestion();
    this.#dropWager();
    this.#look = { serial: 0, question: '' };
    this.#news = this.#prompt = undefined;
    this.#asked = 0;
  }
}
