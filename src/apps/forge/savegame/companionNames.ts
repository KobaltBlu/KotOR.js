const K1_COMPANIONS = [
  "Bastila", "Canderous", "Carth", "HK-47", "Jolee", "Juhani", "Mission", "T3-M4", "Zaalbar",
];

const TSL_COMPANIONS = [
  "Atton", "Bao-Dur", "Mandalore", "G0-T0", "Handmaiden", "HK-47", "Kreia", "Mira", "T3-M4", "Visas Marr",
  "Hanharr", "Disciple",
];

/** Who a party table row stands for. Rows beyond the game's own companions keep their number. */
export function companionName(id: number, isTSL: boolean): string {
  return (isTSL ? TSL_COMPANIONS : K1_COMPANIONS)[id] ?? `NPC ${id}`;
}
