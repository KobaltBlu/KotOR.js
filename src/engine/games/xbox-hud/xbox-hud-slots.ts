/**
 * Action-bar slots for the Xbox HUD.
 *
 * The Xbox interface has one row of action slots (six in KotOR, seven in
 * TSL) instead of the PC HUD's separate target and personal panels. Each
 * Xbox slot shows one or more of the PC panels back to back, so every
 * action the PC HUD offers is still on the bar.
 *
 * @file xbox-hud-slots.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * Which entries of a PC panel a slot takes. KotOR's console splits the PC
 * target panels: feats leave the attack slot, Force powers leave the
 * security slot.
 */
export type XboxEntryFilter = 'feats' | 'notFeats' | 'powers' | 'notPowers';

/** One PC action panel: a target panel or a personal (self) panel. */
export interface XboxPanelRef {
  isTarget: boolean;
  index: number;
  filter?: XboxEntryFilter;
}

const TALENT_SPELL = 0x02;
const TALENT_FEAT = 0x04;

/** Whether a PC panel entry belongs under `filter`. */
export function entryMatches(entry: any, filter?: XboxEntryFilter): boolean {
  if(!filter) return true;
  const type = entry?.talent?.objectType | 0;
  switch(filter){
    case 'feats': return (type & TALENT_FEAT) !== 0;
    case 'notFeats': return (type & TALENT_FEAT) === 0;
    case 'powers': return (type & TALENT_SPELL) !== 0;
    case 'notPowers': return (type & TALENT_SPELL) === 0;
  }
  return true;
}

/** The parts of an action panel the Xbox bar needs. */
export interface XboxSlotPanel {
  actions: any[];
  selectedIndex: number;
  getSelectedAction(): any;
  nextAction(): boolean;
  previousAction(): boolean;
  isKeyed?(): boolean;
  selectId?(id: number): void;
}

const t = (index: number, filter?: XboxEntryFilter): XboxPanelRef =>
  (filter ? { isTarget: true, index, filter } : { isTarget: true, index });
const s = (index: number): XboxPanelRef => ({ isTarget: false, index });

/**
 * KotOR: the target's main action (Attack, Bash, Disable Mine), combat
 * feats or the target's second action (Security, Recover Mine), hostile
 * powers, grenades and mines, personal powers, then items.
 */
export const K1_XBOX_SLOTS: XboxPanelRef[][] = [
  [t(0, 'notFeats')], [t(0, 'feats'), t(1, 'notPowers')], [t(1, 'powers')], [t(2), s(3)], [s(0)], [s(1), s(2)],
];

/**
 * TSL: target actions, hostile powers, grenades and mines, personal powers,
 * items (medical and other), forms, then party behaviours.
 */
export const TSL_XBOX_SLOTS: XboxPanelRef[][] = [
  [t(0)], [t(1)], [t(2), s(3)], [s(0)], [s(1), s(2)], [s(5)], [s(4)],
];

export function xboxSlotLayout(isTSL: boolean): XboxPanelRef[][] {
  return isTSL ? TSL_XBOX_SLOTS : K1_XBOX_SLOTS;
}

/** Number of actions across a slot's panels. */
export function slotActionCount(panels: (XboxSlotPanel | undefined)[]): number {
  let n = 0;
  for(const p of panels) n += p?.actions?.length ?? 0;
  return n;
}

/**
 * The panel the slot is showing: `active` while it still has actions,
 * otherwise the first panel that has any. -1 when the slot is empty.
 */
export function resolveActiveSource(panels: (XboxSlotPanel | undefined)[], active: number): number {
  if(panels[active]?.actions?.length) return active;
  for(let i = 0; i < panels.length; i++){
    if(panels[i]?.actions?.length) return i;
  }
  return -1;
}

/** The action a slot shows, and which of its panels holds it. */
export function slotSelectedAction(panels: (XboxSlotPanel | undefined)[], active: number): { source: number; action: any } | undefined {
  const source = resolveActiveSource(panels, active);
  if(source < 0) return undefined;
  const action = panels[source].getSelectedAction();
  return action ? { source, action } : undefined;
}

function selectEntry(panel: XboxSlotPanel, index: number){
  const action = panel.actions[index];
  if(panel.isKeyed?.() && typeof action?.id === 'number'){
    panel.selectId?.(action.id);
  }
  panel.selectedIndex = index;
}

/**
 * Step the slot's action by `direction`, running on into the next (or
 * previous) panel at either end. Returns the panel now showing.
 */
export function stepSlotAction(panels: (XboxSlotPanel | undefined)[], active: number, direction: number): number {
  const source = resolveActiveSource(panels, active);
  if(source < 0) return -1;
  const panel = panels[source];
  const filled = panels.filter((p) => p?.actions?.length).length;
  if(filled <= 1){
    if(direction < 0) panel.previousAction(); else panel.nextAction();
    return source;
  }
  panel.getSelectedAction();
  const index = panel.selectedIndex;
  if(direction > 0 && index < panel.actions.length - 1){
    panel.nextAction();
    return source;
  }
  if(direction < 0 && index > 0){
    panel.previousAction();
    return source;
  }
  const step = direction < 0 ? -1 : 1;
  for(let n = 1; n <= panels.length; n++){
    const next = (source + step * n + panels.length * n) % panels.length;
    const p = panels[next];
    if(!p?.actions?.length) continue;
    selectEntry(p, step > 0 ? 0 : p.actions.length - 1);
    return next;
  }
  return source;
}

/**
 * The next slot with actions from `current` in `direction`, wrapping. A
 * `current` of -1 starts from the matching end. -1 when every slot is empty.
 */
export function nextFilledSlot(counts: number[], current: number, direction: number): number {
  const len = counts.length;
  if(!len) return -1;
  let idx = current;
  for(let n = 0; n < len; n++){
    if(idx < 0 || idx >= len){
      idx = direction > 0 ? 0 : len - 1;
    }else{
      idx = (idx + (direction < 0 ? -1 : 1) + len) % len;
    }
    if(counts[idx] > 0) return idx;
  }
  return -1;
}

/** TLK names for the TSL weapon-set entry in the first slot. */
export const TLK_SWITCH_WEAPON = 48533;
export const TLK_UNEQUIP_WEAPON = 48534;
export const TLK_EQUIP_WEAPON = 48535;
export const TLK_SWITCH_WEAPONS = 48536;
export const TLK_UNEQUIP_WEAPONS = 48537;
export const TLK_EQUIP_WEAPONS = 48538;

/**
 * The TSL weapon-set entry's name for what the two sets hold, or -1 when
 * neither set has a main-hand weapon. `right1`/`left1` are the first set,
 * `right2`/`left2` the second.
 */
export function weaponSwapStrRef(right1: boolean, left1: boolean, right2: boolean, left2: boolean): number {
  if(!right1){
    if(!right2) return -1;
    return left2 ? TLK_EQUIP_WEAPONS : TLK_EQUIP_WEAPON;
  }
  if(!right2) return left1 ? TLK_UNEQUIP_WEAPONS : TLK_UNEQUIP_WEAPON;
  return (left1 || left2) ? TLK_SWITCH_WEAPONS : TLK_SWITCH_WEAPON;
}

/**
 * What the bar is aimed at. Aiming at a different kind puts the chosen
 * slot back to the first one.
 * 0 nothing, 1 door or container, 2 trigger, 3 friendly creature or
 * other placeable, 4 hostile creature.
 */
export type XboxTargetKind = 0 | 1 | 2 | 3 | 4;

/**
 * The slot to show as chosen: `picked` while it has actions, otherwise the
 * first slot that does. -1 when the bar is empty.
 */
export function chosenFilledSlot(counts: number[], picked: number): number {
  if(picked >= 0 && counts[picked] > 0) return picked;
  return counts.findIndex((n) => n > 0);
}

/** TLK names for the console's own placeable entry. */
export const TLK_OPEN = 365;
export const TLK_USE = 366;
export const TLK_SEARCH = 48182;

/**
 * The console's way into a usable placeable: Use on a plain one, Open on a
 * container (Search where TSL's appearance says so). TSL leaves Open off a
 * locked container while Bash or Security is on offer. -1 for none.
 */
export function placeableUseStrRef(p: {
  usable: boolean; container: boolean; locked: boolean; tsl: boolean; otherActions: boolean; useSearch: boolean;
}): number {
  if(!p.usable) return -1;
  if(!p.container) return TLK_USE;
  if(p.tsl && p.locked && p.otherActions) return -1;
  return p.tsl && p.useSearch ? TLK_SEARCH : TLK_OPEN;
}
