import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects";
import { EffectLink } from "@engine/effects/EffectLink";
import { isGameObject } from "@engine/module/guards/isGameObject";
import type { GameObject } from "@engine/module";
import EngineLocation from "@engine/runtime/EngineLocation";
import { Vector3 } from "@math";

const number = (value: number) => String(Number(value.toFixed(2)));
const point = ({ x, y, z }: Vector3) => `(${number(x)}, ${number(y)}, ${number(z)})`;

/** Words out of a name in capitals and lower case, as "MovementSpeedDecrease". */
const words = (name: string) => name.replace(/([a-z])([A-Z])|([A-Z])([A-Z][a-z])/g, '$1$3 $2$4').replace(/^./, (c) => c.toUpperCase());

/** Name of an object as people know it, with its tag when that is all it has. */
export function describeObject(object: GameObject | undefined): string {
  if (!object) return 'nobody';
  return String(object.getName?.() || object.getTag?.() || `object ${object.id}`);
}

/** The effects a script's effect value stands for: itself, or what is linked in it. */
export function effectsIn(effect: GameEffect | undefined): GameEffect[] {
  if (!effect) return [];
  return effect instanceof EffectLink ? [...effectsIn(effect.effect1), ...effectsIn(effect.effect2)] : [effect];
}

export function describeEffect(effect: GameEffect): string {
  switch (effect.type) {
    case GameEffectType.EffectVisualEffect: {
      const label = (effect as { visualEffect?: { label?: string } }).visualEffect?.label;
      return label ? `Visual ${label}` : `Visual ${effect.getInt(0)}`;
    }
    case GameEffectType.EffectSetState:
    case GameEffectType.EffectSetStateInternal: {
      const state = GameEffectSetStateType[effect.getInt(0)];
      return state ? words(state.toLowerCase().replace(/_/g, ' ')) : `State ${effect.getInt(0)}`;
    }
    default: {
      const name = GameEffectType[effect.type];
      return name ? words(name.replace(/^Ef+ect/, '')) : `Effect ${effect.type}`;
    }
  }
}

/** A script value in a few words. */
export function describeScriptValue(value: unknown): string {
  if (value === undefined || value === null) return 'nothing';
  if (typeof value === 'number') return number(value);
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (isGameObject(value as GameObject)) return describeObject(value as GameObject);
  if (value instanceof Vector3) return point(value);
  if (value instanceof EngineLocation) return point(value.position);
  if (Array.isArray(value)) return `(${value.map(describeScriptValue).join(', ')})`;
  const { script, type, id } = value as { script?: unknown; type?: number; id?: number };
  if (script) return 'command';
  if (typeof (value as GameEffect).getInt === 'function' && typeof type === 'number') {
    return effectsIn(value as GameEffect).map(describeEffect).join(' + ');
  }
  return typeof id === 'number' ? `number ${id}` : 'value';
}
