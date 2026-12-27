import { GameEffect } from "@engine/effects/GameEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/** The videoeffects.2da row of each power (spells.2da row) that brings Fury on: the three Furies, then the three Wookiee Rages. */
const FURY_VIDEO_EFFECTS: Readonly<Record<number, number>> = {
  164: 7, 165: 8, 166: 9,
  271: 7, 272: 8, 273: 9,
};

/** The screen effect of the Fury among a creature's effects, the latest first, or -1 for none. */
export function furyVideoEffect(effects: ReadonlyArray<Pick<GameEffect, 'type' | 'getSpellId'>>): number {
  for (let i = effects.length - 1; i >= 0; i--) {
    if (effects[i].type != GameEffectType.EffectFury) continue;
    const row = FURY_VIDEO_EFFECTS[effects[i].getSpellId()];
    if (row !== undefined) return row;
  }
  return -1;
}

/**
 * EffectFury — type 0x6F (script command EffectFury).
 * While it lasts, every kill adds one to the creature's damage. On the leader
 * it also holds a screen effect on (see VideoEffectManager.UpdateForLeader).
 *
 * @file EffectFury.ts
 */
export class EffectFury extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectFury;
  }

  onApply(){
    if(this.applied) return;
    super.onApply();
    if(isCreature(this.object)) this.object.furyKills = 0;
  }

  onRemove(){
    super.onRemove();
    const creature = this.object;
    if(!isCreature(creature)) return;
    const another = creature.effects.some((effect) => effect !== this && effect.type === GameEffectType.EffectFury);
    if(!another) creature.furyKills = undefined;
  }
}
