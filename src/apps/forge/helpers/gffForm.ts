/**
 * Reading and writing the fields of a GFF file for editors made of a plain
 * form. Only the field that was edited is written, so everything else in the
 * file, talk table names included, stays as it was.
 *
 * @file gffForm.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

export type GffFormKind = "text" | "comment" | "loc" | "script" | "texture" | "number" | "check" | "color" | "choice" | "table";

export interface GffFormField {
  /** Label in the file, or the way to it through structs: "Map.NorthAxis". */
  path: string;
  /** Used when the file does not have the field yet. */
  type: GFFDataType;
  kind: GffFormKind;
  label: string;
  info: string;
  step?: number;
  maxLength?: number;
  choices?: Array<[number, string]>;
  /** The 2DA a number is a row of. */
  table?: string;
  /** One bit of a number, shown as a checkbox. */
  bit?: number;
  /** Only the second game reads it. */
  tslOnly?: boolean;
}

export interface GffFormSection {
  id: string;
  label: string;
  icon: string;
  fields: GffFormField[];
  /** Also shown as a table, one row for each struct of a list. */
  list?: { path: string; empty: string; columns: GffFormField[] };
}

/** What the whole number types can hold. */
export const GFF_NUMBER_RANGES: Partial<Record<GFFDataType, [number, number]>> = {
  [GFFDataType.BYTE]: [0, 0xff],
  [GFFDataType.CHAR]: [-0x80, 0x7f],
  [GFFDataType.WORD]: [0, 0xffff],
  [GFFDataType.SHORT]: [-0x8000, 0x7fff],
  [GFFDataType.DWORD]: [0, 0xffffffff],
  [GFFDataType.INT]: [-0x80000000, 0x7fffffff],
};

/** A number a field of this type can hold: the nearest one when `value` doesn't fit. */
export function fitNumber(type: GFFDataType, value: number): number {
  const range = GFF_NUMBER_RANGES[type];
  if (!Number.isFinite(value)) return 0;
  return range ? Math.min(range[1], Math.max(range[0], Math.trunc(value))) : value;
}

function findField(root: GFFStruct, path: string): GFFField | undefined {
  const parts = path.split(".");
  const label = parts.pop() as string;
  let struct: GFFStruct | undefined = root;
  for (const part of parts) struct = struct?.getFieldByLabel(part)?.getChildStructs()[0];
  return struct?.getFieldByLabel(label);
}

/** The value as the form shows it, or undefined when the file has no such field. */
export function readGffField(root: GFFStruct, field: GffFormField): string | number | boolean | CExoLocString | undefined {
  const found = findField(root, field.path);
  if (!found) return undefined;
  if (field.kind === "loc") return found.getCExoLocString();
  const value = found.getValue();
  if (field.bit !== undefined) return !!(Number(value) & field.bit);
  return field.kind === "check" ? !!value : value;
}

export function writeGffField(root: GFFStruct, field: GffFormField, value: string | number | boolean | CExoLocString): void {
  let found = findField(root, field.path);
  if (!found) {
    const parts = field.path.split(".");
    const label = parts.pop() as string;
    let struct = root;
    for (const part of parts) {
      let holder = struct.getFieldByLabel(part);
      if (!holder) {
        holder = new GFFField(GFFDataType.STRUCT, part);
        struct.addField(holder);
      }
      if (!holder.getChildStructs().length) holder.addChildStruct(new GFFStruct(0));
      struct = holder.getChildStructs()[0];
    }
    found = new GFFField(field.type, label);
    struct.addField(found);
  }
  const type = found.getType() as GFFDataType;
  if (value instanceof CExoLocString) {
    found.setValue(value);
  } else if (field.bit !== undefined) {
    const bits = Number(found.getValue()) || 0;
    found.setValue((value ? bits | field.bit : bits & ~field.bit) >>> 0);
  } else if (typeof value === "string") {
    found.setValue(type === GFFDataType.RESREF ? value.trim().slice(0, 16) : value);
  } else {
    found.setValue(fitNumber(type, Number(value)));
  }
}

export function listStructs(root: GFFStruct, path: string): GFFStruct[] {
  return findField(root, path)?.getChildStructs() ?? [];
}
