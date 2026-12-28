import { listNames } from "@engine/multiplayer/shared/ConversationSeat";
import { GameState } from "@engine/runtime/GameState";

/** Seconds before the host is offered to go on; most players arrive sooner. */
const OFFER_AFTER = 5;

/** Holds the start of an area until everyone has loaded it, or the host will not wait any longer. */
export class ArrivalWait<Area> {
  #area?: Area;
  #since = 0;
  #late: string[] = [];
  #goesOn = false;
  #offer?: () => void;

  constructor(private now: () => number){}

  /** The waiting begins anew, as after a movie: guests load the area once it is over. */
  restart(): void {
    this.#since = this.now();
  }

  /** `late` are the players still on their way. Returns what to tell the host, or nothing once the area may start. */
  hold(area: Area, late: string[]): string {
    if(this.#area !== area){
      this.#area = area;
      this.#goesOn = false;
      this.restart();
    }
    this.#late = this.#goesOn ? [] : late;
    if(this.#late.length) return `Waiting for ${listNames(this.#late)}.`;
    this.#area = undefined;
    return '';
  }

  /** Call every frame. Asks the host once the wait gets long. */
  update(): void {
    const { InGameConfirm, activeModals } = GameState.MenuManager;
    const isShown = !!this.#offer && InGameConfirm.isVisible() && InGameConfirm.onOk === this.#offer;
    if(this.#area === undefined || !this.#late.length){
      if(isShown) InGameConfirm.close();
      this.#offer = undefined;
      return;
    }
    if(isShown || activeModals.length || this.now() - this.#since < OFFER_AFTER) return;
    InGameConfirm.fromString(`Waiting for ${listNames(this.#late)} to load the area.\n\nPress OK to start without them. They come in when they are ready.`.replace(/[<>]/g, ''));
    this.#offer = InGameConfirm.onOk = () => { this.#goesOn = true; };
  }

  /** The area is left, or everyone else is gone. */
  end(): void {
    this.#area = undefined;
    this.update();
  }
}
