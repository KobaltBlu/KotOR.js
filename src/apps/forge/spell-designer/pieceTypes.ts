import * as KotOR from "@apps/forge/KotOR";
import { kindOf, readValue } from "@apps/forge/spell-designer/parts";

/** What a part of an effect looks like when it plays. The games' effects are nearly all made of these. */
export const PIECE_TYPES = {
  spark: "Spark spray",
  smoke: "Smoke",
  flash: "Flash",
  orbit: "Orbit trail",
  debris: "Debris",
  jet: "Jet",
  gather: "Gather",
  column: "Sparkle column",
  shield: "Shield shell",
  ring: "Ring",
  held: "Held glow",
  glow: "Glow",
  beam: "Beam",
  lightning: "Lightning",
  fireball: "Fireball",
  ribbon: "Ribbon",
  bend: "Bend",
  light: "Light",
  mist: "Ground mist",
  shell: "Burst shell",
  crystals: "Crystals",
  mark: "Ground mark",
  shape: "Shape",
  special: "Special",
} as const;
export type PieceType = keyof typeof PIECE_TYPES;

const { OdysseyModelControllerType: Values, OdysseyModelEmitterFlag: Flags } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;

/** The most a value gets to, whichever way, in any animation or at rest when none changes it. */
export function peakOf(model: Model, node: Part, type: number): number {
  const { rest, changes } = readValue(model, node, type);
  const values = changes.flatMap(({ keys }) => keys.map((key) => key.values[0]));
  return (values.length ? values : rest ?? [0]).reduce((most, value) => (Math.abs(value) > Math.abs(most) ? value : most));
}

/** Whether a part, or what it hangs on, is moved or turned by an animation. */
function isMoved(model: Model, node: Part, type: number): boolean {
  for (let at: Part | undefined = node; at; at = at.parent) {
    const moves = readValue(model, at, type).changes.some(({ keys }) => keys.some(({ values }) => values.some((value, i) => value !== keys[0].values[i])));
    if (moves) return true;
  }
  return false;
}

const PROP_PICTURES = /^(w_|lmg_wake)/;
const SLASHES = ["fx_slash", "fx_slash04", "fx_ring", "fx_sonic"];

function typeOfShape(node: Part): PieceType | undefined {
  const name = node.name.toLowerCase();
  const picture = ((node as KotOR.OdysseyModelNodeMesh).textureMap1 ?? "").toLowerCase();
  if (name.includes("rock")) return "debris";
  // Something to hold, and boxes that only say how big the effect is.
  if (PROP_PICTURES.test(picture) || /^(bound)?box/.test(name) || !picture || picture === "null" || picture === "none") return undefined;
  if (picture === "fx_static" || (picture.startsWith("fx_tex_") && name.includes("geosphere"))) return "shield";
  if (picture === "fx_crystal01" || picture === "fx_tex_23") return "crystals";
  if (picture.includes("splat")) return "mark";
  return picture.includes("hud") ? "special" : "shape";
}

function typeOfEmitter(model: Model, emitter: KotOR.OdysseyModelNodeEmitter, kind: string): PieceType | undefined {
  const picture = (emitter.textureResRef ?? "").toLowerCase();
  const peak = (type: number): number => peakOf(model, emitter, type);
  const [start, mid, end] = [Values.SizeStart, Values.SizeMid, Values.SizeEnd].map(peak);
  const largest = Math.max(start, mid, end);
  const grows = end > start * 1.5;
  const [speed, uneven, life, spread] = [Math.abs(peak(Values.Velocity)), peak(Values.RandomVelocity), peak(Values.LifeExp), peak(Values.Spread)];
  const area = Math.max(peak(Values.XSize), peak(Values.YSize));
  const goesToPoint = !!(emitter.nFlags & Flags.P2P);
  const curves = !!(emitter.nFlags & Flags.P2P_SEL);
  const isLinked = emitter.renderMode === "Linked";
  const isStreaky = emitter.renderMode === "Motion_Blur";
  const isPlain = (emitter.blendMode ?? "").toLowerCase() === "normal";

  if (emitter.chunkResRef) return "debris";
  if (!picture || picture === "null" || PROP_PICTURES.test(picture)) return undefined;
  if (emitter.blendMode?.toLowerCase().startsWith("punch")) return "bend";
  if (kind === "lightning") return /lightning|drain/.test(picture) ? "lightning" : "beam";
  if (kind === "single") return grows ? "ring" : "held";
  if (picture === "fx_hud") return "special";
  if (goesToPoint && !curves) return isStreaky ? "gather" : "ring";
  if (goesToPoint) return isLinked || picture === "fx_lensring" ? "beam" : "ring";
  if (isLinked) return isMoved(model, emitter, Values.Position) || isMoved(model, emitter, Values.Orientation) ? "ribbon" : "beam";
  // Particles that never go out.
  if (life < 0) return "mark";
  if (/^fx_(explode|fireball)/.test(picture) || picture === "fx_chunks") return "fireball";
  if (picture === "fx_rip" || picture === "fx_muzflash") return "flash";
  if (SLASHES.includes(picture) && !(isStreaky && speed > 1)) return "ring";
  if (picture === "fx_sand") return "smoke";
  if (picture === "fx_lensring") return "debris";
  if (picture === "fx_goo02" || picture === "fx_adhfrags") return "mark";
  if (picture.startsWith("fx_smoke")) {
    // Smoke that shines is fire, or a glow when there is little of it.
    if (kind === "burst" && !isPlain) return "fireball";
    if (!isPlain && largest < 0.5 && speed < 0.2) return "glow";
    if (area >= 300) return "mist";
    return (speed >= 3 && spread < 1) || (speed < 1 && spread < 0.1 && end < 0.5) ? "jet" : "smoke";
  }
  if (isStreaky) return "spark";
  if (kind === "burst") {
    if (speed < 0.1 && uneven <= 0.5 && (life <= 0.3 || largest >= 8)) return "flash";
    return speed > 1 || uneven > 1 ? "spark" : "glow";
  }
  if ((largest >= 8 && speed < 1) || life <= 0.06) return "flash";
  if (isMoved(model, emitter, Values.Position) || (isMoved(model, emitter, Values.Orientation) && area < 5)) return "orbit";
  if (area >= 90) return "column";
  if (speed >= 0.9 && spread > 3) return "shell";
  if (speed >= 0.9 && spread < 1) return "jet";
  return speed >= 9 ? "spark" : "glow";
}

/** What a part looks like, by rule. Undefined for one that shows nothing itself. */
export function typeOfPart(model: Model, node: Part): PieceType | undefined {
  const kind = kindOf(node);
  switch (kind) {
    case "light": return "light";
    case "shape": return typeOfShape(node);
    case "point": case "end": case "other": return undefined;
    default: return typeOfEmitter(model, node as KotOR.OdysseyModelNodeEmitter, kind);
  }
}
