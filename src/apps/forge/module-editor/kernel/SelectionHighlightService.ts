/**
 * Always-on outlines for module-editor dynamic GIT objects, drawn by the
 * viewport in screen space around each object's silhouette. Idle = subtle;
 * hovered = brighter; selected = strongest, and still shown through
 * geometry in front of it. Rooms are excluded.
 *
 * @file SelectionHighlightService.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Color, LinearSRGBColorSpace } from "@math";
import type { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";
import type * as KotOR from "@apps/forge/KotOR";
import { HIGHLIGHT_SELECTED_COLOR } from "@apps/forge/module-editor/kernel/highlightColors";

export { HIGHLIGHT_SELECTED_COLOR };
export const HIGHLIGHT_IDLE_COLOR = 0x44aaff;
export const HIGHLIGHT_HOVER_COLOR = 0x9fd4ff;
export const HIGHLIGHT_IDLE_OPACITY = 0.55;
export const HIGHLIGHT_HOVER_OPACITY = 0.9;
export const HIGHLIGHT_SELECTED_OPACITY = 1;
/** Outline widths in CSS pixels. */
export const HIGHLIGHT_IDLE_WIDTH = 1;
export const HIGHLIGHT_HOVER_WIDTH = 2;
export const HIGHLIGHT_SELECTED_WIDTH = 2.5;

const linear = (hex: number) => new Color(hex).getHex(LinearSRGBColorSpace);

/** Idle outlines only where the object is in view; they would clutter the view through walls. */
const IDLE_GPU = { color: linear(HIGHLIGHT_IDLE_COLOR), opacity: HIGHLIGHT_IDLE_OPACITY, width: HIGHLIGHT_IDLE_WIDTH, priority: 0 };
/** Hover and selection still show, dimmer, through whatever is in front, and a selection is tinted there. */
const HOVER_GPU = { color: linear(HIGHLIGHT_HOVER_COLOR), opacity: HIGHLIGHT_HOVER_OPACITY, width: HIGHLIGHT_HOVER_WIDTH, hiddenOpacity: 0.35, priority: 1 };
const SELECTED_GPU = {
  color: linear(HIGHLIGHT_SELECTED_COLOR), opacity: HIGHLIGHT_SELECTED_OPACITY, width: HIGHLIGHT_SELECTED_WIDTH,
  hiddenOpacity: 0.45, hiddenFill: 0.12, priority: 2,
};

interface OutlineEntry {
  selected: boolean;
}

interface OutlineSourceNode {
  odysseyModelNode?: { nodeType?: number };
  userData?: Record<string, any>;
  children: readonly OutlineSourceNode[];
}

const MESH_NODE = 0x020;

/** Model mesh nodes the outline covers (not editor handles or walkmeshes). */
function countOutlineSources(node: OutlineSourceNode): number {
  let count = 0;
  const type = node.odysseyModelNode?.nodeType ?? 0;
  if ((type & MESH_NODE) === MESH_NODE && node.userData?.vertexHandleRoot === undefined) count++;
  for (const child of node.children) count += countOutlineSources(child);
  return count;
}

/** True for GIT instance types that should show highlights (not rooms). */
export function isHighlightableGameObject(object: ForgeGameObject | undefined | null): boolean {
  return !!object && !(object instanceof ForgeRoom);
}

export class SelectionHighlightService {
  private entries = new Map<ForgeGameObject, OutlineEntry>();
  /** The object under the cursor, outlined brighter than idle (selection wins). */
  private hovered: ForgeGameObject | undefined;

  /** Set the object under the cursor; returns whether that changed. */
  setHovered(object: ForgeGameObject | undefined): boolean {
    const next = object && this.entries.has(object) ? object : undefined;
    if (next === this.hovered) {
      return false;
    }
    this.hovered = next;
    return true;
  }

  attach(object: ForgeGameObject): void {
    if (!isHighlightableGameObject(object)) {
      return;
    }
    this.detach(object);
    this.entries.set(object, { selected: false });
  }

  refresh(object: ForgeGameObject): void {
    if (!isHighlightableGameObject(object)) {
      return;
    }
    const wasSelected = this.entries.get(object)?.selected === true;
    this.attach(object);
    if (wasSelected) {
      this.setObjectSelected(object, true);
    }
  }

  detach(object: ForgeGameObject): void {
    this.entries.delete(object);
    if (this.hovered === object) {
      this.hovered = undefined;
    }
  }

  clear(): void {
    const objects = Array.from(this.entries.keys());
    for (const object of objects) {
      this.detach(object);
    }
  }

  setSelected(objects: readonly ForgeGameObject[]): void {
    const selected = new Set(objects.filter(isHighlightableGameObject));
    for (const [object, entry] of this.entries) {
      const next = selected.has(object);
      if (entry.selected === next) {
        continue;
      }
      entry.selected = next;
    }
  }

  setObjectSelected(object: ForgeGameObject, selected: boolean): void {
    const entry = this.entries.get(object);
    if (!entry || entry.selected === selected) {
      return;
    }
    entry.selected = selected;
  }

  /**
   * The outlines as the WebGPU viewport draws them: each outlined object's
   * container, idle, hovered or selected style (colours linear).
   */
  *gpuHighlights(): Generator<KotOR.ForgeHighlight> {
    for (const [object, entry] of this.entries) {
      const style = entry.selected ? SELECTED_GPU : object === this.hovered ? HOVER_GPU : IDLE_GPU;
      yield { root: object.container, ...style };
    }
  }

  has(object: ForgeGameObject): boolean {
    return this.entries.has(object);
  }

  /** How many model meshes the object's outline wraps (0 when it has none). */
  getMeshCount(object: ForgeGameObject): number {
    return this.entries.has(object) ? countOutlineSources(object.container as unknown as OutlineSourceNode) : 0;
  }

  /** Attach outlines for every highlightable instance currently on the area. */
  attachAllFromArea(area: {
    creatures?: ForgeGameObject[];
    doors?: ForgeGameObject[];
    placeables?: ForgeGameObject[];
    items?: ForgeGameObject[];
    triggers?: ForgeGameObject[];
    encounters?: ForgeGameObject[];
    waypoints?: ForgeGameObject[];
    sounds?: ForgeGameObject[];
    stores?: ForgeGameObject[];
    cameras?: ForgeGameObject[];
  } | undefined | null): void {
    if (!area) {
      return;
    }
    const lists = [
      area.creatures,
      area.doors,
      area.placeables,
      area.items,
      area.triggers,
      area.encounters,
      area.waypoints,
      area.sounds,
      area.stores,
      area.cameras,
    ];
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i];
      if (!list) {
        continue;
      }
      for (let j = 0; j < list.length; j++) {
        this.attach(list[j]);
      }
    }
  }
}
