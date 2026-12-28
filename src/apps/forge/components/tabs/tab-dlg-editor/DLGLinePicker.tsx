import React, { useEffect, useMemo, useState } from "react";
import { DLGVirtualRows } from "@apps/forge/components/tabs/tab-dlg-editor/DLGVirtualRows";
import { ForgeButton, ForgeDialog, ForgeInput } from "@apps/forge/components/ui";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { formatDlgNodeLine } from "@apps/forge/dlg/dlgLocString";
import { searchDlgNodes } from "@apps/forge/dlg/dlgSearch";

/**
 * Choose one of the conversation's lines for a link to go to.
 *
 * @file DLGLinePicker.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface DLGLinePickerProps {
  dlg: ForgeDLG;
  kind: "entry" | "reply";
  title: string;
  texts?: ReadonlyMap<string, string>;
  /** Where the link goes now, which the list opens at. */
  currentId?: string;
  linkedIds?: ReadonlySet<string>;
  /** Lines that are linked already can't be chosen again. */
  once?: boolean;
  onPick: (nodeId: string) => void;
  onHide: () => void;
}

export function DLGLinePicker(props: DLGLinePickerProps) {
  const { dlg, kind, texts, currentId, linkedIds, once } = props;
  const [query, setQuery] = useState("");
  const lines = useMemo(
    () => searchDlgNodes(dlg, query, texts).map(({ node }) => node).filter((node) => node.kind === kind),
    [dlg, query, texts, kind],
  );
  const canPick = (id: string) => !(once && linkedIds?.has(id));
  const [active, setActive] = useState(() => Math.max(0, lines.findIndex((node) => node.id === currentId)));

  useEffect(() => {
    if (query) setActive(0);
  }, [query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) {
      setActive((at) => Math.max(0, Math.min(lines.length - 1, at + step)));
    } else if (e.key === "Enter") {
      const line = lines[active];
      if (line && canPick(line.id)) props.onPick(line.id);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const plural = kind === "entry" ? "entries" : "replies";
  return (
    <ForgeDialog show onHide={props.onHide} size="lg" className="dlg-line-picker">
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>{props.title}</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        <ForgeInput
          type="search"
          placeholder={`Search ${plural}…`}
          aria-label={`Search ${plural}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="dlg-line-picker__list">
          {lines.length ? (
            <DLGVirtualRows
              items={lines}
              showIndex={active}
              renderRow={(node, i) => (
                <button
                  type="button"
                  tabIndex={-1}
                  className={`dlg-list-row${i === active ? " is-selected" : ""}`}
                  disabled={!canPick(node.id)}
                  onClick={() => props.onPick(node.id)}
                >
                  <span className={`dlg-list-row__kind dlg-list-row__kind--${node.kind}`}>{dlg.lineName(node.id)}</span>
                  <span className="dlg-list-row__text">
                    {formatDlgNodeLine(node, texts).replace(/\s+/g, " ").trim() || node.comment || (node.links.length ? "(continue)" : "(end)")}
                  </span>
                  {node.id === currentId ? <span className="dlg-chip">current</span>
                    : linkedIds?.has(node.id) ? <span className="dlg-chip">linked</span> : null}
                </button>
              )}
            />
          ) : (
            <div className="dlg-empty">No {plural} match.</div>
          )}
        </div>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton type="button" onClick={props.onHide}>Cancel</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
