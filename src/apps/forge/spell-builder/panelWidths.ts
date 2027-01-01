/** The two panels beside the stage, in both spell tools. */
export type SidePanel = "list" | "details";

export const PANEL_WIDTHS: Record<SidePanel, { usual: number; least: number }> = {
  list: { usual: 300, least: 200 },
  details: { usual: 340, least: 240 },
};
/** The stage is left at least this much. */
export const LEAST_STAGE = 360;

const KEY = "forge.spellTools.panelWidths";
const listeners = new Set<() => void>();
let widths: Record<SidePanel, number> | undefined;

function readWidths(): Record<SidePanel, number> {
  let kept: Partial<Record<SidePanel, unknown>> = {};
  try {
    kept = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch { /* As if none were kept. */ }
  const widthOf = (panel: SidePanel): number => {
    const width = Number(kept[panel]);
    return Number.isFinite(width) && width >= PANEL_WIDTHS[panel].least ? width : PANEL_WIDTHS[panel].usual;
  };
  return { list: widthOf("list"), details: widthOf("details") };
}

export const panelWidth = (panel: SidePanel): number => (widths ??= readWidths())[panel];

/** The widest a panel can be beside another one. */
export const mostWidth = (panel: SidePanel, room: number, other: number): number => Math.max(PANEL_WIDTHS[panel].least, Math.floor(room - other - LEAST_STAGE));

export function setPanelWidth(panel: SidePanel, width: number, most = Infinity): void {
  panelWidth(panel);
  widths = { ...widths!, [panel]: Math.round(Math.max(PANEL_WIDTHS[panel].least, Math.min(most, width))) };
  listeners.forEach((listener) => listener());
}

/** Keep the widths for the next time Forge is opened. */
export function keepPanelWidths(): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(widths));
  } catch { /* They last until Forge is closed. */ }
}

export function onPanelWidths(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
