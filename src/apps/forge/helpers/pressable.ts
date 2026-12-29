/**
 * @file pressable.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type React from "react";

export interface PressableOptions {
  /** Set for a control that stays on or off, such as a tool in a palette. */
  pressed?: boolean;
  label?: string;
  disabled?: boolean;
}

/**
 * Props that let an element which cannot be a real button act as one: it can
 * be reached with Tab and answers to Enter and Space as well as the mouse.
 */
export function pressable(onPress: (e: React.SyntheticEvent) => void, options: PressableOptions = {}) {
  const { pressed, label, disabled } = options;
  return {
    role: "button",
    tabIndex: disabled ? -1 : 0,
    "aria-pressed": pressed,
    "aria-label": label,
    "aria-disabled": disabled || undefined,
    onClick: (e: React.MouseEvent) => { if (!disabled) onPress(e); },
    onKeyDown: (e: React.KeyboardEvent) => {
      // Keys pressed in a field or button inside it are not for this element.
      if (disabled || e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      e.stopPropagation();
      onPress(e);
    },
  };
}
