/**
 * Text and number boxes for settings pages that let a value be typed in full: one
 * half typed, or cleared to type another, is kept in the box and not saved.
 *
 * @file SettingFields.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useState } from "react";
import { ForgeInput } from "@apps/forge/components/ui/ForgeInput";
import { parseNumberDraft } from "@apps/forge/components/ui/ForgeNumberField";

/** What to save of a number still being typed: only one that is allowed as it stands. */
export function numberWhileTyping(text: string, min: number, max: number): number | null {
  const value = parseNumberDraft(text);
  return value !== null && value >= min && value <= max ? value : null;
}

/** What to save of a number once it is done with: the nearest allowed one, or nothing when it isn't one. */
export function numberWhenDone(text: string, min: number, max: number): number | null {
  const value = parseNumberDraft(text);
  return value === null ? null : Math.max(min, Math.min(max, value));
}

interface SettingNumberFieldProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => void;
  "aria-label": string;
}

export function SettingNumberField({ value, min, max, step, onCommit, "aria-label": label }: SettingNumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    const done = draft === null ? null : numberWhenDone(draft, min, max);
    setDraft(null);
    if (done !== null && done !== value) onCommit(done);
  };
  return (
    <ForgeInput
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const typed = numberWhileTyping(e.target.value, min, max);
        if (typed !== null) onCommit(typed);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish();
      }}
      aria-label={label}
    />
  );
}

interface SettingTextFieldProps {
  value: string;
  /** Called once the text is done with (Enter, or leaving the box). */
  onCommit: (value: string) => void;
  "aria-label": string;
}

export function SettingTextField({ value, onCommit, "aria-label": label }: SettingTextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <ForgeInput
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish();
      }}
      aria-label={label}
    />
  );
}
