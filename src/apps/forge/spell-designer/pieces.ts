import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import * as KotOR from "@apps/forge/KotOR";
import { readGameModel } from "@apps/forge/spell-builder/copyModel";
import { findLayers, separateNames, type Layer } from "@apps/forge/spell-designer/layers";
import { layerAsCame } from "@apps/forge/spell-designer/layerSettings";
import type { StartingPoint } from "@apps/forge/spell-designer/listStartingPoints";
import { emptyEffect } from "@apps/forge/spell-designer/parts";
import { PRESETS, type Preset } from "@apps/forge/spell-designer/presets";
import { READY_MADE } from "@apps/forge/spell-designer/readyMade";
import { PIECE_TYPES, type PieceType } from "@apps/forge/spell-designer/pieceTypes";
import { TEMPLATE_GAMES, type KeptTemplate } from "@apps/forge/spell-designer/templates";
import { openTemplate } from "@apps/forge/spell-designer/useTemplate";

type Model = KotOR.OdysseyModel;

export type PieceSource = "mine" | "game" | "project" | "forge";
export const PIECE_SOURCES: Record<PieceSource, string> = { mine: "My templates", game: "The game's effects", project: "This project's effects", forge: "Made with Forge" };

/** A layer that can be put into an effect, and the effect it is from. */
export interface Piece {
  key: string;
  name: string;
  /** What else it can be found by. */
  about: string;
  type: PieceType;
  /** What it was found to be, for one that was moved to another type. */
  ownType?: PieceType;
  source: PieceSource;
  /** How many other effects have the same. */
  others: number;
  from: Model;
  layer: Layer;
  /** A few parts that go well together, and what for. */
  group?: string;
  /** Pictures that come with Forge, which the project needs first. */
  pictures?: readonly string[];
  /** What it is from, for one that someone kept. */
  template?: KeptTemplate;
}

const TYPES_KEY = "forge.spellDesigner.pieceTypes";

/** Pieces that someone moved to another type, by key. */
function movedTypes(): Record<string, PieceType> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(TYPES_KEY) ?? "{}");
    return Object.fromEntries(Object.entries(kept as object).filter(([, type]) => Object.hasOwn(PIECE_TYPES, type))) as Record<string, PieceType>;
  } catch {
    return {};
  }
}

const gameOf = (): string => String(KotOR.GameState.GameKey);
/** The pieces as they are listed for this person. */
export function asListed(pieces: readonly Piece[]): Piece[] {
  const moved = movedTypes();
  return pieces.map((piece) => {
    const type = moved[`${gameOf()}:${piece.key}`] ?? piece.ownType ?? piece.type;
    if (type === piece.type) return piece;
    const { layer } = piece;
    const isNamed = !layer.name.startsWith(PIECE_TYPES[layer.type]);
    return { ...piece, type, ownType: piece.ownType ?? piece.type, layer: { ...layer, type, ...(!isNamed && { name: PIECE_TYPES[type] }) } };
  });
}

/** List a piece under another type from now on. */
export function movePiece({ key, type, ownType = type }: Piece, to: PieceType): void {
  const { [`${gameOf()}:${key}`]: _, ...others } = movedTypes();
  localStorage.setItem(TYPES_KEY, JSON.stringify(to === ownType ? others : { ...others, [`${gameOf()}:${key}`]: to }));
}

/** How many models are read at once. */
const AT_ONCE = 8;

/** What an effect is called, without what every name in the table has. */
export function plainName(effect: string): string {
  const words = effect.replace(/\s*\(\d+\)\s*$/, "").replace(/^(?:VFX|BEAM)_(?:(?:IMP|FNF|COM|DUR|PRO|ARD|CON|BEAM)_)?/i, "").split("_").filter(Boolean);
  return words.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ") || effect;
}

const named = (name: string, { name: layer }: Layer, layers: readonly Layer[]): string => (layers.length > 1 && / \d+$/.test(layer) ? `${name} (${layer.match(/\d+$/)![0]})` : name);

function piecesOf(from: Model, { model, effect, isOwn }: StartingPoint): Piece[] {
  separateNames(from);
  const name = effect ? plainName(effect) : model;
  return findLayers(from).map((layer, i, layers) => ({
    key: `${model}:${i}`, name: named(name, layer, layers), about: [effect, model].filter(Boolean).join(" "), type: layer.type, source: isOwn ? "project" : "game", others: 0, from, layer,
  }));
}

/** What a piece looks and acts like, so that the same one in two effects is listed once. */
export const lookOf = ({ type, from, layer }: Piece): string => type + JSON.stringify(Object.values(layerAsCame(from, layer).parts), (_, value) => (typeof value === "number" ? Number(value.toPrecision(5)) : value));

/** Each look once, by the first effect that has it. */
export function withoutTwins(pieces: readonly Piece[]): Piece[] {
  const looks = new Map<string, Piece>();
  for (const piece of pieces) {
    const look = piece.source + lookOf(piece);
    const known = looks.get(look);
    if (known) {
      known.others++;
      known.about += ` ${piece.about}`;
    } else looks.set(look, { ...piece });
  }
  return [...looks.values()];
}

/** The pieces that come with Forge. */
export function forgePieces(engine: Model["engine"]): Piece[] {
  const ready = READY_MADE.flatMap(({ name: group, layers }) => layers.map((each) => ({ ...each, group })));
  const all: (Preset & { group?: string })[] = [...ready, ...PRESETS.flatMap(({ presets }) => presets)];
  return all.flatMap(({ name, about, pictures, add, group }) => {
    const from = emptyEffect("piece", engine);
    add(from, from.rootNode);
    const [found] = findLayers(from);
    if (!found) return [];
    const layer: Layer = { ...found, name, parts: from.rootNode.children.map((top) => top.name) };
    return [{ key: group ? `ready:${name}` : `forge:${name}`, name, ...(group && { group }), about, type: layer.type, source: "forge" as const, others: 0, from, layer, ...(pictures && { pictures }) }];
  });
}

/** The templates someone kept, as pieces. */
export function templatePieces(templates: readonly KeptTemplate[]): Piece[] {
  return templates.flatMap((template) => {
    try {
      const { from, layer } = openTemplate(template);
      return [{ key: `mine:${template.id}`, name: template.name, about: `template ${TEMPLATE_GAMES[template.game]}`, type: layer.type, source: "mine" as const, others: 0, from, layer, template }];
    } catch (e) {
      console.error(`The template ${template.name} could not be opened.`, e);
      return [];
    }
  });
}

/** The games' pieces never change, so they are only read once for each game. */
const known = new Map<string, Piece[]>();
let knownGame: unknown;

/** Take every effect there is apart. `onProgress` is told how many of them were read, and ends it by answering `false`. */
export async function loadPieces(starts: readonly StartingPoint[], onProgress: (read: number, of: number) => boolean): Promise<Piece[]> {
  const { GameKey } = KotOR.GameState;
  if (knownGame !== GameKey) known.clear();
  knownGame = GameKey;
  const found: Piece[][] = [];
  for (let i = 0; i < starts.length; i += AT_ONCE) {
    if (!onProgress(i, starts.length)) return [];
    found.push(...await Promise.all(starts.slice(i, i + AT_ONCE).map(async (start) => {
      const key = start.model.toLowerCase();
      const before = start.isOwn ? undefined : known.get(key);
      if (before) return before;
      try {
        const pieces = piecesOf(await readGameModel(start.model), start);
        if (!start.isOwn) known.set(key, pieces);
        return pieces;
      } catch (e) {
        // One that can't be read is no reason to go without the others.
        console.warn(`The effect ${start.model} could not be taken apart.`, e);
        return [];
      }
    })));
    // Let the page go on in between.
    await new Promise((done) => setTimeout(done, 0));
  }
  const engine = GameKey === KotOR.GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1;
  return withoutTwins([...forgePieces(engine), ...found.flat()]);
}
