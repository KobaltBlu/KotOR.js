import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import type { NewLayer } from "@apps/forge/spell-builder/spell";

/** Who or what an effect is put on. */
export type EffectPlace = "target" | "caster" | "ground";

const ORIGINS = { hand: "BODY_NODE_HAND", chest: "BODY_NODE_CHEST", head: "BODY_NODE_HEAD" };

/** A number as a script needs it where it takes a float. */
export const float = (value: number): string => {
  const text = String(Number(value.toFixed(3)));
  return text.includes(".") ? text : `${text}.0`;
};

/** Where an effect can be put. A beam has both its ends already, and one without a model of its own only changes how someone looks. */
export function placesFor({ kind, models }: Pick<StageEffect, "kind" | "models">): EffectPlace[] {
  if (kind === "beam") return ["target"];
  return models.length ? ["target", "caster", "ground"] : ["target", "caster"];
}

/**
 * What does a layer, without the semicolon, for a spell script with its target in `oTarget`.
 * `lasts` is what the script calls its seconds, if not by number.
 */
export function layerCall({ kind, what, on, seconds, from }: Omit<NewLayer, "at">, lasts = float(seconds ?? 0)): string {
  if (kind === "sound" || kind === "animation") {
    const own = kind === "sound" ? `PlaySound("${what}")` : `PlayAnimation(${what}${seconds === undefined ? "" : `, 1.0, ${lasts}`})`;
    return on === "caster" ? own : `AssignCommand(oTarget, ${own})`;
  }
  const made = kind === "beam" ? `EffectBeam(${what}, OBJECT_SELF, ${ORIGINS[from ?? "hand"]})` : `EffectVisualEffect(${what})`;
  const duration = seconds === undefined ? "DURATION_TYPE_INSTANT" : "DURATION_TYPE_TEMPORARY";
  const time = seconds === undefined ? "" : `, ${lasts}`;
  if (on === "ground") return `ApplyEffectAtLocation(${duration}, ${made}, GetLocation(oTarget)${time})`;
  return `ApplyEffectToObject(${duration}, ${made}, ${on === "caster" ? "OBJECT_SELF" : "oTarget"}${time})`;
}

/** Whether that needs the script to have found its target. */
export const needsTarget = ({ on }: Pick<NewLayer, "on">): boolean => on !== "caster";

/** A whole spell script around one line. */
export const spellScript = (line: string): string => `void main()
{
    object oTarget = GetSpellTargetObject();
    ${line}
}
`;
