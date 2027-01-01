import { createStore, get, set } from "idb-keyval";
import * as KotOR from "@apps/forge/KotOR";
import { filmPiece } from "@apps/forge/spell-designer/filmPiece";
import { lookOf, type Piece } from "@apps/forge/spell-designer/pieces";

/** Raised when pictures are taken in another way, so that those from before are not used. */
const VERSION = 1;
const store = createStore("kotor-forge-pieces", "pictures");

/** A short number for a long text. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** By what it looks like, so that it is the same picture wherever that is from. */
export const pictureKey = (piece: Piece): string => `${VERSION}:${KotOR.GameState.GameKey}:${piece.key}:${hashOf(lookOf(piece))}`;

/** What was taken or read since Forge was opened. Nothing in it is a piece that shows nothing. */
const taken = new Map<string, Promise<string | undefined>>();
/** Who asked for each, as long as they still want it. */
const wantedBy = new Map<string, (() => boolean)[]>();
interface Job { isWanted: () => boolean; run: () => Promise<void>; drop: () => void }
const waiting: Job[] = [];
let isBusy = false;

/** One at a time, the last that was asked for first, as that is what is looked at by now. */
async function work(): Promise<void> {
  if (isBusy) return;
  isBusy = true;
  for (let job = waiting.pop(); job; job = waiting.pop()) {
    if (job.isWanted()) await job.run();
    else job.drop();
    // Let the page and the stage go on in between.
    await new Promise((done) => setTimeout(done, 0));
  }
  isBusy = false;
}

async function load(piece: Piece, key: string): Promise<string | undefined> {
  // A template has its own, as what it draws with may not be in this project.
  if (piece.template) return piece.template.still && URL.createObjectURL(new Blob([piece.template.still as Uint8Array<ArrayBuffer>], { type: "image/webp" }));
  // A project's own pictures can be drawn over at any time.
  const isKept = piece.source !== "project";
  const known = isKept ? await get<Blob | null>(key, store).catch((): undefined => undefined) : undefined;
  if (known !== undefined) return known ? URL.createObjectURL(known) : undefined;
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    waiting.push({ isWanted: () => !!wantedBy.get(key)?.some((isWanted) => isWanted()), run: () => filmPiece(piece).then(resolve, reject), drop: () => reject(new NotWanted()) });
    void work();
  });
  // Without room to keep it, it is taken again the next time.
  if (isKept) await set(key, blob ?? null, store).catch((e) => console.warn("The picture of a piece could not be kept.", e));
  return blob && URL.createObjectURL(blob);
}

class NotWanted extends Error {}

/**
 * The address of a piece's picture, which is taken the first time. Nothing for one that shows nothing by itself, or
 * that is no longer wanted by the time it is its turn.
 */
export function pictureOf(listed: Piece, isWanted: () => boolean): Promise<string | undefined> {
  // It looks the same under whatever type it is listed.
  const piece = { ...listed, type: listed.ownType ?? listed.type };
  const key = pictureKey(piece);
  wantedBy.set(key, [...(wantedBy.get(key) ?? []).filter((each) => each()), isWanted]);
  let picture = taken.get(key);
  if (!picture) {
    picture = load(piece, key);
    taken.set(key, picture);
    picture.catch((e) => {
      if (e instanceof NotWanted) taken.delete(key);
      else console.warn(`There is no picture of ${piece.name}.`, e);
    });
  }
  return picture.catch((): undefined => undefined);
}
