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

/** One PC action panel: a target panel or a personal (self) panel. */
export interface XboxPanelRef {
  isTarget: boolean;
  index: number;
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

const t = (index: number): XboxPanelRef => ({ isTarget: true, index });
const s = (index: number): XboxPanelRef => ({ isTarget: false, index });

/**
 * KotOR: target actions, hostile powers, grenades, mines, personal powers,
 * then items (medical and other).
 */
export const K1_XBOX_SLOTS: XboxPanelRef[][] = [
  [t(0)], [t(1)], [t(2)], [s(3)], [s(0)], [s(1), s(2)],
];

/**
 * TSL: target actions, hostile powers, grenades and mines, personal powers,
 * items (medical and other), behaviours, then forms.
 */
export const TSL_XBOX_SLOTS: XboxPanelRef[][] = [
  [t(0)], [t(1)], [t(2), s(3)], [s(0)], [s(1), s(2)], [s(4)], [s(5)],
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
