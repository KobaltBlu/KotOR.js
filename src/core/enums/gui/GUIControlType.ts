/**
 * GUIControlType enum.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GUIControlType.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @enum
 */
export enum GUIControlType {
  Invalid   = -1,
  Panel     = 2,
  Label     = 4,
  ProtoItem = 5,
  Button    = 6,
  CheckBox  = 7,
  Slider    = 8,
  ScrollBar = 9,
  Progress  = 10,
  Listbox   = 11,
  /** edit box — constructed by TAG, not GFF CONTROLTYPE. */
  EditBox   = 12,
  /**
   * KotOR.js drop-down (a button that opens a list). Not used by either
   * game's own files: their loaders only build list rows from types 4-8, so
   * a 13 can never become a control there. Kept below 16 so it survives any
   * tool that stores the type in four bits.
   */
  DropDown  = 13,
}