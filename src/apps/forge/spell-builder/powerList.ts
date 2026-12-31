import * as KotOR from "@apps/forge/KotOR";
import { cellOf } from "@apps/forge/combat-sim/powerTable";

/** One of the game's Force powers, to look at or to begin a spell from. */
export interface GamePower {
  /** Its row of spells.2da. */
  id: number;
  label: string;
  name: string;
  description: string;
  /** Whom it is used on here. */
  aim: KotOR.StageAim;
}

/** What spells.2da calls a Force power, and not something thrown, drunk or worn. */
const FORCE_POWER = "1";

/** Whom a power is meant for. Some that people have to be tricked with do not count as hostile. */
export function aimOf(cell: (column: string) => string): KotOR.StageAim {
  return cell("hostilesetting") === "1" || cell("forcehostile") !== "" ? "target" : "caster";
}

/** Every Force power that runs a script, in the order of their names. */
export function loadPowers(): GamePower[] {
  const table = KotOR.TwoDAManager.datatables.get("spells");
  if (!table) return [];
  const text = (line: string): string => String((line && KotOR.TLKManager.GetStringById(Number(line))?.Value) || "").trim();
  return Object.keys(table.rows).map(Number)
    .map((id) => ({ id, cell: (column: string) => cellOf(table, id, column) }))
    .filter(({ cell }) => cell("usertype") === FORCE_POWER && cell("impactscript"))
    .map(({ id, cell }): GamePower => ({
      id, label: cell("label"), name: text(cell("name")), description: text(cell("spelldesc")), aim: aimOf(cell),
    }))
    .filter(({ name }) => name)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}
