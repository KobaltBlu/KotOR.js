/**
 * How the touch HUD setting is stored in the INI.
 *
 * @file touch-hud-mode.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** INI key: 0 = on for touch screens, 1 = always on, 2 = always off (the default). */
export const INI_TOUCH_HUD = 'Game Options.Touch HUD';

export enum TouchHudMode { Auto = 0, On = 1, Off = 2 }

export const TOUCH_HUD_MODE_NAMES: Record<TouchHudMode, string> = {
  [TouchHudMode.Auto]: 'auto',
  [TouchHudMode.On]: 'on',
  [TouchHudMode.Off]: 'off',
};
