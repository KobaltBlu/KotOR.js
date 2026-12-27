import { TwoDAObject } from "@core/resource/TwoDAObject";

/** forceshields.2da row. */
export class SWForceShield {
  id: number = -1;
  visualeffectdef: number = -1;
  damageflags: number = 0;
  resistance: number = 0;
  amount: number = 0;
  vulnerflags: number = 0;
  /** How far from the body bolts stop, by appearance row (appearance_0N / radius_0N). */
  appearanceRadii: Map<number, number> = new Map();

  /** Shell drawn on some bodies, by appearance row (appearance_0N / visualeffect_0N). */
  appearanceVisuals: Map<number, number> = new Map();

  /** visualeffects.2da row of the shell for this body. */
  getVisual(appearance: number | undefined): number {
    return this.appearanceVisuals.get(appearance ?? -1) ?? this.visualeffectdef;
  }

  getRadius(appearance: number): number {
    return this.appearanceRadii.get(appearance) ?? 0;
  }

  static From2DA(row: any = {}): SWForceShield {
    const shield = new SWForceShield();
    shield.id = TwoDAObject.normalizeValue(row.__index ?? row.__rowIndex, 'number', -1) as number;
    shield.visualeffectdef = TwoDAObject.normalizeValue(row.visualeffectdef, 'number', -1) as number;
    shield.damageflags = TwoDAObject.normalizeValue(row.damageflags, 'number', 0) as number;
    shield.resistance = TwoDAObject.normalizeValue(row.resistance, 'number', 0) as number;
    shield.amount = TwoDAObject.normalizeValue(row.amount, 'number', 0) as number;
    shield.vulnerflags = TwoDAObject.normalizeValue(row.vulnerflags, 'number', 0) as number;
    for(let i = 1; i <= 4; i++){
      const appearance = TwoDAObject.normalizeValue(row[`appearance_0${i}`], 'number', -1) as number;
      if(appearance < 0) continue;
      shield.appearanceRadii.set(appearance, TwoDAObject.normalizeValue(row[`radius_0${i}`], 'number', 0) as number);
      const visual = TwoDAObject.normalizeValue(row[`visualeffect_0${i}`], 'number', -1) as number;
      if(visual >= 0 && !shield.appearanceVisuals.has(appearance)) shield.appearanceVisuals.set(appearance, visual);
    }
    return shield;
  }
}
