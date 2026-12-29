/**
 * A blueprint's main values for a glance: the fields worth seeing for its
 * type, and its scripts. Shown by the blueprint browser before one is
 * chosen, and read-only in the inspector for a placed object.
 *
 * @file blueprintDetails.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { twoDARowLabel } from "@apps/forge/helpers/twoDAIndexOptions";

export interface BlueprintDetails {
  fields: Array<{ label: string; value: string }>;
  scripts: Array<{ label: string; value: string }>;
  error?: string;
}

/** The values worth seeing for each type, by field label, in order. */
const DETAIL_FIELDS: Record<string, Array<[string, string]>> = {
  utc: [["Appearance_Type", "Appearance"], ["FactionID", "Faction"], ["CurrentHitPoints", "Hit points"], ["Conversation", "Conversation"], ["Race", "Race"], ["Gender", "Gender"]],
  utd: [["GenericType", "Door type"], ["Appearance", "Appearance"], ["Locked", "Locked"], ["Plot", "Plot"], ["Conversation", "Conversation"], ["LinkedTo", "Linked to"]],
  ute: [["Faction", "Faction"], ["Difficulty", "Difficulty"], ["Active", "Active"], ["MaxCreatures", "Max creatures"], ["CreatureList", "Creatures"]],
  uti: [["BaseItem", "Base item"], ["Cost", "Cost"], ["Charges", "Charges"], ["StackSize", "Stack size"], ["Plot", "Plot"], ["PropertiesList", "Properties"]],
  utp: [["Appearance", "Appearance"], ["Static", "Static"], ["Useable", "Useable"], ["HasInventory", "Has inventory"], ["Locked", "Locked"], ["Conversation", "Conversation"], ["ItemList", "Items"]],
  utm: [["MarkUp", "Mark-up"], ["MarkDown", "Mark-down"], ["BuySellFlag", "Buys/sells"], ["ItemList", "Items"]],
  uts: [["Active", "Active"], ["Looping", "Looping"], ["Positional", "Positional"], ["Volume", "Volume"], ["MinDistance", "Min distance"], ["MaxDistance", "Max distance"], ["Sounds", "Sounds"]],
  utt: [["Type", "Trigger type"], ["Faction", "Faction"], ["Cursor", "Cursor"], ["LinkedTo", "Linked to"], ["TrapFlag", "Trap"]],
  utw: [["HasMapNote", "Map note"], ["MapNote", "Map note text"], ["Appearance", "Appearance"]],
};

function fieldText(root: KotOR.GFFStruct, label: string): string {
  const field = root.getFieldByLabel(label);
  if (!field) return "";
  try {
    const type = field.getType();
    if (type === KotOR.GFFDataType.CEXOLOCSTRING) {
      return String(field.getCExoLocString()?.getValue() || "");
    }
    if (type === KotOR.GFFDataType.LIST) {
      return String(field.getChildStructs()?.length ?? 0);
    }
    const value = field.getValue();
    return value === undefined || value === null ? "" : String(value);
  } catch {
    return "";
  }
}

const YES_NO = new Set(["Locked", "Plot", "Active", "Static", "Useable", "HasInventory", "Looping", "Positional", "HasMapNote", "TrapFlag"]);

/** Tables whose rows a field picks from. */
const FIELD_TABLES: Record<string, string> = {
  "utc.Appearance_Type": "appearance",
  "utc.FactionID": "repute",
  "utc.Race": "racialtypes",
  "utc.Gender": "gender",
  "utd.GenericType": "genericdoors",
  "ute.Faction": "repute",
  "ute.Difficulty": "encdifficulty",
  "uti.BaseItem": "baseitems",
  "utp.Appearance": "placeables",
  "utt.Faction": "repute",
};

/** "Dantooine Commoner (6)" for a row number, and "Yes" for a switch. */
function namedValue(ext: string, label: string, value: string): string {
  if (YES_NO.has(label)) return value === "0" ? "No" : "Yes";
  const name = FIELD_TABLES[`${ext}.${label}`];
  const row = name ? KotOR.TwoDAManager?.datatables?.get(name)?.rows[Number(value)] : undefined;
  if (!row) return value;
  const text = twoDARowLabel(row);
  return text ? `${text} (${value})` : value;
}

/** The main values of blueprint `root` of type `ext` (utc, utp…). */
export function blueprintDetailsOf(root: KotOR.GFFStruct | undefined, ext: string): BlueprintDetails {
  if (!root) return { fields: [], scripts: [] };
  const fields: BlueprintDetails["fields"] = [];
  if (root.hasField("Tag")) fields.push({ label: "Tag", value: fieldText(root, "Tag") });
  for (const [label, title] of DETAIL_FIELDS[ext] || []) {
    if (!root.hasField(label)) continue;
    const value = fieldText(root, label);
    if (value !== "") fields.push({ label: title, value: namedValue(ext, label, value) });
  }
  const scripts = root.fields
    .filter((field) => /^(On|Script)/.test(field.label) && field.getType() === KotOR.GFFDataType.RESREF)
    .map((field) => ({ label: field.label, value: String(field.getValue() || "") }))
    .filter((entry) => entry.value);
  if (root.hasField("Comment")) {
    const comment = fieldText(root, "Comment").trim();
    if (comment) fields.push({ label: "Comment", value: comment });
  }
  return { fields, scripts };
}
