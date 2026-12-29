import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { TabHexEditorState } from "@apps/forge/states/tabs/tab-hex-editor/TabHexEditorState";
import { EditorMenu } from "@apps/forge/components/common/EditorMenu";
import type { ForgeMenuItem as MenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { ForgeButton, ForgeDialog, ForgeFindDialog, ForgeInput } from "@apps/forge/components/ui";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { copyTextToClipboard } from "@apps/forge/helpers/projectExplorerActions";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { formatKeybinding } from "@apps/forge/commands/forgeKeybindings";
import {
  asciiChar,
  bytesToText,
  byteToHex2,
  findBytes,
  formatOffsetForDisplay,
  moveHexCursor,
  offsetForRow,
  parseByteHex2,
  parseGoToOffset,
  parseHexNibble,
  parseSearchBytes,
  rowCount,
  rowIndexForOffset,
} from "@apps/forge/components/tabs/tab-hex-editor/hexEditorFormat";

import { forgeHexSettings } from "@apps/forge/settings/forgeEditorsSettings";
import "@/apps/forge/components/tabs/tab-hex-editor/TabHexEditor.scss";

const ROW_HEIGHT = 22;
const OVERSCAN_ROWS = 6;

function normalizeByteRange(anchor: number, focus: number): { lo: number; hi: number } {
  return anchor <= focus ? { lo: anchor, hi: focus } : { lo: focus, hi: anchor };
}

function isOffsetInSelection(
  sel: { anchor: number; focus: number } | null,
  offset: number,
): boolean {
  if (!sel) return false;
  const { lo, hi } = normalizeByteRange(sel.anchor, sel.focus);
  return offset >= lo && offset <= hi;
}

function byteOffsetFromClientPoint(clientX: number, clientY: number): number | null {
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) return null;
  const hit = el.closest("[data-byte-offset]");
  if (!hit) return null;
  const v = parseInt(hit.getAttribute("data-byte-offset") ?? "", 10);
  return Number.isFinite(v) ? v : null;
}

export const TabHexEditor = function (props: BaseTabProps) {
  const tab = props.tab as TabHexEditorState;
  const [dataVersion, setDataVersion] = useState(0);
  const [viewStart, setViewStart] = useState(0);
  const [viewEnd, setViewEnd] = useState(0);
  const [byteSelection, setByteSelection] = useState<{ anchor: number; focus: number } | null>(null);
  const [editCell, setEditCell] = useState<{ offset: number; draft: string } | null>(null);
  const [showGoTo, setShowGoTo] = useState(false);
  const [goToInput, setGoToInput] = useState("");
  const [showFind, setShowFind] = useState(false);
  const [findInput, setFindInput] = useState("");
  const [findHex, setFindHex] = useState(false);
  const [findCase, setFindCase] = useState(false);
  const [findLabel, setFindLabel] = useState("");
  const [hexSettings, setHexSettings] = useState(() => forgeHexSettings.get());
  const offsetDisplay = hexSettings.offsetDisplay;
  const bytesPerRow = hexSettings.bytesPerRow;
  const showAscii = hexSettings.showAscii;
  const uppercase = hexSettings.uppercase;
  const scrollRef = useRef<HTMLDivElement>(null);
  const cancelEditRef = useRef(false);
  const dragAnchorRef = useRef<number | null>(null);
  const lastPaintedFocusRef = useRef<number | null>(null);

  const bytes = tab.bytes;
  const byteLength = bytes.length;
  const rowsTotal = useMemo(() => rowCount(byteLength, bytesPerRow), [byteLength, bytesPerRow]);

  const syncVisibleRows = useCallback(() => {
    const el = scrollRef.current;
    const totalRows = rowCount(tab.bytes.length, bytesPerRow);
    const last = Math.max(0, totalRows - 1);
    if (!el) {
      setViewStart(0);
      setViewEnd(Math.min(last, 127));
      return;
    }
    const st = el.scrollTop;
    const rawCh = el.clientHeight;
    const ch = rawCh > 0 ? rawCh : 480;
    const start = Math.max(0, Math.floor(st / ROW_HEIGHT) - OVERSCAN_ROWS);
    let end = Math.min(last, Math.ceil((st + ch) / ROW_HEIGHT) + OVERSCAN_ROWS);
    if (rawCh === 0 && last > end) {
      end = Math.min(last, Math.max(end, 63));
    }
    setViewStart(start);
    setViewEnd(end);
  }, [tab, bytesPerRow]);

  const onScroll = useCallback(() => {
    syncVisibleRows();
  }, [syncVisibleRows]);

  const onFileLoad = useCallback(() => {
    setEditCell(null);
    setByteSelection(null);
    dragAnchorRef.current = null;
    setDataVersion((v) => v + 1);
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = 0;
      syncVisibleRows();
    });
  }, [syncVisibleRows]);

  useEffectOnce(() => {
    tab.addEventListener("onEditorFileLoad", onFileLoad);
    const onHistoryChanged = () => setDataVersion((v) => v + 1);
    tab.addEventListener("onHistoryChanged", onHistoryChanged);
    const onHexSettings = () => setHexSettings(forgeHexSettings.get());
    forgeHexSettings.addListener(onHexSettings);
    return () => {
      tab.removeEventListener("onEditorFileLoad", onFileLoad);
      tab.removeEventListener("onHistoryChanged", onHistoryChanged);
      forgeHexSettings.removeListener(onHexSettings);
    };
  });

  useLayoutEffect(() => {
    syncVisibleRows();
  }, [dataVersion, byteLength, syncVisibleRows]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncVisibleRows());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncVisibleRows]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragAnchorRef.current === null) return;
      if ((e.buttons & 1) === 0) return;
      const o = byteOffsetFromClientPoint(e.clientX, e.clientY);
      if (o === null) return;
      if (lastPaintedFocusRef.current === o) return;
      lastPaintedFocusRef.current = o;
      const anchor = dragAnchorRef.current;
      setByteSelection({ anchor, focus: o });
    };
    const onUp = () => {
      dragAnchorRef.current = null;
      lastPaintedFocusRef.current = null;
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
  }, []);

  const commitByte = useCallback(
    (offset: number, hex2: string) => {
      const v = parseByteHex2(hex2);
      if (v === null) return;
      if (tab.bytes[offset] === v) return;
      tab.captureUndoSnapshot();
      tab.bytes[offset] = v;
      if (tab.file) tab.file.unsaved_changes = true;
      tab.editorFileUpdated();
      setDataVersion((x) => x + 1);
    },
    [tab],
  );

  const focusGrid = useCallback(() => scrollRef.current?.focus({ preventScroll: true }), []);

  /** Put the cursor on a byte and bring its row into view. */
  const moveCursor = useCallback(
    (offset: number, extend = false) => {
      setByteSelection((sel) => ({ anchor: extend && sel ? sel.anchor : offset, focus: offset }));
      const el = scrollRef.current;
      if (!el) return;
      const top = rowIndexForOffset(offset, bytesPerRow) * ROW_HEIGHT;
      if (top < el.scrollTop) {
        el.scrollTop = top;
      } else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
        el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
      }
      syncVisibleRows();
    },
    [bytesPerRow, syncVisibleRows],
  );

  const onHexEditChange = useCallback(
    (offset: number, raw: string) => {
      const filtered = raw.replace(/[^0-9a-fA-F]/g, "").toUpperCase().slice(0, 2);
      setEditCell({ offset, draft: filtered });
      if (filtered.length === 2) {
        commitByte(offset, filtered);
        // On to the next byte, ready for its first digit.
        moveCursor(Math.min(offset + 1, tab.bytes.length - 1));
        focusGrid();
        setEditCell(null);
      }
    },
    [commitByte, focusGrid, moveCursor, tab],
  );

  const onHexEditBlur = useCallback(
    (offset: number, rawFromInput: string) => {
      if (cancelEditRef.current) {
        cancelEditRef.current = false;
        setEditCell(null);
        return;
      }
      const draft = rawFromInput.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
      if (draft.length === 2) {
        commitByte(offset, draft);
      } else if (draft.length === 1) {
        const n = parseHexNibble(draft);
        if (n !== null) commitByte(offset, `0${draft}`);
      }
      setEditCell(null);
    },
    [commitByte],
  );

  const onVirtualMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0 || e.target instanceof HTMLInputElement) return;
    // Takes the keyboard, and with it closes a byte that was being edited.
    focusGrid();
    const o = byteOffsetFromClientPoint(e.clientX, e.clientY);
    if (o === null) {
      setByteSelection(null);
      dragAnchorRef.current = null;
      return;
    }
    e.preventDefault();
    dragAnchorRef.current = o;
    lastPaintedFocusRef.current = o;
    setByteSelection({ anchor: o, focus: o });
  }, [focusGrid]);

  const copySelection = useCallback(
    async (as: "hex" | "text") => {
      if (!byteSelection) return;
      const { lo, hi } = normalizeByteRange(byteSelection.anchor, byteSelection.focus);
      try {
        await copyTextToClipboard(bytesToText(tab.bytes.subarray(lo, hi + 1), as, uppercase));
      } catch (error) {
        notifyError(`Couldn't copy: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    [byteSelection, tab, uppercase],
  );

  const findNext = useCallback(
    (back = false) => {
      const needle = parseSearchBytes(findInput, findHex ? "hex" : "text");
      if (!needle) {
        setFindLabel(!findInput ? "" : findHex ? "Type hex pairs, such as 4D 44 4C" : "The file holds only one-byte characters");
        return;
      }
      const start = byteSelection ? Math.min(byteSelection.anchor, byteSelection.focus) : undefined;
      const from = start === undefined ? (back ? -1 : 0) : start + (back ? -1 : 1);
      const at = findBytes(tab.bytes, needle, from, { back, anyCase: !findHex && !findCase });
      if (at < 0) {
        setFindLabel("Not found");
        return;
      }
      setFindLabel(`Found at ${formatOffsetForDisplay(at, offsetDisplay).trim()}`);
      moveCursor(at);
      setByteSelection({ anchor: at + needle.length - 1, focus: at });
    },
    [byteSelection, findCase, findHex, findInput, moveCursor, offsetDisplay, tab],
  );

  const openFind = useCallback(() => {
    setFindLabel("");
    setShowFind(true);
  }, []);

  // Keys for the open tab, wherever the focus is.
  useEffect(() => {
    const onTabKeyDown = (e: KeyboardEvent) => {
      const command = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (command && !e.shiftKey && e.key.toLowerCase() === "f" && byteLength) {
        e.preventDefault();
        openFind();
      } else if (e.key === "F3" && findInput) {
        e.preventDefault();
        findNext(e.shiftKey);
      }
    };
    tab.addEventListener("onKeyDown", onTabKeyDown);
    return () => tab.removeEventListener("onKeyDown", onTabKeyDown);
  }, [byteLength, findInput, findNext, openFind, tab]);

  const onGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget || e.altKey) return;
      const el = e.currentTarget;
      const command = e.ctrlKey || e.metaKey;
      const cursor = byteSelection?.focus;
      if (!command && cursor !== undefined && (e.key === "Enter" || parseHexNibble(e.key) !== null)) {
        e.preventDefault();
        setByteSelection({ anchor: cursor, focus: cursor });
        moveCursor(cursor);
        setEditCell({
          offset: cursor,
          draft: e.key === "Enter" ? byteToHex2(tab.bytes[cursor], uppercase) : e.key.toUpperCase(),
        });
        return;
      }
      if (command && !e.shiftKey && e.key.toLowerCase() === "c" && byteSelection) {
        e.preventDefault();
        void copySelection("hex");
        return;
      }
      if (command && !e.shiftKey && e.key.toLowerCase() === "a" && tab.bytes.length) {
        e.preventDefault();
        setByteSelection({ anchor: 0, focus: tab.bytes.length - 1 });
        return;
      }
      if (command && e.key !== "Home" && e.key !== "End") return;
      const firstVisible = Math.min(
        offsetForRow(Math.ceil(el.scrollTop / ROW_HEIGHT), bytesPerRow),
        Math.max(0, tab.bytes.length - 1),
      );
      const to = moveHexCursor(e.key, cursor ?? firstVisible, {
        byteLength: tab.bytes.length,
        bytesPerRow,
        pageRows: Math.max(1, Math.floor(el.clientHeight / ROW_HEIGHT) - 1),
        toFileEnds: command,
      });
      if (to === null) return;
      e.preventDefault();
      // With nothing selected, an arrow starts at the first byte on screen.
      moveCursor(cursor === undefined && e.key.startsWith("Arrow") ? firstVisible : to, e.shiftKey);
    },
    [byteSelection, bytesPerRow, copySelection, moveCursor, tab, uppercase],
  );

  const scrollToOffset = useCallback(
    (offset: number) => {
      const el = scrollRef.current;
      if (!el || rowsTotal <= 0) return;
      const o = Math.min(offset >>> 0, Math.max(0, byteLength - 1));
      const row = rowIndexForOffset(o, bytesPerRow);
      el.scrollTop = row * ROW_HEIGHT;
      syncVisibleRows();
    },
    [byteLength, rowsTotal, syncVisibleRows, bytesPerRow],
  );

  const applyGoTo = useCallback(() => {
    const off = parseGoToOffset(goToInput);
    if (off === null || byteLength === 0) return;
    const clamped = Math.min(off, Math.max(0, byteLength - 1));
    scrollToOffset(clamped);
    setByteSelection({ anchor: clamped, focus: clamped });
    setShowGoTo(false);
    setGoToInput("");
    // Once the dialog has closed and given the keyboard back.
    requestAnimationFrame(focusGrid);
  }, [goToInput, byteLength, scrollToOffset, focusGrid]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditCell(null);
        setByteSelection(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const menuItems: MenuItem[] = useMemo(
    () => [
      {
        label: "File",
        children: [
          {
            label: "Save",
            shortcut: "Ctrl+S",
            onClick: () => {
              void tab.save();
            },
            disabled: !byteLength,
          },
          {
            label: "Save As...",
            shortcut: "Ctrl+Shift+S",
            onClick: () => {
              void tab.saveAs();
            },
            disabled: !byteLength,
          },
        ],
      },
      {
        label: "Edit",
        children: [
          {
            label: "Undo",
            shortcut: formatKeybinding("Mod+Z"),
            onClick: () => {
              tab.undo();
            },
            disabled: !tab.canUndo,
          },
          {
            label: "Redo",
            shortcut: formatKeybinding("Mod+Y"),
            onClick: () => {
              tab.redo();
            },
            disabled: !tab.canRedo,
          },
          { separator: true },
          {
            label: "Copy as Hex",
            shortcut: formatKeybinding("Mod+C"),
            onClick: () => { void copySelection("hex"); },
            disabled: !byteSelection,
          },
          {
            label: "Copy as Text",
            onClick: () => { void copySelection("text"); },
            disabled: !byteSelection,
          },
          { separator: true },
          {
            label: "Find�",
            shortcut: formatKeybinding("Mod+F"),
            onClick: openFind,
            disabled: !byteLength,
          },
          {
            label: "Go to offset…",
            onClick: () => {
              setGoToInput("");
              setShowGoTo(true);
            },
            disabled: !byteLength,
          },
        ],
      },
      {
        label: "View",
        children: [
          {
            label: "Offsets: hexadecimal",
            checked: offsetDisplay === "hex",
            onClick: () => forgeHexSettings.set({ offsetDisplay: "hex" }),
          },
          {
            label: "Offsets: decimal",
            checked: offsetDisplay === "dec",
            onClick: () => forgeHexSettings.set({ offsetDisplay: "dec" }),
          },
        ],
      },
    ],
    [tab, byteLength, byteSelection, copySelection, openFind, offsetDisplay, dataVersion],
  );

  const virtualHeight = rowsTotal * ROW_HEIGHT;

  const selectionLabel = useMemo(() => {
    if (!byteSelection || byteLength === 0) return null;
    const { lo, hi } = normalizeByteRange(byteSelection.anchor, byteSelection.focus);
    const n = hi - lo + 1;
    if (offsetDisplay === "hex") {
      return `${n} byte${n === 1 ? "" : "s"} selected · 0x${lo.toString(16).toUpperCase()}–0x${hi.toString(16).toUpperCase()}`;
    }
    return `${n} byte${n === 1 ? "" : "s"} selected · ${lo}–${hi}`;
  }, [byteSelection, byteLength, offsetDisplay]);

  const rowElements: React.ReactNode[] = [];
  if (rowsTotal > 0) {
    for (let row = viewStart; row <= viewEnd; row++) {
      const base = offsetForRow(row, bytesPerRow);
      const hexCells: React.ReactNode[] = [];
      const asciiCells: React.ReactNode[] = [];
      for (let c = 0; c < bytesPerRow; c++) {
        const offset = base + c;
        if (offset >= byteLength) break;
        const b = bytes[offset] ?? 0;
        const selected = isOffsetInSelection(byteSelection, offset);
        const cellClass = [
          "tab-hex-editor__hex-pair",
          selected ? "tab-hex-editor__hex-pair--selected" : "",
          byteSelection?.focus === offset ? "tab-hex-editor__hex-pair--cursor" : "",
        ].filter(Boolean).join(" ");
        const asciiClass = selected
          ? "tab-hex-editor__ascii-char tab-hex-editor__ascii-char--selected"
          : "tab-hex-editor__ascii-char";

        if (editCell?.offset === offset) {
          hexCells.push(
            <input
              key={offset}
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={2}
              className="tab-hex-editor__hex-input"
              aria-label={`Edit byte ${offset}`}
              value={editCell.draft}
              autoFocus
              onFocus={(e) => {
                cancelEditRef.current = false;
                // A whole byte is replaced by typing; a first digit waits for its second.
                const { value } = e.currentTarget;
                e.currentTarget.setSelectionRange(value.length === 2 ? 0 : value.length, value.length);
              }}
              onChange={(e) => onHexEditChange(offset, e.target.value)}
              onBlur={(e) => onHexEditBlur(offset, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  // Leaves the byte as it was: closing on blur would keep the digit.
                  e.stopPropagation();
                  cancelEditRef.current = true;
                  focusGrid();
                  setEditCell(null);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  focusGrid();
                }
              }}
            />,
          );
        } else {
          hexCells.push(
            <span
              key={offset}
              data-byte-offset={offset}
              className={cellClass}
              onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setEditCell({ offset, draft: byteToHex2(b, uppercase) });
              }}
            >
              {byteToHex2(b, uppercase)}
            </span>,
          );
        }

        asciiCells.push(
          <span key={offset} data-byte-offset={offset} className={asciiClass}>
            {asciiChar(b)}
          </span>,
        );
      }
      rowElements.push(
        <div
          key={row}
          className={`tab-hex-editor__row${offsetDisplay === "dec" ? " tab-hex-editor__row--offset-dec" : ""}`}
          style={{ top: row * ROW_HEIGHT, height: ROW_HEIGHT }}
        >
          <span className="tab-hex-editor__offset">{formatOffsetForDisplay(base, offsetDisplay)}</span>
          <div className="tab-hex-editor__hex-cells">{hexCells}</div>
          {showAscii ? <div className="tab-hex-editor__ascii-line">{asciiCells}</div> : null}
        </div>,
      );
    }
  }

  const statusText =
    byteLength === 0
      ? "No data"
      : `${byteLength.toLocaleString()} byte${byteLength === 1 ? "" : "s"}${selectionLabel ? ` · ${selectionLabel}` : ""}`;

  return (
    <div className="tab-hex-editor" style={{height: '100%', overflow: 'hidden'}}>
      <EditorMenu tab={tab} items={menuItems} />

      <div className="tab-hex-editor__toolbar">
        <span className="tab-hex-editor__status" aria-live="polite">{statusText}</span>
        <ForgeButton size="sm" variant="outline-secondary" disabled={!byteLength} onClick={() => setShowGoTo(true)}>
          Go to offset…
        </ForgeButton>
      </div>

      <div
        ref={scrollRef}
        className="tab-hex-editor__scroll tab-hex-editor__scroll--with-toolbar"
        onScroll={onScroll}
        tabIndex={0}
        role="group"
        aria-label="Bytes. Arrow keys move, two hex digits replace a byte. Ctrl+C copies, Ctrl+F finds."
        onKeyDown={onGridKeyDown}
      >
        {byteLength === 0 ? (
          <p className="text-muted p-2">Empty file.</p>
        ) : (
          <div className="tab-hex-editor__virtual" style={{ height: virtualHeight }} onMouseDown={onVirtualMouseDown}>
            {rowElements}
          </div>
        )}
      </div>

      <ForgeFindDialog
        show={showFind}
        onHide={() => {
          setShowFind(false);
          // Once the dialog has given the focus back: what was found can be copied right away.
          window.setTimeout(() => scrollRef.current?.focus(), 0);
        }}
        findValue={findInput}
        onFindValueChange={(value) => {
          setFindInput(value);
          setFindLabel("");
        }}
        matchLabel={findLabel}
        caseSensitive={findCase}
        onCaseSensitiveChange={findHex ? undefined : setFindCase}
        extras={
          <ForgeCheckbox
            label="Hex bytes"
            value={findHex}
            onChange={(value) => {
              setFindHex(value);
              setFindLabel("");
            }}
          />
        }
        onFindNext={() => findNext()}
        onFindPrev={() => findNext(true)}
        findNextDisabled={!findInput}
        findPrevDisabled={!findInput}
      />

      <ForgeDialog show={showGoTo} onHide={() => setShowGoTo(false)} size="sm">
        <ForgeDialog.Header closeButton>
          <ForgeDialog.Title>Go to offset</ForgeDialog.Title>
        </ForgeDialog.Header>
        <ForgeDialog.Body>
          <label className="small text-muted">Decimal, hex (0x…), or bare hex</label>
          <ForgeInput
            type="text"
            value={goToInput}
            onChange={(e) => setGoToInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyGoTo();
              }
            }}
            autoFocus
            placeholder="e.g. 4096 or 0x1000"
          />
        </ForgeDialog.Body>
        <ForgeDialog.Footer>
          <ForgeButton variant="secondary" onClick={() => setShowGoTo(false)}>
            Cancel
          </ForgeButton>
          <ForgeButton variant="primary" onClick={applyGoTo} disabled={!byteLength}>
            Go
          </ForgeButton>
        </ForgeDialog.Footer>
      </ForgeDialog>
    </div>
  );
};
