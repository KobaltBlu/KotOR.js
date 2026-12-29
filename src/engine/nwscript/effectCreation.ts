import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GameEffect } from "@engine/effects/GameEffect";
import { stealthFieldVisual, VFX_DUR_DISTORTION } from "@engine/module/creature/CreatureStealthVisuals";
import { frameBufferEffectsEnabled } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { GameState } from "@engine/runtime/GameState";

/**
 * Rules for effects that a script command makes, shared by both games.
 *
 * @file effectCreation.ts
 */

/**
 * Some effects (droid stun, choke, horror, Force point changes and a few more)
 * don't record who made them, and don't count as magical.
 */
export function leaveUnattributed(effect: GameEffect){
  effect.setCreator(undefined);
  effect.setSubTypeUnMasked(0);
}

/**
 * TSL scripts that ask for the distortion cloak get the plain stealth field
 * while Frame Buffer Effects is off.
 */
export function scriptVisualEffectId(id: number): number {
  if(GameState.GameKey !== GameEngineType.TSL || id !== VFX_DUR_DISTORTION) return id;
  return stealthFieldVisual(frameBufferEffectsEnabled(GameState.iniConfig));
}
