import { TwoDAObject } from "@core/resource/TwoDAObject";

export class SWFaction {
  id: number;
  label: string;

  /** What this faction thinks of each other one, by faction number. */
  reputations: number[] = [];

  /** This faction's opinion of another; what repute.2da leaves out is friendly. */
  getReputation(factionId: number): number {
    return this.reputations[factionId] ?? 100;
  }

  getName(): string {
    return this.label;
  }

  /**
   * A repute.2da row. Its columns after the label stand for the factions in
   * order from the second, whatever they are called (the headings do not always
   * match the row labels), and the row ends at its first blank cell. The first
   * faction, the Player, has no column: it shares the values of its own row.
   * @param columns the table's column names, row label first
   */
  static From2DA(row: any = {}, columns: string[] = []){
    const faction = new SWFaction();
    faction.id = TwoDAObject.normalizeValue(row.__index, 'number', -1);
    faction.label = TwoDAObject.normalizeValue(row.label, 'string', '');

    for(let i = 2; i < columns.length; i++){
      const reputation = parseInt(row[columns[i]]);
      if(isNaN(reputation)) break;
      faction.reputations[i - 1] = Math.max(0, Math.min(reputation, 100));
    }

    return faction;
  }
}
