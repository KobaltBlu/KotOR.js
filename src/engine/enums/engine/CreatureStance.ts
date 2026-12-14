/**
 * CreatureStance enum.
 *
 * The KotOR II stance a creature is holding. Set while a stance action runs and
 * reset to NONE when it ends or is cleared from the queue. IsMeditating reads it.
 *
 * @file CreatureStance.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @enum
 */
export enum CreatureStance {
  TOTAL_DEFENSE = 0,
  MEDITATIVE = 1,
  NONE = 0xff,
}
