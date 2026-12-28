/**
 * PerceptionMask enum.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file PerceptionMask.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @enum
 */
export enum PerceptionMask {
  SEEN = 0x01,
  HEARD = 0x02,
  SEEN_AND_HEARD = 0x03,
  INAUDIBLE = 0x04, // ???
  INVISIBLE = 0x08, // ???
  /** In a perception list: the viewer failed its save against the other's Sanctuary. */
  SANCTUARY_HIDDEN = 0x04,
  /** In a perception list: the viewer made that save and sees the other. */
  SANCTUARY_NOTICED = 0x08,
  /** In a perception list: the viewer can't see the other, being blind or the other invisible. */
  UNSEEABLE = 0x10,
}