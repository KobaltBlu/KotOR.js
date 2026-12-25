import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";

/** The one file a save has more when it was made with guests. Without it the save is an ordinary one. */
export const MULTIPLAYER_FILE = 'MULTIPLAYER.res';
export const INFO_FILE = 'savenfo.res';
export const PICTURE_FILE = 'Screen.tga';
const FILE_VERSION = 1;
/** Set on a hero who was already given these as a Jedi. */
export const ROBE_FIELD = 'HasRobe';
export const LIGHTSABER_FIELD = 'HasLightsaber';
/** Set on a hero whom no multiplayer mod has welcomed yet. */
export const NEW_FIELD = 'IsNew';

export function setField(struct: GFFStruct, type: GFFDataType, label: string, value: unknown): void {
  if(struct.hasField(label)) struct.removeFieldByLabel(label);
  struct.addField(new GFFField(type, label)).setValue(value as never);
}

export const setText = (struct: GFFStruct, label: string, value: string): void => setField(struct, GFFDataType.CEXOSTRING, label, value);

export const textOf = (struct: GFFStruct, label: string): string =>
  struct.hasField(label) ? String(struct.getFieldByLabel(label).getValue()) : '';

export const numberOf = (struct: GFFStruct, label: string, otherwise = 0): number =>
  struct.hasField(label) ? Number(struct.getFieldByLabel(label).getValue()) : otherwise;

export const structsIn = (struct: GFFStruct, label: string): GFFStruct[] =>
  struct.hasField(label) ? struct.getFieldByLabel(label).getChildStructs() : [];

export function replaceList(struct: GFFStruct, label: string, items: GFFStruct[]): void {
  if(struct.hasField(label)) struct.removeFieldByLabel(label);
  const list = struct.addField(new GFFField(GFFDataType.LIST, label));
  for(const item of items) list.addChildStruct(item);
}

/** One player's own things in a container, with where it is. */
export function describeLocker({ area, tag }: { area: string, tag: string }, items: GFFStruct[]): GFFStruct {
  const locker = new GFFStruct();
  setText(locker, 'Area', area);
  setText(locker, 'Tag', tag);
  replaceList(locker, 'ItemList', items);
  return locker;
}

export const readLocker = (locker: GFFStruct): { area: string, tag: string } => ({ area: textOf(locker, 'Area'), tag: textOf(locker, 'Tag') });

/** Tells one moment of a game from another, so a file left beside a different save is not used. */
export function stampOf(info: Uint8Array): string {
  const { RootNode } = new GFFObject(info);
  return `${textOf(RootNode, 'LASTMODULE').toLowerCase()} ${numberOf(RootNode, 'TIMEPLAYED')}`;
}

export function newMultiplayerFile(info: Uint8Array): GFFObject {
  const file = new GFFObject();
  file.FileType = 'MPS ';
  setField(file.RootNode, GFFDataType.DWORD, 'Version', FILE_VERSION);
  setText(file.RootNode, 'Stamp', stampOf(info));
  return file;
}

/** What the file says, or undefined when it was not made together with the rest of the save. */
export function readMultiplayerFile(data: Uint8Array, info: Uint8Array): GFFStruct | undefined {
  const { RootNode } = new GFFObject(data);
  return numberOf(RootNode, 'Version') === FILE_VERSION && textOf(RootNode, 'Stamp') === stampOf(info) ? RootNode : undefined;
}
