/**
 * How each number of a blueprint is stored, so an editor can keep what is typed
 * within what the file can hold.
 *
 * @file blueprintNumbers.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { fitNumber } from "@apps/forge/helpers/gffForm";

const PROPERTIES: Array<[GFFDataType, string[]]> = [
  [GFFDataType.BYTE, [
    // creatures
    "bodyBag", "bodyVariation", "cha", "con", "dex", "int", "str", "wis", "gender", "goodEvil", "lawfulChaotic",
    "naturalAC", "palletID", "perceptionRange", "race", "subraceIndex", "textureVar",
    // doors and placeables
    "animationState", "closeLockDC", "openLockDC", "disarmDC", "trapDetectDC", "trapType", "fort", "ref", "will",
    "hardness", "genericType", "openState",
    // items, triggers and the rest
    "charges", "modelVariation", "upgradeLevel", "cursor", "paletteID", "priority",
  ]],
  [GFFDataType.WORD, ["appearanceType", "factionID", "portraitId", "soundSetFile", "skillList", "loadScreenID", "stackSize"]],
  [GFFDataType.SHORT, [
    "currentForce", "currentHitPoints", "forcePoints", "hitPoints", "maxHitPoints", "fortbonus", "refbonus", "willbonus",
    "hp", "currentHP",
  ]],
  [GFFDataType.DWORD, ["faction", "factionId", "cost", "addCost", "interval", "intervalVariation", "hours", "generatedType"]],
  [GFFDataType.INT, [
    "phenotype", "walkRate", "maxCreatures", "recCreatures", "resetTime", "respawns", "spawnOption", "difficulty",
    "difficultyIndex", "markDown", "markUp",
  ]],
];

const TYPES = new Map(PROPERTIES.flatMap(([type, names]) => names.map((name) => [name, type] as const)));

/** A stack holds at least one item, and item models are numbered from 1. */
const AT_LEAST_ONE = new Set(["stackSize", "modelVariation"]);

/** The nearest number to `value` that a blueprint can store in `property`. */
export function fitBlueprintNumber(property: string, value: number): number {
  const type = TYPES.get(property);
  if (type === undefined) return value;
  const fitted = fitNumber(type, value);
  return AT_LEAST_ONE.has(property) ? Math.max(1, fitted) : fitted;
}
