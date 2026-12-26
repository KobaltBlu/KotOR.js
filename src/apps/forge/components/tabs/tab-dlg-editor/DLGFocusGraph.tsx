import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatDlgNodeLine, locStringIsEmpty } from "@apps/forge/dlg/dlgLocString";
import { dlgConditionLabel } from "@apps/forge/dlg/dlgConditionLabel";
import { CARD, CENTER_CARD, fitPan, fitScale, placeGraph, zoomAt, type Point, type Size } from "@apps/forge/dlg/dlgGraphLayout";
import { buildFocusNeighborhood, type DLGNeighborhoodEdge } from "@apps/forge/dlg/dlgNeighborhood";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { DLG_NEIGHBOR_CAP, type ForgeDLGLink, type ForgeDLGNode } from "@apps/forge/dlg/ForgeDLGTypes";
import type { DLGGraphLayout } from "@apps/forge/settings/forgeEditorsSettings";

/**
 * Focus-graph: selected node plus inbound/outbound neighbors only.
 *
 * @file DLGFocusGraph.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How much a button or key zooms. */
const ZOOM_STEP = 1.2;

export interface DLGFocusGraphProps {
  dlg: ForgeDLG;
  selectedId: string | undefined;
  texts: ReadonlyMap<string, string>;
  inboundTotal: (id: string) => number;
  onSelect: (id: string) => void;
  onWalkTo: (id: string, link?: ForgeDLGLink) => void;
  onAddChild: () => void;
  onLinkChild: () => void;
  onEditText: () => void;
  onLineMenu: (e: React.MouseEvent, nodeId: string, link?: { id: string; ownerId: string }) => void;
  onStartsMenu: (e: React.MouseEvent) => void;
  onReorderLink: (ownerId: string, linkId: string, direction: -1 | 1) => void;
  onUnlink: (linkId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  walkthrough: boolean;
  layout: DLGGraphLayout;
  onLayoutChange: (layout: DLGGraphLayout) => void;
}

function cardBody(node: ForgeDLGNode | undefined, texts?: ReadonlyMap<string, string>): { title: string; body: string } {
  if (!node) {
    return { title: "Broken link", body: "Target node is missing." };
  }
  const preview = formatDlgNodeLine(node, texts).replace(/\s+/g, " ").trim();
  let body = preview;
  if (!body && locStringIsEmpty(node.text) && node.links.length) {
    body = "Continue";
  } else if (!body) {
    body = "End conversation";
  }
  return { title: node.speaker, body };
}

function ActionBtn(props: {
  title: string;
  icon: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`dlg-card__act${props.danger ? " is-danger" : ""}`}
      title={props.title}
      aria-label={props.title}
      disabled={props.disabled}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!props.disabled) {
          props.onClick();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <i className={`fa-solid ${props.icon}`} aria-hidden />
    </button>
  );
}

function DLGNodeCard(props: {
  node: ForgeDLGNode | undefined;
  /** Its number in the file, "E12". */
  name?: string;
  kindHint?: string;
  role?: "node" | "link";
  selected?: boolean;
  shared?: number;
  condition?: string;
  texts?: ReadonlyMap<string, string>;
  canReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  canUnlink?: boolean;
  canDelete?: boolean;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  layout?: DLGGraphLayout;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onUnlink?: () => void;
  onDelete?: () => void;
}) {
  const copy = cardBody(props.node, props.texts);
  const kind = props.node?.kind || props.kindHint || "entry";
  const isLink = props.role === "link";
  const hasActions = props.canReorder || props.canUnlink || props.canDelete;
  const shared = (props.shared ?? 0) > 1;
  const title = copy.title && kind === "entry" ? `${copy.title}:` : copy.title;
  return (
    <div
      className={`dlg-card dlg-card--${kind}${isLink ? " dlg-card--link" : " dlg-card--node"}${props.selected ? " is-selected" : ""}`}
      onContextMenu={props.onContextMenu}
    >
      <button type="button" className="dlg-card__hit" title={props.selected ? "Edit the text" : copy.body} onClick={props.onClick}>
        <div className="dlg-card__meta">
          <span className={`dlg-card__kind dlg-card__kind--${kind}`}>{props.name || "Missing"}</span>
          {props.condition ? (
            <span className="dlg-chip dlg-chip--cond" title={`Only if ${props.condition}`}>if {props.condition}</span>
          ) : null}
          {props.node?.script ? <span className="dlg-chip" title={`Runs ${props.node.script}`}>{props.node.script}</span> : null}
          {props.node?.voResRef ? <i className="fa-solid fa-volume-high dlg-card__mark" title={`Voice: ${props.node.voResRef}`} role="img" aria-label="Has a voice clip" /> : null}
          {shared ? <span className="dlg-card__mark" title={`${props.shared} links lead here`}><i className="fa-solid fa-link" aria-hidden /> {props.shared}</span> : null}
        </div>
        <div className="dlg-card__body">
          {title ? <strong>{title} </strong> : null}{copy.body}
        </div>
      </button>
      {hasActions ? (
        <div className="dlg-card__actions">
          {props.canReorder ? (
            <>
              <ActionBtn
                title={props.layout === "vertical" ? "Move left" : "Move up"}
                icon={props.layout === "vertical" ? "fa-arrow-left" : "fa-arrow-up"}
                disabled={!props.canMoveUp}
                onClick={() => props.onMoveUp?.()}
              />
              <ActionBtn
                title={props.layout === "vertical" ? "Move right" : "Move down"}
                icon={props.layout === "vertical" ? "fa-arrow-right" : "fa-arrow-down"}
                disabled={!props.canMoveDown}
                onClick={() => props.onMoveDown?.()}
              />
            </>
          ) : null}
          {props.canUnlink ? (
            <ActionBtn title="Unlink" icon="fa-link-slash" onClick={() => props.onUnlink?.()} />
          ) : null}
          {props.canDelete && props.node ? (
            <ActionBtn title="Delete node" icon="fa-trash" danger onClick={() => props.onDelete?.()} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function edgePath(x0: number, y0: number, x1: number, y1: number, layout: DLGGraphLayout): string {
  if (layout === "vertical") {
    const mid = (y0 + y1) / 2;
    return `M ${x0} ${y0} C ${x0} ${mid}, ${x1} ${mid}, ${x1} ${y1}`;
  }
  const mid = (x0 + x1) / 2;
  return `M ${x0} ${y0} C ${mid} ${y0}, ${mid} ${y1}, ${x1} ${y1}`;
}

export const DLGFocusGraph: React.FC<DLGFocusGraphProps> = ({
  dlg,
  selectedId,
  texts,
  inboundTotal,
  onSelect,
  onWalkTo,
  onAddChild,
  onLinkChild,
  onEditText,
  onLineMenu,
  onStartsMenu,
  onReorderLink,
  onUnlink,
  onDeleteNode,
  walkthrough,
  layout,
  onLayoutChange,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Size>({ width: 0, height: 0 });
  // Unset, the view fits itself to the cards: until it is zoomed, or moved for the line it was moved on.
  const [zoom, setZoom] = useState<number | undefined>(undefined);
  const [moved, setMoved] = useState<{ of: string | undefined; pan: Point } | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  // How many links each side shows; more on request, back to the start for another line.
  const [shown, setShown] = useState({ of: selectedId, cap: DLG_NEIGHBOR_CAP });
  const cap = shown.of === selectedId ? shown.cap : DLG_NEIGHBOR_CAP;

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => setView({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const neighborhood = useMemo(() => {
    if (!selectedId) {
      const outbound = dlg.startingLinks.map((link) => ({
        link,
        node: dlg.getNode(link.targetId),
        fromId: "start",
      }));
      return {
        center: undefined,
        inbound: [],
        outbound: outbound.slice(0, cap),
        inboundHidden: 0,
        outboundHidden: Math.max(0, outbound.length - cap),
        inboundTotal: 0,
        outboundTotal: outbound.length,
      };
    }
    return buildFocusNeighborhood(dlg, selectedId, cap);
  }, [dlg, selectedId, cap, dlg.entries.length, dlg.replies.length, dlg.startingLinks.length, texts]);

  const inbound = neighborhood.inbound;
  const outbound = neighborhood.outbound;
  const geom = placeGraph(layout, inbound.length, outbound.length, view);
  const scale = zoom ?? fitScale(geom.bounds, view);
  const pan = moved && moved.of === selectedId ? moved.pan : fitPan(geom.bounds, view, scale);
  const ownerId = selectedId || "start";
  const addLabel = !selectedId
    ? "Add starting entry"
    : neighborhood.center?.kind === "reply"
      ? "Add entry"
      : "Add reply";

  const zoomBy = (factor: number, at: Point = { x: 0, y: 0 }) => {
    const next = zoomAt(pan, scale, factor, at);
    setZoom(next.scale);
    setMoved({ of: selectedId, pan: next.pan });
  };
  const fit = () => {
    setZoom(undefined);
    setMoved(undefined);
  };

  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  // React's own wheel listener can't keep the page from scrolling.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const by = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      zoomRef.current(Math.exp(Math.max(-200, Math.min(200, -by)) * 0.0012), {
        x: e.clientX - box.left - box.width / 2,
        y: e.clientY - box.top - box.height / 2,
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    if ((e.target as HTMLElement).closest(".dlg-card, .dlg-graph__add, .dlg-graph__layout")) {
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) {
      return;
    }
    setMoved({
      of: selectedId,
      pan: {
        x: drag.current.px + (e.clientX - drag.current.x),
        y: drag.current.py + (e.clientY - drag.current.y),
      },
    });
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const lines: React.ReactNode[] = [];
  const toEdge = (x0: number, y0: number, x1: number, y1: number, key: string, kind: string, gated: boolean) => {
    lines.push(
      <path
        key={key}
        className={`dlg-graph__edge dlg-graph__edge--${kind}${gated ? " is-gated" : ""}`}
        d={edgePath(x0, y0, x1, y1, layout)}
      />,
    );
  };

  const down = layout === "vertical";
  inbound.forEach((edge, i) => {
    const { x, y } = geom.inbound[i];
    const kind = edge.fromId === "start" ? "start" : (edge.node?.kind || "entry");
    const gated = !!dlgConditionLabel(edge.link);
    if (down) toEdge(x + CARD.width / 2, y + CARD.height, 0, -CENTER_CARD.height / 2, `in-${edge.link.id}`, kind, gated);
    else toEdge(x + CARD.width, y + CARD.height / 2, -CENTER_CARD.width / 2, 0, `in-${edge.link.id}`, kind, gated);
  });
  outbound.forEach((edge, i) => {
    const { x, y } = geom.outbound[i];
    const kind = edge.node?.kind || "reply";
    const gated = !!dlgConditionLabel(edge.link);
    if (down) toEdge(0, CENTER_CARD.height / 2, x + CARD.width / 2, y, `out-${edge.link.id}`, kind, gated);
    else toEdge(CENTER_CARD.width / 2, 0, x, y + CARD.height / 2, `out-${edge.link.id}`, kind, gated);
  });

  const clickEdge = (edge: DLGNeighborhoodEdge, role: "in" | "out") => {
    const id = role === "in" ? edge.fromId : edge.link.targetId;
    if (id === "start") {
      onSelect("root");
      return;
    }
    if (walkthrough && role === "out") {
      onWalkTo(edge.link.targetId, edge.link);
      return;
    }
    onSelect(id);
  };

  const setLayout = (next: DLGGraphLayout) => {
    if (next !== layout) {
      onLayoutChange(next);
    }
  };

  return (
    <div
      ref={viewportRef}
      className={`dlg-graph dlg-graph--${layout}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <div
        className="dlg-graph__world"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
      >
        <svg className="dlg-graph__svg" width={1} height={1}>
          {lines}
        </svg>
        <div className="dlg-graph__layer">
          {inbound.length ? (
            <div className="dlg-graph__col-label" style={{ left: geom.inLabel.x, top: geom.inLabel.y }}>Leads here</div>
          ) : null}
          {outbound.length ? (
            <div className="dlg-graph__col-label" style={{ left: geom.outLabel.x, top: geom.outLabel.y }}>{selectedId ? "Goes on to" : "Starts"}</div>
          ) : null}
          {inbound.map((edge, i) => (
            <div
              key={edge.link.id}
              className="dlg-graph__slot"
              style={{ left: geom.inbound[i].x, top: geom.inbound[i].y, ...CARD }}
            >
              {edge.fromId === "start" ? (
                <div className="dlg-card dlg-card--start dlg-card--link" onContextMenu={onStartsMenu}>
                  <button type="button" className="dlg-card__hit" onClick={() => onSelect("root")}>
                    <div className="dlg-card__meta">
                      <span className="dlg-card__kind dlg-card__kind--start">Start</span>
                      {dlgConditionLabel(edge.link) ? (
                        <span className="dlg-chip dlg-chip--cond">if {dlgConditionLabel(edge.link)}</span>
                      ) : null}
                    </div>
                    <div className="dlg-card__body">The conversation can start here</div>
                  </button>
                  <div className="dlg-card__actions">
                    <ActionBtn title="Unlink start" icon="fa-link-slash" onClick={() => onUnlink(edge.link.id)} />
                  </div>
                </div>
              ) : (
                <DLGNodeCard
                  node={edge.node}
                  name={edge.node && dlg.lineName(edge.node.id)}
                  role="link"
                  texts={texts}
                  shared={edge.node ? inboundTotal(edge.node.id) : 0}
                  condition={dlgConditionLabel(edge.link)}
                  canUnlink
                  canDelete={!!edge.node}
                  onClick={() => clickEdge(edge, "in")}
                  onContextMenu={(e) => edge.node && onLineMenu(e, edge.node.id)}
                  onUnlink={() => onUnlink(edge.link.id)}
                  onDelete={() => edge.node && onDeleteNode(edge.node.id)}
                />
              )}
            </div>
          ))}
          <div
            className="dlg-graph__slot"
            style={{ left: -CENTER_CARD.width / 2, top: -CENTER_CARD.height / 2, ...CENTER_CARD }}
          >
            {selectedId === "root" || !neighborhood.center ? (
              <div className="dlg-card dlg-card--start dlg-card--node is-selected" onContextMenu={onStartsMenu}>
                <button type="button" className="dlg-card__hit" onClick={() => onSelect("root")}>
                  <div className="dlg-card__meta">
                    <span className="dlg-card__kind dlg-card__kind--start">Conversation</span>
                  </div>
                  <div className="dlg-card__body">
                    {dlg.voId ? <strong>{dlg.voId} </strong> : null}
                    {dlg.entries.length} entries · {dlg.replies.length} replies
                  </div>
                </button>
              </div>
            ) : (
              <DLGNodeCard
                node={neighborhood.center}
                name={dlg.lineName(neighborhood.center.id)}
                role="node"
                texts={texts}
                selected
                shared={inboundTotal(neighborhood.center.id)}
                canDelete
                onClick={onEditText}
                onContextMenu={(e) => onLineMenu(e, neighborhood.center!.id)}
                onDelete={() => onDeleteNode(neighborhood.center!.id)}
              />
            )}
          </div>
          {outbound.map((edge, i) => (
            <div
              key={edge.link.id}
              className="dlg-graph__slot"
              style={{ left: geom.outbound[i].x, top: geom.outbound[i].y, ...CARD }}
            >
              <DLGNodeCard
                node={edge.node}
                name={edge.node && dlg.lineName(edge.node.id)}
                role="link"
                texts={texts}
                shared={edge.node ? inboundTotal(edge.node.id) : 0}
                condition={dlgConditionLabel(edge.link)}
                layout={layout}
                canReorder
                canMoveUp={i > 0}
                canMoveDown={i < neighborhood.outboundTotal - 1}
                canUnlink
                canDelete={!!edge.node}
                onClick={() => clickEdge(edge, "out")}
                onContextMenu={(e) => onLineMenu(e, edge.link.targetId, { id: edge.link.id, ownerId })}
                onMoveUp={() => onReorderLink(ownerId, edge.link.id, -1)}
                onMoveDown={() => onReorderLink(ownerId, edge.link.id, 1)}
                onUnlink={() => onUnlink(edge.link.id)}
                onDelete={() => edge.node && onDeleteNode(edge.node.id)}
              />
            </div>
          ))}
          <div className="dlg-graph__add" style={{ left: geom.add.x, top: geom.add.y, width: CENTER_CARD.width }}>
            <button type="button" className="dlg-graph__add-new" title="Ctrl+Enter" onClick={onAddChild}>
              <i className="fa-solid fa-plus" aria-hidden /> {addLabel}
            </button>
            <button type="button" title="Link a line that is there already" onClick={onLinkChild}>
              <i className="fa-solid fa-link" aria-hidden /> Link existing
            </button>
          </div>
        </div>
      </div>
      {(neighborhood.inboundHidden > 0 || neighborhood.outboundHidden > 0) ? (
        <button
          type="button"
          className="dlg-graph__more"
          title={`Show up to ${DLG_NEIGHBOR_CAP} more on each side`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setShown({ of: selectedId, cap: cap + DLG_NEIGHBOR_CAP });
          }}
        >
          Show more ({[
            neighborhood.inboundHidden > 0 ? `${neighborhood.inboundHidden} leading here` : "",
            neighborhood.outboundHidden > 0 ? `${neighborhood.outboundHidden} leading on` : "",
          ].filter(Boolean).join(", ")})
        </button>
      ) : null}
      <div className="dlg-graph__layout" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="dlg-graph__layout-btn" title="Zoom out" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
          <i className="fa-solid fa-minus" aria-hidden />
        </button>
        <button type="button" className="dlg-graph__layout-btn dlg-graph__fit" title="Fit all cards in view" aria-label="Fit all cards in view" onClick={fit}>
          {Math.round(scale * 100)}%
        </button>
        <button type="button" className="dlg-graph__layout-btn" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
          <i className="fa-solid fa-plus" aria-hidden />
        </button>
        <button
          type="button"
          className={`dlg-graph__layout-btn${layout === "horizontal" ? " is-active" : ""}`}
          title="Horizontal layout"
          aria-label="Horizontal layout"
          aria-pressed={layout === "horizontal"}
          onClick={() => setLayout("horizontal")}
        >
          <i className="fa-solid fa-arrows-left-right" aria-hidden />
        </button>
        <button
          type="button"
          className={`dlg-graph__layout-btn${layout === "vertical" ? " is-active" : ""}`}
          title="Vertical layout"
          aria-label="Vertical layout"
          aria-pressed={layout === "vertical"}
          onClick={() => setLayout("vertical")}
        >
          <i className="fa-solid fa-arrows-up-down" aria-hidden />
        </button>
      </div>
    </div>
  );
};
