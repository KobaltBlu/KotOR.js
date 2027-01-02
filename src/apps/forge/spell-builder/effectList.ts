import type { SourceConstant } from "@apps/forge/combat-sim/sourceValues";
import { isOwnEffect, nameOfLabel } from "@apps/forge/spell-builder/ownEffects";

/** `flash` plays once by itself. `lasting` stays as long as the script says. `beam` goes from one to another. */
export type EffectKind = "flash" | "lasting" | "beam";

/** A visual effect a script can use. */
export interface StageEffect {
  id: number;
  /** Its constant in nwscript.nss. Some have none, and are used by number. */
  constant?: string;
  /** What scripts of the Spell Builder call one of the user's own. */
  own?: string;
  /** What to call it in a list. */
  name: string;
  kind: EffectKind;
  /** Where on someone it shows. */
  places: string[];
  models: string[];
  /** Models that the game does not have. */
  missing: string[];
  sounds: string[];
  /** Whether there is anything to see or hear at all. */
  isEmpty: boolean;
  shakes: boolean;
}

type Row = Record<string, unknown>;

/** Rows of visualeffects.2da whose lasting look is a beam. */
const FIRST_BEAM = 600;
const LAST_BEAM = 699;
/** Lasting looks that cover the whole body. */
const FIRST_SKIN = 1400;
const LAST_SKIN = 1499;

const MODEL_PLACES: readonly [place: string, columns: readonly string[]][] = [
  ["Head", ["imp_headcon_node", "ces_headcon_node"]],
  ["Chest", ["imp_impact_node", "ces_impact_node"]],
  ["Feet", ["s", "m", "l", "h"].flatMap((size) => [`imp_root_${size}_node`, `ces_root_${size}_node`])],
];
const LOOKS = ["progfx_impact", "progfx_duration", "progfx_cessation"];
const SOUNDS = ["soundimpact", "soundduration", "soundcessastion"];

const textOf = (row: Row, column: string): string => {
  const value = String(row[column] ?? "").trim();
  return value === "****" ? "" : value;
};
const unique = (values: string[]): string[] => [...new Set(values.filter(Boolean).map((value) => value.toLowerCase()))];

function readRow(row: Row, constants: ReadonlyMap<number, string>, hasModel: (name: string) => boolean): StageEffect | undefined {
  const id = Number.parseInt(String(row.__rowlabel ?? ""), 10);
  if (!Number.isFinite(id)) return undefined;
  const constant = constants.get(id);
  const label = textOf(row, "label");
  const looks = LOOKS.map((column) => Number(textOf(row, column)) || 0);
  const isBeam = looks.some((look) => look >= FIRST_BEAM && look <= LAST_BEAM);
  const isOwn = isOwnEffect(id);
  const hasFeet = MODEL_PLACES[2][1].some((column) => textOf(row, column));
  // The games show none on someone with a model at the feet.
  const covers = !hasFeet && looks.some((look) => look >= FIRST_SKIN && look <= LAST_SKIN);
  const models = unique(MODEL_PLACES.flatMap(([, columns]) => columns.map((column) => textOf(row, column))));
  const sounds = unique(SOUNDS.map((column) => textOf(row, column)));
  // The only type that moves the camera.
  const shakes = Number(textOf(row, "shaketype")) === 2;
  return {
    id, constant, models, sounds, shakes,
    ...(isOwn ? { own: label } : {}),
    name: isOwn && label ? nameOfLabel(label) : constant ?? (label ? `${label} (${id})` : `Effect ${id}`),
    kind: isBeam ? "beam" : textOf(row, "type_fd").toUpperCase() === "F" ? "flash" : "lasting",
    places: [
      ...MODEL_PLACES.filter(([, columns]) => columns.some((column) => textOf(row, column))).map(([place]) => place),
      ...(covers ? ["Whole body"] : []),
    ],
    missing: models.filter((model) => !hasModel(model)),
    isEmpty: !models.length && !sounds.length && !shakes && looks.every((look) => !look),
  };
}

/** Every effect of a table, by name: the user's own first, and those without a constant last. */
export function listEffects(
  rows: Iterable<Row>, constants: readonly SourceConstant[], hasModel: (name: string) => boolean,
): StageEffect[] {
  const names = new Map<number, string>();
  for (const { name, type, token } of constants) {
    const id = Number(token.text);
    if (type === "int" && /^VFX_/.test(name) && !names.has(id)) names.set(id, name);
  }
  return [...rows]
    .map((row) => readRow(row, names, hasModel))
    .filter((effect): effect is StageEffect => !!effect)
    .sort((a, b) => Number(!a.own) - Number(!b.own) || Number(!a.constant) - Number(!b.constant) || a.name.localeCompare(b.name));
}

/** Whether every word typed is how a word of it begins. */
export function startsWords(typed: string, ...known: string[]): boolean {
  const words = known.join(" ").toLowerCase().split(/[\s_]+/);
  return typed.toLowerCase().split(/\s+/).every((word) => words.some((each) => each.startsWith(word)));
}

/** Whether every word typed is somewhere in what is known of it. */
export function matches(typed: string, ...known: (string | number | undefined)[]): boolean {
  const text = known.join(" ").toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
