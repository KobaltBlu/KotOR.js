import type { LayerSettings } from "@apps/forge/spell-designer/layers";
import type { Place } from "@apps/forge/spell-designer/editLayers";

interface StarterLayer {
  /** A ready-made layer, or a part that comes with Forge. */
  piece: string;
  name?: string;
  settings?: LayerSettings;
  place?: Place;
}

/** An effect to begin with, made of layers that come with Forge. */
export interface Starter {
  name: string;
  /** What its model is called, as long as that is free. */
  model: string;
  about: string;
  layers: readonly StarterLayer[];
}

export const STARTERS: readonly Starter[] = [
  {
    name: "Fireball Hit", model: "v_fireballhit", about: "An explosion with a ring along the floor, which breaks open.",
    layers: [
      { piece: "Ground Crack", settings: { starts: 0.05 } },
      { piece: "Shockwave", settings: { starts: 0.05 } },
      { piece: "Explosion", settings: { starts: 0, size: 1.3 } },
      { piece: "Embers", settings: { starts: 0.3, lasts: 1.2, amount: 1.5 } },
    ],
  },
  {
    name: "Dark Ritual", model: "v_darkritual", about: "A red sigil turns on the floor, power winds in, and a pillar shoots up.",
    layers: [
      { piece: "Sigil", settings: { starts: 0, lasts: 3.4, color: [1, 0.12, 0.1] } },
      { piece: "Mist", settings: { starts: 0, color: [0.5, 0.12, 0.2], amount: 1.3 } },
      { piece: "Swirl", settings: { starts: 0.3, color: [1, 0.2, 0.35] } },
      { piece: "Gather", settings: { starts: 0.5, color: [1, 0.25, 0.45] } },
      { piece: "Pillar", settings: { starts: 2.3, color: [1, 0.15, 0.2] } },
    ],
  },
  {
    name: "Healing", model: "v_healing", about: "Green light goes round someone while small stars rise.",
    layers: [
      { piece: "Aura", settings: { starts: 0, color: [0.35, 1, 0.55] } },
      { piece: "Orbit", settings: { starts: 0, color: [0.4, 1, 0.6] } },
      { piece: "Sparkle", settings: { starts: 0.3, color: [0.6, 1, 0.75] } },
      { piece: "Ground Ring", settings: { starts: 0, size: 0.45, color: [0.35, 1, 0.55] } },
    ],
  },
  {
    name: "Storm", model: "v_storm", about: "Smoke turns in a column while lightning strikes around it.",
    layers: [
      { piece: "Vortex", settings: { starts: 0, size: 1.5, color: [0.4, 0.45, 0.6] } },
      { piece: "Mist", settings: { starts: 0, color: [0.45, 0.5, 0.65] } },
      { piece: "Lightning Strike", settings: { starts: 0.6 }, place: [1.8, 0.6, 0] },
      { piece: "Lightning Strike", settings: { starts: 1.2, shuffle: 7 }, place: [-1.5, 1.3, 0] },
      { piece: "Lightning Strike", settings: { starts: 1.9, size: 1.2, shuffle: 23 }, place: [0.2, -1.6, 0] },
    ],
  },
];
