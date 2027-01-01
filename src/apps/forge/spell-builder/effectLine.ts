import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import { HOLDS, isHold, type NewLayer } from "@apps/forge/spell-builder/spell";

/** Who or what something happens to. */
export type EffectPlace = "target" | "caster" | "ground" | "near";

const ORIGINS = { hand: "BODY_NODE_HAND", chest: "BODY_NODE_CHEST", head: "BODY_NODE_HEAD" };

/** A number as a script needs it where it takes a float. */
export const float = (value: number): string => {
  const text = String(Number(value.toFixed(3)));
  return text.includes(".") ? text : `${text}.0`;
};

/** Where an effect can be put. A beam starts at the caster, and one without a model of its own only changes how someone looks. */
export function placesFor({ kind, models }: Pick<StageEffect, "kind" | "models">): EffectPlace[] {
  if (kind === "beam") return ["target", "near"];
  return models.length ? ["target", "caster", "ground", "near"] : ["target", "caster", "near"];
}

/** What a script calls a layer's numbers, where it doesn't have the numbers themselves. */
export interface NumberNames {
  seconds?: string;
  amount?: string;
}

/** What does a layer, without the semicolon, for a script with whoever it happens to in `oTarget`. */
export function layerCall({ kind, what, on, seconds, amount = 0, from, under }: Omit<NewLayer, "at">, names: NumberNames = {}): string {
  const lasts = names.seconds ?? float(seconds ?? 0);
  const who = on === "caster" ? "OBJECT_SELF" : "oTarget";
  if (kind === "code") return `${what}(${who})`;
  if (kind === "sound" || kind === "animation") {
    const own = kind === "sound" ? `PlaySound("${what}")` : `PlayAnimation(${what}${seconds === undefined ? "" : `, 1.0, ${lasts}`})`;
    return on === "caster" ? own : `AssignCommand(oTarget, ${own})`;
  }
  const much = names.amount ?? String(amount);
  const made = isHold(kind) ? `${HOLDS[kind].effect}()` : {
    effect: `EffectVisualEffect(${what})`,
    beam: `EffectBeam(${what}, OBJECT_SELF, ${ORIGINS[from ?? "hand"]})`,
    damage: `EffectDamage(${much}${what === "DAMAGE_TYPE_UNIVERSAL" ? "" : `, ${what}`})`,
    heal: `EffectHeal(${much})`,
  }[kind];
  const duration = seconds === undefined ? "DURATION_TYPE_INSTANT" : "DURATION_TYPE_TEMPORARY";
  const time = seconds === undefined ? "" : `, ${lasts}`;
  if (on === "ground") return `ApplyEffectAtLocation(${duration}, ${made}, GetLocation(${under ? "OBJECT_SELF" : "oTarget"})${time})`;
  return `ApplyEffectToObject(${duration}, ${made}, ${who}${time})`;
}

/** Whether that needs the script to have found its target. */
export const needsTarget = ({ on, under }: Pick<NewLayer, "on" | "under">): boolean => on !== "caster" && !under;
