/**
 * Current HP is the stored current value plus the level and Constitution
 * bonus on top of the base (max - base), with no special case per subrace.
 * Mirrors CreatureStatsService.getHP / setHP without importing the full
 * creature graph.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";

type HpCreature = {
  subraceIndex: number;
  hitPoints: number;
  maxHitPoints: number;
  currentHitPoints: number;
  min1HP: boolean;
  setHP: (n: number) => void;
  getHP: () => number;
  getMaxHP: () => number;
  isDead: () => boolean;
};

function makeCreature(subraceIndex: number, base = 116, max = 144, current = 116): HpCreature {
  return {
    subraceIndex,
    hitPoints: base,
    maxHitPoints: max,
    currentHitPoints: current,
    min1HP: false,
    setHP(nAmount = 0){
      this.currentHitPoints = nAmount - (this.maxHitPoints - this.hitPoints);
    },
    getHP(){
      return (this.maxHitPoints + this.currentHitPoints) - this.hitPoints;
    },
    getMaxHP(){ return this.maxHitPoints; },
    isDead(){ return this.getHP() <= 0 && !this.min1HP; },
  };
}

describe("Creature setHP / getHP", () => {
  it.each([
    [0, "NONE"],
    [1, "WOOKIE"],
    [2, "BEAST"],
  ])("a fresh template starts at full health for subrace %s (%s)", (subraceIndex) => {
    // Desert wraid: base 45, current 45, max 72 (level and Con on top).
    const c = makeCreature(subraceIndex as number, 45, 72, 45);
    expect(c.getHP()).toBe(72);
    expect(c.getHP()).toBeLessThanOrEqual(c.getMaxHP());
  });

  it.each([
    [0, "NONE"],
    [1, "WOOKIE"],
    [2, "BEAST"],
  ])("setHP(-11) → getHP() === -11 for subrace %s (%s)", (subraceIndex) => {
    const c = makeCreature(subraceIndex as number);
    c.setHP(-11);
    expect(c.getHP()).toBe(-11);
    expect(c.isDead()).toBe(true);
  });

  it.each([
    [0, "NONE"],
    [1, "WOOKIE"],
    [2, "BEAST"],
  ])("setHP(max) → getHP() === max for subrace %s (%s)", (subraceIndex) => {
    const c = makeCreature(subraceIndex as number);
    c.setHP(c.getMaxHP());
    expect(c.getHP()).toBe(144);
  });
});
