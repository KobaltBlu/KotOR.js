import { isTypingTarget } from "@apps/forge/helpers/typingTarget";

/** What the usual keys do in a tab with a stage and a timeline. Each says whether there was something to do. */
export interface EditKeys {
  removeSelected(): boolean;
  duplicateSelected(): boolean;
  copySelected(): boolean;
  paste(): boolean;
  deselect(): boolean;
  playOrPause(): boolean;
}

/** Buttons that only select something, which a press of Space would do again. */
const SELECTS = ".part-list__name, .stage-handles__grip, .spell-timeline__layer, .effect-timeline__bar, .effect-timeline__burst, .effect-timeline__name";

const isAnyIn = (selector: string, target: Element): boolean => !!target.closest(selector);

/** Do what a key stands for, unless it is for something else: a field, a menu, a dialog, or another part of Forge. */
export function onEditKey(e: KeyboardEvent, keys: EditKeys): void {
  const { target } = e;
  if (e.defaultPrevented || e.altKey || !(target instanceof Element) || isTypingTarget(target)) return;
  // Whatever had the keys may be gone from the page, and then the page itself has them.
  if (target !== document.body && !isAnyIn(".tab-spell-builder", target)) return;
  if (isAnyIn("select, .forge-dropdown", target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;

  let isDone = false;
  if (e.ctrlKey || e.metaKey) {
    if (e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key === "d") {
      keys.duplicateSelected();
      // Never the browser's bookmark.
      isDone = true;
    } else if (key === "c") isDone = !window.getSelection()?.toString() && keys.copySelected();
    else if (key === "v") isDone = keys.paste();
  } else if (e.key === "Delete" || e.key === "Backspace") isDone = keys.removeSelected();
  else if (e.key === "Escape") isDone = keys.deselect();
  else if (e.key === " " && (isAnyIn(SELECTS, target) || !isAnyIn("button, input, summary, a, label, [role=slider]", target))) {
    isDone = e.repeat || keys.playOrPause();
  }
  if (isDone) e.preventDefault();
}
