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
    name: "Ground Burst", model: "v_groundburst", about: "The floor cracks and slabs of it shoot up all around, with stones and dust.",
    layers: [
      { piece: "Rising Rocks", settings: { starts: 0.05 } },
      { piece: "Ground Crack", settings: { starts: 0, size: 2.4 } },
      { piece: "Mist", settings: { starts: 0.1, size: 2, color: [0.5, 0.43, 0.34] } },
      { piece: "Shockwave", settings: { starts: 0, size: 1.2, color: [0.85, 0.68, 0.48] } },
    ],
  },
  {
    name: "Puppet Curse", model: "v_puppetcurse", about: "Green strings lift someone between two rune circles while ribbons wind round them.",
    layers: [
      { piece: "Rune Circle", name: "Circle below", settings: { starts: 0, size: 0.75, lasts: 4.6, color: [0.3, 1, 0.45] } },
      { piece: "Rune Circle", name: "Circle above", settings: { starts: 0.2, size: 0.45, lasts: 4.4, turn: -90, tilt: 25, color: [0.3, 1, 0.45] }, place: [0, 0, 2.6] },
      { piece: "Strings", settings: { starts: 0.3, lasts: 4.3, color: [0.45, 1, 0.55] } },
      { piece: "Coil", settings: { starts: 0.3, lasts: 4.3, color: [0.3, 1, 0.45] } },
      { piece: "Ghosts", settings: { starts: 0.8, lasts: 3, size: 0.6, color: [0.5, 1, 0.6] } },
      { piece: "Mist", settings: { starts: 0, lasts: 3.5, size: 0.5, color: [0.12, 0.45, 0.2] } },
    ],
  },
  {
    name: "Mist of the Dead", model: "v_deadmist", about: "Green mist rolls out of a rune circle and the faces of the dead rise through it.",
    layers: [
      { piece: "Rune Circle", settings: { starts: 0, size: 1.2, lasts: 4.5, color: [0.35, 1, 0.4] } },
      { piece: "Shockwave", settings: { starts: 0.1, color: [0.3, 0.9, 0.4] } },
      { piece: "Mist", settings: { starts: 0, lasts: 3.5, size: 1.2, color: [0.16, 0.5, 0.2] } },
      { piece: "Ghosts", settings: { starts: 0.4, lasts: 3.5, size: 1.3, amount: 1.6, color: [0.55, 1, 0.6] } },
      { piece: "Orbit", settings: { starts: 0.3, color: [0.5, 1, 0.55] }, place: [0, 0, 0.4] },
    ],
  },
  {
    name: "Water of Life", model: "v_lifewater", about: "Two rune circles turn while blue lights stand around and ribbons wind up.",
    layers: [
      { piece: "Rune Circle", settings: { starts: 0, lasts: 4, color: [0.3, 0.75, 1] } },
      { piece: "Light Stalks", settings: { starts: 0.2, lasts: 3.6, color: [0.35, 0.85, 1] } },
      { piece: "Shockwave", settings: { starts: 0, color: [0.3, 0.7, 1] } },
      { piece: "Coil", settings: { starts: 0.4, lasts: 3.4, color: [0.5, 0.9, 1] } },
      { piece: "Sparkle", settings: { starts: 0.3, color: [0.6, 0.9, 1] } },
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
