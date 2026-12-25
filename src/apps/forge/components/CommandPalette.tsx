/**
 * The palette over the window: commands (Ctrl/Cmd+Shift+P) and files to open
 * by name (Ctrl/Cmd+P).
 *
 * @file CommandPalette.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ForgeInput } from "@apps/forge/components/ui";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import {
  commandsMatchingQuery,
  executeCommand,
  isCommandEnabled,
} from "@apps/forge/commands/forgeCommands";
import { formatKeybinding, keybindingFor } from "@apps/forge/commands/forgeKeybindings";
import { CommandPaletteMode, CommandPaletteState } from "@apps/forge/commands/CommandPaletteState";
import { rankFiles } from "@apps/forge/search/rankFiles";
import { filesIn, openSearchFile, type SearchFile } from "@apps/forge/search/searchSources";
import { ForgeState } from "@apps/forge/states/ForgeState";

interface PaletteItem {
  key: string;
  title: string;
  detail?: string;
  shortcut?: string;
  enabled: boolean;
  run: () => unknown;
}

const MAX_FILES = 50;

/** Open tabs, then recent files: what Quick Open offers before anything is typed. */
function filesAtHand(): PaletteItem[] {
  const items: PaletteItem[] = ForgeState.tabManager.tabs
    .filter((tab) => tab !== ForgeState.tabManager.currentTab)
    .map((tab) => ({ key: `tab-${tab.id}`, title: tab.tabName, detail: "Open", enabled: true, run: () => tab.show() }));
  const open = new Set(ForgeState.tabManager.tabs.map((tab) => tab.getFile()?.toReferenceURI?.()));
  ForgeState.recentFiles.forEach((file, i) => {
    if (open.has(file.toReferenceURI())) return;
    items.push({ key: `recent-${i}`, title: file.getFilename(), detail: "Recent", enabled: true, run: () => ForgeState.openRecentFile(file) });
  });
  return items.slice(0, MAX_FILES);
}

export function CommandPalette() {
  const [show, setShow] = useState(false);
  const [mode, setMode] = useState<CommandPaletteMode>("commands");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [files, setFiles] = useState<SearchFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const hide = () => {
    setShow(false);
    setQuery("");
    setIndex(0);
    CommandPaletteState.visible = false;
    returnFocus.current?.focus?.();
    returnFocus.current = null;
  };

  useEffectOnce(() => {
    const onShow = () => {
      returnFocus.current = returnFocus.current ?? (document.activeElement as HTMLElement | null);
      setMode(CommandPaletteState.mode);
      setShow(true);
      setQuery("");
      setIndex(0);
    };
    const onHide = () => hide();
    CommandPaletteState.AddEventListener("onShow", onShow);
    CommandPaletteState.AddEventListener("onHide", onHide);
    return () => {
      CommandPaletteState.RemoveEventListener("onShow", onShow);
      CommandPaletteState.RemoveEventListener("onHide", onHide);
    };
  });

  // The project's files at once, then the game's, which take a moment the first time.
  useEffect(() => {
    if (!show || mode !== "files") return;
    let live = true;
    setLoadingFiles(true);
    void (async () => {
      const own = await filesIn(["project", "override"]);
      if (live) setFiles(own);
      const game = await filesIn(["game"]);
      if (!live) return;
      setFiles([...own, ...game]);
      setLoadingFiles(false);
    })().catch((e) => {
      console.error("Quick Open", e);
      if (live) setLoadingFiles(false);
    });
    return () => { live = false; };
  }, [show, mode]);

  const items = useMemo((): PaletteItem[] => {
    if (!show) return [];
    if (mode === "files") {
      if (!query.trim()) return filesAtHand();
      return rankFiles(files, query, MAX_FILES).map((file) => ({
        key: file.path,
        title: file.name,
        detail: file.source,
        enabled: true,
        run: () => openSearchFile(file),
      }));
    }
    return commandsMatchingQuery(query).map((command) => ({
      key: command.id,
      title: command.title,
      detail: command.category,
      shortcut: formatKeybinding(keybindingFor(command)),
      enabled: isCommandEnabled(command.id),
      run: () => executeCommand(command.id),
    }));
  }, [query, show, mode, files]);

  useEffect(() => {
    if (!show) return;
    setIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [show, mode, query]);

  useEffect(() => {
    listRef.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
  }, [index, items]);

  const choose = (item: PaletteItem | undefined) => {
    if (!item?.enabled) return;
    hide();
    CommandPaletteState.Hide();
    void item.run();
  };

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      switch (e.key) {
        case "Escape":
          e.stopPropagation();
          hide();
          CommandPaletteState.Hide();
          break;
        case "ArrowDown":
          setIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
          break;
        case "ArrowUp":
          setIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter":
          choose(items[index]);
          break;
        // Everything here is reached with the arrows: focus stays in the field.
        case "Tab":
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [show, items, index]);

  if (!show) {
    return null;
  }

  const byFile = mode === "files";
  const empty = byFile
    ? (loadingFiles ? "Reading the list of files…" : query.trim() ? "No file has a name like that" : "No open or recent files. Type a name to find one.")
    : "No matching commands";

  return createPortal(
    <div
      className="forge-command-palette-backdrop"
      onMouseDown={() => {
        hide();
        CommandPaletteState.Hide();
      }}
    >
      <div
        className="forge-command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={byFile ? "Quick Open" : "Command Palette"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <ForgeInput
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="forge-palette-list"
          aria-activedescendant={items[index] ? `forge-palette-${index}` : undefined}
          value={query}
          placeholder={byFile ? "File name" : "Type a command"}
          onChange={(e) => {
            // ">" turns to commands, as it does in other editors.
            if (byFile && e.target.value.startsWith(">")) {
              CommandPaletteState.mode = "commands";
              setMode("commands");
              setQuery(e.target.value.slice(1).trimStart());
              return;
            }
            setQuery(e.target.value);
          }}
          aria-label={byFile ? "File name" : "Filter commands"}
        />
        <div ref={listRef} id="forge-palette-list" role="listbox" aria-label={byFile ? "Files" : "Commands"} className="forge-command-palette__list">
          {items.length === 0 ? (
            <div className="forge-command-palette__empty" role="status">{empty}</div>
          ) : (
            items.map((item, i) => (
              <button
                key={item.key}
                id={`forge-palette-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                disabled={!item.enabled}
                className={`forge-command-palette__item ${i === index ? "is-active" : ""} ${item.enabled ? "" : "is-disabled"}`}
                onMouseMove={() => { if (i !== index) setIndex(i); }}
                onClick={() => choose(item)}
              >
                <span className="forge-command-palette__title">{item.title}</span>
                {item.detail ? <span className="forge-command-palette__category">{item.detail}</span> : null}
                {item.shortcut ? <span className="forge-menu__shortcut">{item.shortcut}</span> : null}
              </button>
            ))
          )}
        </div>
        {byFile && query.trim() && loadingFiles && items.length ? (
          <p className="forge-command-palette__hint" role="status">Still reading the game's file list…</p>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
