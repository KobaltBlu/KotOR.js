import * as KotOR from "@apps/forge/KotOR";
import { starterScenario } from "@apps/forge/combat-sim/createCombatScenario";
import { cellOf, rowOfLabel } from "@apps/forge/combat-sim/powerTable";
import { ProjectTables, write } from "@apps/forge/combat-sim/ProjectTables";
import { isHostile, scriptNameOf, type Spell, type SpellLayer } from "@apps/forge/spell-builder/spell";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

/** A spell's row in the table of powers, as the project has it. */
export interface SpellPower {
  /** The table to read from: the project's, or else the game's. */
  table: KotOR.TwoDAObject;
  /** None while it is no power yet. */
  row?: number;
  /** For a new one: the power it begins as a copy of. */
  like: number;
  name: string;
  description: string;
}

/** The game's power most like a spell, by whom it reaches and what it does to them. */
export function likePower(layers: readonly SpellLayer[]): string {
  const heard = layers.filter(({ muted }) => !muted);
  if (heard.some((layer) => layer.near && layer.near.who !== "friends" && isHostile(layer))) return "FORCE_POWER_FORCE_WAVE";
  if (heard.some(isHostile)) return heard.some(({ kind }) => kind === "beam") ? "FORCE_POWER_LIGHTNING" : "FORCE_POWER_FORCE_PUSH";
  if (heard.some(({ on, under }) => on !== "caster" && !under) && !heard.some(({ kind }) => kind === "heal")) return "FORCE_POWER_STUN";
  return "FORCE_POWER_CURE";
}

export async function findSpellPower(tables: ProjectTables, spell: Spell): Promise<SpellPower> {
  const files = await tables.read();
  const table = files.powers ? new KotOR.TwoDAObject(files.powers) : KotOR.TwoDAManager.datatables.get("spells")!;
  const script = scriptNameOf(spell).toLowerCase();
  const found = files.powers ? Object.keys(table.rows).find((row) => cellOf(table, Number(row), "impactscript").toLowerCase() === script) : undefined;
  const begunFrom = spell.like ? rowOfLabel(table, spell.like.toUpperCase()) : -1;
  const like = begunFrom >= 0 ? begunFrom : Math.max(0, rowOfLabel(table, likePower(spell.layers)));
  if (found === undefined) return { table, like, name: spell.name.trim(), description: "" };

  const row = Number(found);
  let text: KotOR.TLKObject | undefined;
  if (files.text) {
    text = new KotOR.TLKObject();
    text.loadFromBuffer(files.text);
  }
  const wording = (column: string): string => {
    const line = Number(cellOf(table, row, column) || -1);
    return (line < 0 ? undefined : text ? text.GetStringById(line) : KotOR.TLKManager.GetStringById(line)?.Value) ?? "";
  };
  return { table, row, like, name: wording("name"), description: wording("spelldesc") };
}

/** A scenario to try a power in. One that was made before is kept as it is. Returns its path. */
export async function makePowerScenario(spell: Spell, power: number, scriptPath: string): Promise<string> {
  const path = `${scriptNameOf(spell)}.combat`;
  if (await ProjectFileSystem.exists(path)) return path;
  const folder = scriptPath.slice(0, Math.max(0, scriptPath.lastIndexOf("/")));
  const isForCaster = spell.layers.every(({ on, muted }) => muted || on === "caster");
  await write(path, new TextEncoder().encode(starterScenario(spell.game, { name: spell.name.trim() || "Spell", folder, power, onSelf: isForCaster })));
  return path;
}
