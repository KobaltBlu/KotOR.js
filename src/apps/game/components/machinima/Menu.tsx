import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CameraKey, New } from "@apps/game/KotOR";
import { IconCheck, IconChevron } from "./icons";

/**
 * The studio's menus: opened by a right click on the timeline or from a
 * button, one level of submenus, worked by pointer or keyboard (arrows,
 * Home, End, Enter, Esc).
 */

export interface MenuItem {
  label: string;
  /** What it does, for its tooltip. */
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  /** One of a set of choices, and whether it is the one in use. */
  checked?: boolean;
  run?: () => void;
  /** For whoever opened the menu, while this item is pointed at. */
  view?: New<CameraKey>;
  items?: MenuEntry[];
}
export type MenuEntry = MenuItem | { heading: string } | 'line';

export interface OpenMenu {
  /** Different for each opening, so a new one starts fresh. */
  id: number;
  label: string;
  x: number;
  y: number;
  /** Open upwards from the point (for a button at the bottom of the window). */
  above?: boolean;
  entries: MenuEntry[];
}

const MARGIN = 8;
const HOVER_MS = 140;
const isItem = (entry: MenuEntry): entry is MenuItem => entry !== 'line' && !('heading' in entry);

type Place = (width: number, height: number) => { left: number; top: number };

const MenuList: React.FC<{
  label: string;
  entries: MenuEntry[];
  place: Place;
  /** Put the focus on the first item. */
  focus: boolean;
  /** The item whose submenu is open. */
  openIndex?: number;
  onPick: (item: MenuItem) => void;
  onPoint: (item: MenuItem) => void;
  onSub?: (index: number | null, row: DOMRect | null, keyboard: boolean, wait: boolean) => void;
  onBack?: () => void;
  onEnter?: () => void;
}> = ({ label, entries, place, focus, openIndex, onPick, onPoint, onSub, onBack, onEnter }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => { const el = ref.current!; setAt(place(el.offsetWidth, el.offsetHeight)); }, []);
  const rows = () => [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  useEffect(() => { if (focus && at) rows()[0]?.focus({ preventScroll: true }); }, [focus, !!at]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = rows();
    const now = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (e.key === 'ArrowDown') go(now + 1);
    else if (e.key === 'ArrowUp') go(now < 0 ? -1 : now - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(-1);
    else if (e.key === 'ArrowLeft' && onBack) onBack();
    else if (e.key === 'ArrowRight' && onSub && now >= 0 && list[now].dataset.sub) onSub(Number(list[now].dataset.index), list[now].getBoundingClientRect(), true, false);
    else if (e.key !== 'Tab') return;
    e.preventDefault();
  };

  return (
    <div ref={ref} className="mmenu" role="menu" aria-label={label} style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={onKeyDown} onPointerEnter={onEnter} onContextMenu={(e) => e.preventDefault()}>
      {entries.map((entry, i) => {
        if (entry === 'line') return <div key={i} className="mmenu-line" role="separator" />;
        if (!isItem(entry)) return <div key={i} className="mmenu-heading" role="presentation">{entry.heading}</div>;
        const choice = entry.checked !== undefined;
        return (
          <button key={i} type="button" role={choice ? 'menuitemradio' : 'menuitem'} aria-checked={choice ? entry.checked : undefined}
            aria-haspopup={entry.items ? 'menu' : undefined} aria-expanded={entry.items ? openIndex === i : undefined}
            className={`mmenu-item${entry.danger ? ' is-danger' : ''}${openIndex === i ? ' is-open' : ''}`}
            data-index={i} data-sub={entry.items ? 1 : undefined} title={entry.hint} disabled={entry.disabled}
            onFocus={() => onPoint(entry)}
            onPointerEnter={(e) => { e.currentTarget.focus({ preventScroll: true }); onSub?.(entry.items ? i : null, e.currentTarget.getBoundingClientRect(), false, true); }}
            onClick={(e) => { if (entry.items) onSub?.(i, e.currentTarget.getBoundingClientRect(), e.detail === 0, false); else onPick(entry); }}>
            {choice && <span className="mmenu-check">{entry.checked && <IconCheck size={12} />}</span>}
            <span className="mmenu-label">{entry.label}</span>
            {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
            {entry.items && <IconChevron size={11} />}
          </button>
        );
      })}
    </div>
  );
};

export const Menu: React.FC<{
  menu: OpenMenu;
  onClose: () => void;
  /** The item pointed at, or null once the menu is gone. */
  onPoint?: (item: MenuItem | null) => void;
}> = ({ menu, onClose, onPoint }) => {
  const box = useRef<HTMLDivElement>(null);
  /** Where the focus was, to give it back. */
  const before = useRef(document.activeElement as HTMLElement | null);
  const timer = useRef(0);
  const [sub, setSub] = useState<{ index: number; row: DOMRect; keyboard: boolean } | null>(null);

  const close = (giveBack: boolean) => {
    if (giveBack && before.current?.isConnected) before.current.focus?.({ preventScroll: true });
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const point = useRef(onPoint);
  point.current = onPoint;
  useEffect(() => () => point.current?.(null), []);

  useEffect(() => {
    const onPress = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) closeRef.current(false); };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the menu takes it: not the take, the fly camera or the game.
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRef.current(true);
    };
    const onGone = () => closeRef.current(false);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onEsc, true);
    window.addEventListener('resize', onGone);
    window.addEventListener('blur', onGone);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('keydown', onEsc, true);
      window.removeEventListener('resize', onGone);
      window.removeEventListener('blur', onGone);
    };
  }, []);

  const onPick = (item: MenuItem) => { onPoint?.(null); close(true); item.run?.(); };
  const onSub = (index: number | null, row: DOMRect | null, keyboard: boolean, wait: boolean) => {
    window.clearTimeout(timer.current);
    const open = () => setSub(index === null || !row ? null : { index, row, keyboard });
    // A short wait lets the pointer cut across other items on its way to the submenu.
    if (wait) timer.current = window.setTimeout(open, HOVER_MS); else open();
  };

  const parent = sub ? menu.entries[sub.index] as MenuItem : null;
  return (
    <div ref={box} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
      <MenuList label={menu.label} entries={menu.entries} focus openIndex={sub?.index} onPick={onPick} onPoint={(item) => onPoint?.(item)} onSub={onSub}
        place={(w, h) => ({
          left: Math.max(MARGIN, Math.min(menu.x, window.innerWidth - w - MARGIN)),
          top: Math.max(MARGIN, menu.above || menu.y + h > window.innerHeight - MARGIN ? menu.y - h : menu.y),
        })} />
      {sub && parent?.items && (
        <MenuList key={sub.index} label={parent.label} entries={parent.items} focus={sub.keyboard} onPick={onPick} onPoint={(item) => onPoint?.(item)}
          onEnter={() => window.clearTimeout(timer.current)}
          onBack={() => { setSub(null); box.current?.querySelector<HTMLElement>(`[data-index="${sub.index}"]`)?.focus(); }}
          place={(w, h) => ({
            left: sub.row.right + w > window.innerWidth - MARGIN ? Math.max(MARGIN, sub.row.left - w) : sub.row.right,
            top: Math.max(MARGIN, Math.min(sub.row.top - 5, window.innerHeight - h - MARGIN)),
          })} />
      )}
    </div>
  );
};
