import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GameMenu, GUIControl } from "@engine/gui";
import type { Creature } from "@engine/module/creature/Creature";

/** KotOR's crew areas: the Ebon Hawk, its attacked version and the Taris hideout. */
const CREW_MODULES = ['ebo_m12aa', 'ebo_m40ad', 'tar_m02af'];

const CREW_SLOTS = 9;
/** The leader rather than a companion. */
const LEADER = -1;
const UNSET = -2;

/**
 * Picks whose sheet a character screen shows. Aboard the Ebon Hawk and in the
 * Taris hideout KotOR's screens go through every companion standing in the
 * area without changing the leader; elsewhere they show the leader.
 */
export class CrewSwitcher {
  /** The companion on show, or the leader. */
  shown = LEADER;
  /** Who the two change buttons would show. */
  first = UNSET;
  second = UNSET;

  isActive(): boolean {
    return GameState.GameKey !== GameEngineType.TSL
      && CREW_MODULES.includes(String(GameState.module?.filename ?? '').toLowerCase());
  }

  /** Back to the leader, as when a screen opens. */
  reset(): void {
    this.shown = LEADER;
    this.first = UNSET;
    this.second = UNSET;
  }

  /** The crew member on show, or nobody while it is the leader. */
  crewMember(): Creature | undefined {
    return this.isActive() && this.shown >= 0 ? this.creatureOf(this.shown) : undefined;
  }

  /** The character on show. */
  creature(): Creature {
    return this.crewMember() ?? GameState.PartyManager.party[0];
  }

  private creatureOf(value: number): Creature | undefined {
    if(value === LEADER) return GameState.PartyManager.party[0];
    if(value < 0 || !GameState.PartyManager.IsAvailable(value)) return undefined;
    return GameState.PartyManager.findSpawnedNPC(value);
  }

  /** The nearest crew member from `from` towards `to` who is here and not on show. */
  private find(from: number, to: number): number {
    const step = from <= to ? 1 : -1;
    for(let slot = from; slot !== to + step; slot += step){
      if(slot >= 0 && slot < CREW_SLOTS && slot !== this.shown && this.creatureOf(slot)) return slot;
    }
    return UNSET;
  }

  /** With more than two companions the side arrows bring up the others. */
  hasMore(): boolean {
    let available = 0;
    for(let slot = 0; slot < CREW_SLOTS; slot++){
      if(GameState.PartyManager.IsAvailable(slot)) available++;
    }
    return available > 2;
  }

  /** Choose who the change buttons offer: the next two after the one on show, then the leader. */
  refresh(): void {
    const start = Math.max(0, this.first === UNSET ? this.shown + 1 : this.first);
    const found: number[] = [];
    const collect = (from: number, to: number) => {
      for(let slot = from; slot <= to && found.length < 2; slot++){
        if(slot !== this.shown && this.creatureOf(slot)) found.push(slot);
      }
    };
    collect(start, CREW_SLOTS - 1);
    if(this.shown !== LEADER && found.length < 2) found.push(LEADER);
    collect(0, start - 1);
    this.first = found[0] ?? UNSET;
    this.second = found[1] ?? UNSET;
  }

  /** A change button was pressed. False when nobody is behind it. */
  pick(button: 1 | 2): boolean {
    const value = button === 1 ? this.first : this.second;
    if(value === UNSET || !this.creatureOf(value)) return false;
    if(!this.hasMore()) this.first = UNSET;
    else if(button === 1) this.first = this.second;
    this.shown = value;
    this.refresh();
    return true;
  }

  /** Bring up the companion before the two on offer. */
  scrollLeft(): void {
    if(this.first === UNSET) return;
    const old = this.first;
    const before = old > 0 ? this.find(old - 1, 0) : UNSET;
    if(before !== UNSET) this.first = before;
    else if(old !== LEADER && this.shown !== LEADER && this.second !== LEADER) this.first = LEADER;
    else{
      const wrapped = old < CREW_SLOTS - 1 ? this.find(CREW_SLOTS - 1, old + 1) : UNSET;
      if(wrapped !== UNSET) this.first = wrapped;
    }
    this.second = old;
  }

  /** Bring up the companion after the two on offer. */
  scrollRight(): void {
    if(this.second === UNSET) return;
    const old = this.second;
    const after = old < CREW_SLOTS - 1 ? this.find(old + 1, CREW_SLOTS - 1) : UNSET;
    if(after !== UNSET) this.second = after;
    else if(old !== LEADER && this.shown !== LEADER) this.second = LEADER;
    else{
      const wrapped = old > 0 ? this.find(0, old - 1) : UNSET;
      if(wrapped !== UNSET) this.second = wrapped;
    }
    this.first = old;
  }

  /** The change-character key: the next one here, and after the last the leader again. */
  next(): void {
    const slot = this.shown < CREW_SLOTS - 1 ? this.find(this.shown + 1, CREW_SLOTS - 1) : UNSET;
    this.shown = slot === UNSET ? LEADER : slot;
    this.refresh();
  }

  /** Wire a screen's change buttons, and its side arrows where the layout has them. */
  bind(menu: GameMenu, onChange: () => void): void {
    const change = (name: string, button: 1 | 2) => {
      menu.getControlByName(name)?.addEventListener('click', (e: any) => {
        if(!this.isActive()) return;
        e?.stopPropagation?.();
        if(this.pick(button)) onChange();
      });
    };
    change('BTN_CHANGE1', 1);
    change('BTN_CHANGE2', 2);
    const scroll = (name: string, move: () => void) => {
      menu.getControlByName(name)?.addEventListener('click', (e: any) => {
        e?.stopPropagation?.();
        if(!this.isActive()) return;
        move();
        this.draw(menu);
      });
    };
    scroll('BTN_CHARLEFT', () => this.scrollLeft());
    scroll('BTN_CHARRIGHT', () => this.scrollRight());
  }

  /** Show who the change buttons offer. */
  draw(menu: GameMenu, visible = true): void {
    const offer = (name: string, value: number) => {
      const button = menu.getControlByName(name);
      const creature = visible && value !== UNSET ? this.creatureOf(value) : undefined;
      if(!creature){
        button?.hide();
        return;
      }
      const portrait = creature.getPortraitResRef();
      if(button && button.getFillTextureName() !== portrait) button.setFillTextureName(portrait);
      button?.show();
    };
    offer('BTN_CHANGE1', this.first);
    offer('BTN_CHANGE2', this.second);
    this.drawArrows(menu, visible && this.isActive() && this.hasMore());
  }

  /** Show or hide the side arrows, which only the crew areas use. */
  drawArrows(menu: GameMenu, visible: boolean): void {
    for(const name of ['BTN_CHARLEFT', 'BTN_CHARRIGHT']){
      const arrow: GUIControl | undefined = menu.getControlByName(name);
      if(visible) arrow?.show();
      else arrow?.hide();
    }
  }
}
