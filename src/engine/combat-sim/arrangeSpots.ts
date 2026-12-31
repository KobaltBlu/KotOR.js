import type { FoeArrangement } from "@engine/combat-sim/CombatScenario";

/** Where each of several creatures stands, in metres from the spot they share. */
export function arrangeSpots(count: number, arrange: FoeArrangement, spacing: number): [number, number][] {
  if (count <= 1) return [[0, 0]];
  const across = arrange === 'group' ? Math.ceil(Math.sqrt(count)) : count;
  const rows = Math.ceil(count / across);
  return Array.from({ length: count }, (_, i): [number, number] => {
    if (arrange === 'ring') {
      const angle = i / count * Math.PI * 2;
      return [Math.cos(angle) * spacing, Math.sin(angle) * spacing];
    }
    return [(Math.floor(i / across) - (rows - 1) / 2) * spacing, (i % across - (across - 1) / 2) * spacing];
  });
}
