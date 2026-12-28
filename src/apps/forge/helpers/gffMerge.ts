import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { CExoLocSubString } from "@core/resource/CExoLocSubString";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

/**
 * Editors rebuild a file from the fields they show. This puts only what the
 * user changed back into the file as it was, so fields an editor doesn't know,
 * number types and list order all survive a save.
 *
 * @file gffMerge.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** A struct as read, and what its editor wrote for it before anything was changed. */
export interface GffSource {
  original: GFFStruct;
  written: GFFStruct;
}

const RANGES: Record<number, [number, number] | undefined> = {
  [GFFDataType.BYTE]: [0, 0xff],
  [GFFDataType.CHAR]: [-0x80, 0x7f],
  [GFFDataType.WORD]: [0, 0xffff],
  [GFFDataType.SHORT]: [-0x8000, 0x7fff],
  [GFFDataType.DWORD]: [0, 0xffffffff],
  [GFFDataType.INT]: [-0x80000000, 0x7fffffff],
};

const isText = (type: GFFDataType) => type === GFFDataType.CEXOSTRING || type === GFFDataType.RESREF;
const isReal = (type: GFFDataType) => type === GFFDataType.FLOAT || type === GFFDataType.DOUBLE;
const plain = (value: any) => (typeof value === "boolean" ? Number(value) : value);

const sameParts = (a: any, b: any, parts: string[]) => parts.every((part) => a?.[part] === b?.[part]);

const sameLocString = (a: CExoLocString, b: CExoLocString) => {
  const [mine, theirs] = [a.getStrings().filter(Boolean), b.getStrings().filter(Boolean)];
  return a.getRESREF() === b.getRESREF()
    && mine.length === theirs.length
    && mine.every((text, i) => text.GetStringID() === theirs[i].GetStringID() && text.str === theirs[i].str);
};

const cloneText = (from: CExoLocString): CExoLocString => {
  const copy = new CExoLocString(from.getRESREF());
  from.getStrings().forEach((text, i) => { copy.strings[i] = new CExoLocSubString(text.GetStringID(), text.str); });
  return copy;
};

/** A copy that later edits to the source's texts and lists can't reach. */
export function cloneGffStruct(struct: GFFStruct): GFFStruct {
  const copy = new GFFStruct(struct.type);
  struct.fields.forEach((field) => {
    const twin = new GFFField(field.type, field.label, field.value);
    twin.data = field.data;
    twin.dataView = field.dataView;
    twin.childStructs = field.childStructs.map(cloneGffStruct);
    if (field.cexoLocString) twin.cexoLocString = cloneText(field.cexoLocString);
    if (field.vector) twin.vector = { x: field.vector.x, y: field.vector.y, z: field.vector.z };
    if (field.orientation) twin.orientation = { x: field.orientation.x, y: field.orientation.y, z: field.orientation.z, w: field.orientation.w };
    copy.addField(twin);
  });
  return copy;
}

export function sameGffField(a: GFFField, b: GFFField): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case GFFDataType.CEXOLOCSTRING:
      return sameLocString(a.cexoLocString, b.cexoLocString);
    case GFFDataType.VECTOR:
      return sameParts(a.vector, b.vector, ["x", "y", "z"]);
    case GFFDataType.ORIENTATION:
      return sameParts(a.orientation, b.orientation, ["x", "y", "z", "w"]);
    case GFFDataType.VOID:
      return a.data.length === b.data.length && a.data.every((byte, i) => byte === b.data[i]);
    case GFFDataType.STRUCT:
    case GFFDataType.LIST:
      return a.childStructs.length === b.childStructs.length
        && a.childStructs.every((child, i) => sameGffStruct(child, b.childStructs[i]));
    case GFFDataType.DWORD64:
    case GFFDataType.INT64:
      return a.getValue() === b.getValue();
    default:
      return plain(a.value) === plain(b.value);
  }
}

const sameFields = (a: GFFStruct, b: GFFStruct) => a.fields.length === b.fields.length
  && a.fields.every((field) => {
    const other = b.getFieldByLabel(field.label);
    return !!other && sameGffField(field, other);
  });

export function sameGffStruct(a: GFFStruct, b: GFFStruct): boolean {
  return a.type === b.type && sameFields(a, b);
}

/** The new value under the type and spelling the file already uses, when it fits. */
function inOriginalForm(original: GFFField, current: GFFField): GFFField {
  const value = plain(current.value);
  const range = RANGES[original.type];
  const fits = original.type === current.type
    || (isText(original.type) && isText(current.type))
    || (typeof value === "number" && (isReal(original.type) || (!!range && Number.isInteger(value) && value >= range[0] && value <= range[1])));
  if (!fits) return current;
  if (original.type === current.type) {
    current.label = original.label;
    return current;
  }
  return new GFFField(original.type, original.label, value);
}

/** Some editors only show one language of a text. */
function keepOtherLanguages(original: CExoLocString, written: GFFField, current: CExoLocString): void {
  const shown = (written.cexoLocString?.getStrings() ?? []).concat(current.getStrings()).map((text) => text.GetStringID());
  original.getStrings().filter((text) => !shown.includes(text.GetStringID())).forEach((text) => current.addSubString(text));
}

/** What says which thing a list entry is about: an item's file, or else a room's name or a plot's tag. */
function identity(struct: GFFStruct): string | undefined {
  const name = struct.fields.find((field) => field.type === GFFDataType.RESREF && field.value)
    ?? struct.fields.find((field) => field.type === GFFDataType.CEXOSTRING && field.value);
  return name ? String(name.value).toLowerCase() : undefined;
}

/** For each of `from`, the entry of `to` it stands for, or -1. */
function pair(from: GFFStruct[], to: GFFStruct[], same: ((a: GFFStruct, b: GFFStruct) => boolean)[]): number[] {
  const partner = from.map(() => -1);
  const taken = new Set<number>();
  same.forEach((test) => {
    const take = (i: number, j: number) => {
      if (partner[i] >= 0 || j >= to.length || taken.has(j) || !test(from[i], to[j])) return;
      partner[i] = j;
      taken.add(j);
    };
    // An entry that stayed where it was before one that moved.
    from.forEach((_, i) => take(i, i));
    from.forEach((_, i) => { for (let j = 0; j < to.length && partner[i] < 0; j++) take(i, j); });
  });
  // An entry edited where it is.
  partner.forEach((found, i) => {
    if (found < 0 && i < to.length && !taken.has(i)) {
      partner[i] = i;
      taken.add(i);
    }
  });
  return partner;
}

/** Whether `original` holds everything the editor wrote for it. */
const holds = (written: GFFStruct, original: GFFStruct) => written.fields.every((field) => {
  const kept = original.getFieldByLabel(field.label);
  if (!kept) return !field.value && !field.childStructs.length;
  return field.childStructs.length || kept.childStructs.length
    ? field.childStructs.length === kept.childStructs.length
    : kept.cexoLocString || field.cexoLocString || kept.vector || field.vector || plain(kept.value) === plain(field.value);
});

const sameIdentity = (a: GFFStruct, b: GFFStruct) => {
  const name = identity(a);
  return !!name && name === identity(b);
};

function mergeList(original: GFFField, written: GFFField, current: GFFField): GFFField {
  const [before, was, now] = [original.childStructs, written.childStructs, current.childStructs];
  const source = pair(was, before, [holds, sameIdentity]);
  const earlier = pair(now, was, [sameGffStruct, sameFields, sameIdentity]);
  const places = now.map((_, i) => (earlier[i] < 0 ? -1 : source[earlier[i]]));
  const merged = now.map((struct, i) => (places[i] < 0
    ? struct
    : mergeGffStruct({ original: before[places[i]], written: was[earlier[i]] }, struct)));

  // An editor that writes its own order (what a creature wears) leaves the file's.
  const order = now.map((_, i) => i);
  if (source.some((place, i) => place >= 0 && place < i)) {
    order.sort((a, b) => (places[a] < 0 ? Infinity : places[a]) - (places[b] < 0 ? Infinity : places[b]) || a - b);
  }
  const list = new GFFField(GFFDataType.LIST, original.label);
  order.forEach((i) => list.addChildStruct(merged[i]));
  return list;
}

/** `built` as it should be saved: put into its source, or as it is when it is new. */
export const withGffSource = (built: GFFStruct, source?: GffSource): GFFStruct => (source ? mergeGffStruct(source, built) : built);

/** Remember `original` next to what its editor writes for it now, before anything is changed. */
export const gffSource = (original: GFFStruct, written: GFFStruct): GffSource => ({ original, written: cloneGffStruct(written) });

/** Put a list the editor writes whole in place of the file's own. One that is new and empty isn't added. */
export function setGffList(struct: GFFStruct, label: string, children: GFFStruct[], addEmpty = true): void {
  const list = new GFFField(GFFDataType.LIST, label);
  children.forEach((child) => list.addChildStruct(child));
  const at = struct.fields.findIndex((field) => field.label === label);
  if (at >= 0) struct.fields[at] = list;
  else if (children.length || addEmpty) struct.addField(list);
}

/** The original, with what differs between `written` and `current` put into it. */
export function mergeGffStruct(source: GffSource, current: GFFStruct): GFFStruct {
  const { original, written } = source;
  const merged = new GFFStruct(current.type === written.type ? original.type : current.type);
  const done = new Set<GFFField>();
  original.fields.forEach((field) => {
    // A file can hold a field twice; the game reads the first.
    const again = original.getFieldByLabel(field.label) !== field;
    const now = again ? undefined : current.getFieldByLabel(field.label);
    const was = again ? undefined : written.getFieldByLabel(field.label);
    if (!now) {
      if (!was) merged.addField(field);
      return;
    }
    done.add(now);
    if (was && sameGffField(was, now)) {
      merged.addField(field);
    } else if (was && field.type === GFFDataType.LIST && now.type === GFFDataType.LIST) {
      merged.addField(mergeList(field, was, now));
    } else if (was && field.type === GFFDataType.STRUCT && now.type === GFFDataType.STRUCT) {
      const struct = new GFFField(GFFDataType.STRUCT, field.label);
      struct.childStructs = [mergeGffStruct({ original: field.childStructs[0], written: was.childStructs[0] }, now.childStructs[0])];
      merged.addField(struct);
    } else {
      if (was && field.cexoLocString && now.cexoLocString) keepOtherLanguages(field.cexoLocString, was, now.cexoLocString);
      merged.addField(inOriginalForm(field, now));
    }
  });
  current.fields.forEach((field) => {
    if (done.has(field)) return;
    const was = written.getFieldByLabel(field.label);
    if (!was || !sameGffField(was, field)) merged.addField(field);
  });
  return merged;
}
