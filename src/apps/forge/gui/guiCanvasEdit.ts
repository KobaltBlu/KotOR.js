/**
 * Moving, resizing and copying controls of a GUI (.gui) layout.
 *
 * @file guiCanvasEdit.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { cloneGffStruct } from "@apps/forge/helpers/gffMerge";
import {
  ensureGuiControlsList,
  ensureNestedStruct,
  getGuiControlsList,
  getNestedStruct,
  getScalarFieldValue,
  GUI_MOVETO_DIRS,
  GUI_MOVETO_NONE,
  nextGuiControlId,
  readGuiControlId,
  readGuiParentTag,
  readGuiTag,
  setScalarField,
  type GUIOutlineNode,
} from "@apps/forge/gui/guiOutline";

/** The side or corner a control is resized by, as compass points. */
export type GuiEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface GuiExtent { left: number; top: number; width: number; height: number }

interface GuiPoint { x: number; y: number }
interface GuiBox { min: GuiPoint; max: GuiPoint }

/** Side of a resize handle, in pixels of the preview. */
export const GUI_HANDLE_SIZE = 7;
/** Shorter sides have no handle in the middle, which would touch those at the corners. */
const MIDDLE_HANDLE_MIN = 24;
/** How far a copy lands from the control it would cover. */
const PASTE_OFFSET = 10;

const asInt = (value: number | string): number => Math.trunc(Number(value)) || 0;

export function readGuiExtent(struct: GFFStruct | undefined): GuiExtent | undefined {
  const extent = getNestedStruct(struct, "EXTENT");
  if (!extent) return undefined;
  const read = (label: string) => asInt(getScalarFieldValue(extent, label, 0));
  return { left: read("LEFT"), top: read("TOP"), width: read("WIDTH"), height: read("HEIGHT") };
}

export function writeGuiExtent(struct: GFFStruct, extent: GuiExtent): void {
  const target = ensureNestedStruct(struct, "EXTENT");
  setScalarField(target, "LEFT", GFFDataType.INT, extent.left);
  setScalarField(target, "TOP", GFFDataType.INT, extent.top);
  setScalarField(target, "WIDTH", GFFDataType.INT, extent.width);
  setScalarField(target, "HEIGHT", GFFDataType.INT, extent.height);
}

/** Where a control's resize handles are: just outside its box, in the preview's space (Y up). */
export function guiHandles(box: GuiBox): Array<GuiPoint & { edge: GuiEdge }> {
  const out = GUI_HANDLE_SIZE / 2;
  const [left, right, bottom, top] = [box.min.x - out, box.max.x + out, box.min.y - out, box.max.y + out];
  const [middleX, middleY] = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2];
  const handles: Array<GuiPoint & { edge: GuiEdge }> = [
    { edge: "nw", x: left, y: top },
    { edge: "ne", x: right, y: top },
    { edge: "sw", x: left, y: bottom },
    { edge: "se", x: right, y: bottom },
  ];
  if (box.max.x - box.min.x >= MIDDLE_HANDLE_MIN) {
    handles.push({ edge: "n", x: middleX, y: top }, { edge: "s", x: middleX, y: bottom });
  }
  if (box.max.y - box.min.y >= MIDDLE_HANDLE_MIN) {
    handles.push({ edge: "w", x: left, y: middleY }, { edge: "e", x: right, y: middleY });
  }
  return handles;
}

export function guiHandleAt(box: GuiBox, point: GuiPoint): GuiEdge | undefined {
  const reach = GUI_HANDLE_SIZE / 2 + 1;
  return guiHandles(box).find(({ x, y }) => Math.abs(point.x - x) <= reach && Math.abs(point.y - y) <= reach)?.edge;
}

/** An extent after its edge was dragged by `dx`, `dy` (down is positive). The other edges stay. */
export function resizeGuiExtent(extent: GuiExtent, edge: GuiEdge, dx: number, dy: number): GuiExtent {
  const next = { ...extent };
  if (edge.includes("e")) next.width = Math.max(1, extent.width + dx);
  if (edge.includes("s")) next.height = Math.max(1, extent.height + dy);
  if (edge.includes("w")) {
    next.width = Math.max(1, extent.width - dx);
    next.left = extent.left + extent.width - next.width;
  }
  if (edge.includes("n")) {
    next.height = Math.max(1, extent.height - dy);
    next.top = extent.top + extent.height - next.height;
  }
  return next;
}

/** A control and all under it. The games place each by the whole panel, not by its parent. */
export function guiBranchStructs(node: GUIOutlineNode): GFFStruct[] {
  return [node.struct, ...node.children.flatMap(guiBranchStructs)];
}

export interface GuiClipboard {
  /** The copied control first, then all under it. */
  controls: GFFStruct[];
  /** The layout it is from: another's control IDs mean nothing here. */
  from: object;
}

let clipboard: GuiClipboard | undefined;

export const getGuiClipboard = (): GuiClipboard | undefined => clipboard;
export const setGuiClipboard = (next: GuiClipboard | undefined): void => { clipboard = next; };

export const copyGuiBranch = (node: GUIOutlineNode, from: object): GuiClipboard =>
  ({ controls: guiBranchStructs(node).map(cloneGffStruct), from });

function freeTag(used: Set<string>, tag: string): string {
  let free = tag || "CTRL";
  const base = free.replace(/\d+$/, "");
  for (let i = 2; used.has(free.toLowerCase()); i++) free = `${base}${i}`;
  used.add(free.toLowerCase());
  return free;
}

/**
 * Add a copy to the layout, with names and IDs of its own. It goes under the
 * control its original was under, or the panel when that isn't here.
 * Returns where in the list the copied control is.
 */
export function pasteGuiBranch(gff: GFFObject, copied: GuiClipboard, into: object): number {
  const root = gff.RootNode;
  const there = [...getGuiControlsList(root)];
  const used = new Set([root, ...there].map((struct) => readGuiTag(struct).toLowerCase()));
  const controls = copied.controls.map(cloneGffStruct);

  const parentTag = readGuiParentTag(controls[0]).toLowerCase();
  const parent = [root, ...there].find((struct) => !!parentTag && readGuiTag(struct).toLowerCase() === parentTag);

  const tags = new Map<string, string>();
  const ids = new Map<number, number>();
  let nextId = nextGuiControlId(gff);
  const made = controls.map((struct) => {
    const [oldTag, oldId] = [readGuiTag(struct), readGuiControlId(struct)];
    const tag = freeTag(used, oldTag);
    const id = nextId++;
    if (oldTag && !tags.has(oldTag.toLowerCase())) tags.set(oldTag.toLowerCase(), tag);
    if (oldId !== GUI_MOVETO_NONE && !ids.has(oldId)) ids.set(oldId, id);
    return { struct, tag, id };
  });

  for (const { struct, tag, id } of made) {
    if (struct === controls[0]) {
      setScalarField(struct, "Obj_Parent", GFFDataType.CEXOSTRING, readGuiTag(parent ?? root));
      if (!parent) setScalarField(struct, "Obj_ParentID", GFFDataType.INT, readGuiControlId(root));
    } else {
      const above = tags.get(readGuiParentTag(struct).toLowerCase());
      const aboveId = ids.get(asInt(getScalarFieldValue(struct, "Obj_ParentID", GUI_MOVETO_NONE)));
      if (above) setScalarField(struct, "Obj_Parent", GFFDataType.CEXOSTRING, above);
      if (aboveId !== undefined) setScalarField(struct, "Obj_ParentID", GFFDataType.INT, aboveId);
    }
    setScalarField(struct, "TAG", GFFDataType.CEXOSTRING, tag);
    setScalarField(struct, "ID", GFFDataType.INT, id);
    // The row and scroll bar of a list name the list they are part of.
    for (const part of ["PROTOITEM", "SCROLLBAR"].map((label) => getNestedStruct(struct, label))) {
      if (part?.hasField("Obj_Parent")) setScalarField(part, "Obj_Parent", GFFDataType.CEXOSTRING, tag);
      if (part?.hasField("Obj_ParentID")) setScalarField(part, "Obj_ParentID", GFFDataType.INT, id);
    }
    const moveTo = getNestedStruct(struct, "MOVETO");
    for (const dir of moveTo ? GUI_MOVETO_DIRS : []) {
      const target = asInt(getScalarFieldValue(moveTo, dir, GUI_MOVETO_NONE));
      const now = ids.get(target) ?? (copied.from === into ? target : GUI_MOVETO_NONE);
      if (now !== target) setScalarField(moveTo!, dir, GFFDataType.INT, now);
    }
  }

  const start = readGuiExtent(controls[0]);
  if (start) {
    const taken = new Set(there.map(readGuiExtent).map((extent) => `${extent?.left},${extent?.top}`));
    let by = 0;
    while (taken.has(`${start.left + by},${start.top + by}`)) by += PASTE_OFFSET;
    for (const struct of by ? controls : []) {
      const extent = readGuiExtent(struct);
      if (extent) writeGuiExtent(struct, { ...extent, left: extent.left + by, top: extent.top + by });
    }
  }

  const list = ensureGuiControlsList(root);
  controls.forEach((struct) => list.addChildStruct(struct));
  return there.length;
}
