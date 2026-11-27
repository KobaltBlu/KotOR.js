import type { Color } from "@math";

/**
 * IGUIControlColors interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file IGUIControlColors.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IGUIControlColors {
    BORDER: Color;
    BORDER_HOVER: Color;

    BORDER_HIGHLIGHT: Color;
    BORDER_HIGHLIGHT_HOVER: Color;

    TEXT: Color;
    TEXT_HIGHLIGHT: Color;

    LOCKED: Color;
}