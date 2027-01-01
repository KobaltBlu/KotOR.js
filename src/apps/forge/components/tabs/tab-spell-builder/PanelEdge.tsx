import React, { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { keepPanelWidths, mostWidth, onPanelWidths, PANEL_WIDTHS, panelWidth, setPanelWidth, type SidePanel } from "@apps/forge/spell-builder/panelWidths";

const STEP = 10;
const BIG_STEP = 50;

/** The edge between a side panel and the stage, which makes the panel wider or narrower. */
export function PanelEdge({ panel, label }: { panel: SidePanel; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useSyncExternalStore(onPanelWidths, () => panelWidth(panel));
  const isList = panel === "list";

  useLayoutEffect(() => {
    ref.current?.parentElement?.style.setProperty(`--${panel}-width`, `${width}px`);
  }, [panel, width]);

  /** As wide as it is on the page, which is less than asked for in a small window, and the widest it can be. */
  const measure = (): { now: number; most: number } => {
    const edge = ref.current!;
    const widthOf = (element: Element | null): number => element?.getBoundingClientRect().width ?? 0;
    const tools = edge.parentElement!;
    const [own, other] = isList ? [tools.firstElementChild, tools.lastElementChild] : [tools.lastElementChild, tools.firstElementChild];
    return { now: widthOf(own), most: mostWidth(panel, widthOf(tools), widthOf(other)) };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const edge = e.currentTarget;
    const { now, most } = measure();
    const from = e.clientX;
    let isMoved = false;
    edge.setPointerCapture(e.pointerId);
    const move = ({ clientX }: PointerEvent) => {
      if (!isMoved && clientX === from) return;
      isMoved = true;
      setPanelWidth(panel, now + (isList ? clientX - from : from - clientX), most);
    };
    const stop = () => {
      edge.removeEventListener("pointermove", move);
      edge.removeEventListener("lostpointercapture", stop);
      if (isMoved) keepPanelWidths();
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("lostpointercapture", stop);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const { now, most } = measure();
    const step = e.shiftKey ? BIG_STEP : STEP;
    const wider = isList ? "ArrowRight" : "ArrowLeft";
    const narrower = isList ? "ArrowLeft" : "ArrowRight";
    if (e.key === wider) setPanelWidth(panel, now + step, most);
    else if (e.key === narrower) setPanelWidth(panel, now - step, most);
    else if (e.key === "Home") setPanelWidth(panel, PANEL_WIDTHS[panel].least);
    else if (e.key === "End") setPanelWidth(panel, most, most);
    else if (e.key === "Enter") setPanelWidth(panel, PANEL_WIDTHS[panel].usual);
    else return;
    e.preventDefault();
    keepPanelWidths();
  };

  return (
    <div
      ref={ref} className="spell-panel-edge" role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={label} aria-valuenow={width} aria-valuemin={PANEL_WIDTHS[panel].least} aria-valuetext={`${width} pixels`}
      title="Drag to resize. Double-click for the usual width"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        setPanelWidth(panel, PANEL_WIDTHS[panel].usual);
        keepPanelWidths();
      }}
    />
  );
}
