/**
 * Parse, format, and match Forge command keybindings (`Mod+S`, `Mod+Shift+P`).
 *
 * @file forgeKeybindings.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { executeCommand, getCommands, isCommandEnabled, type ForgeCommand } from "@apps/forge/commands/forgeCommands";
import { forgeKeybindingSettings } from "@apps/forge/settings/forgeKeybindingSettings";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";

export interface ParsedKeybinding {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

const KEY_ALIASES: Record<string, string> = {
  comma: ",",
  plus: "+",
  minus: "-",
  period: ".",
  space: " ",
};

/** Shortcuts the editors answer themselves, which can't be changed. */
export const FIXED_KEYBINDINGS: ReadonlyArray<[string, string]> = [
  ["Mod+Z", "Undo"],
  ["Mod+Y", "Redo"],
  ["Mod+Shift+Z", "Redo"],
];

/** Kept by browsers: a page never sees them. */
const BROWSER_KEYBINDINGS = ["Mod+W", "Mod+T", "Mod+N", "Mod+Shift+W", "Mod+Shift+T", "Mod+Shift+N"];
const TEXT_KEYBINDINGS = ["Mod+C", "Mod+X", "Mod+V", "Mod+A"];

const inBrowser = () => ApplicationProfile.ENV === ApplicationEnvironment.BROWSER;

export function parseKeybinding(keybinding: string): ParsedKeybinding {
  const parts = keybinding.split("+").map((part) => part.trim()).filter(Boolean);
  let mod = false;
  let shift = false;
  let alt = false;
  let key = "";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const lower = part.toLowerCase();
    if (lower === "mod" || lower === "ctrl" || lower === "cmd" || lower === "meta") {
      mod = true;
    } else if (lower === "shift") {
      shift = true;
    } else if (lower === "alt") {
      alt = true;
    } else {
      key = KEY_ALIASES[lower] || lower;
    }
  }
  return { mod, shift, alt, key };
}

/** Two spellings of one shortcut come out the same. */
function canonical(keybinding: string): string {
  const { mod, alt, shift, key } = parseKeybinding(keybinding);
  return `${mod}|${alt}|${shift}|${key}`;
}

export function defaultKeybinding(command: ForgeCommand): string | undefined {
  return (inBrowser() && command.browserKeybinding) || command.keybinding;
}

/** The shortcut of a command, as the user has it set. */
export function keybindingFor(command: ForgeCommand): string | undefined {
  return (forgeKeybindingSettings.get().bindings[command.id] ?? defaultKeybinding(command)) || undefined;
}

export function commandWithKeybinding(keybinding: string): ForgeCommand | undefined {
  const wanted = canonical(keybinding);
  return getCommands().find((command) => {
    const keys = keybindingFor(command);
    return !!keys && canonical(keys) === wanted;
  });
}

/** The key without what Alt or Shift make of it. */
function eventKeyName(event: KeyboardEvent): string {
  const plain = /^(?:Key|Digit)(.)$/.exec(event.code || "");
  return ((event.altKey || event.shiftKey) && plain ? plain[1] : event.key).toLowerCase();
}

/** The shortcut being pressed. None while only Ctrl, Shift or Alt are down. */
export function keybindingFromEvent(event: KeyboardEvent): string | undefined {
  if (["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "Dead", "Process"].includes(event.key)) return undefined;
  const name = eventKeyName(event);
  const alias = Object.keys(KEY_ALIASES).find((key) => KEY_ALIASES[key] === name) ?? name;
  return [
    event.ctrlKey || event.metaKey ? "Mod" : "",
    event.altKey ? "Alt" : "",
    event.shiftKey ? "Shift" : "",
    alias.charAt(0).toUpperCase() + alias.slice(1),
  ].filter(Boolean).join("+");
}

/** Why a shortcut can't be used, if it can't. */
export function keybindingProblem(keybinding: string): string | undefined {
  const { mod, alt, key } = parseKeybinding(keybinding);
  const isOneOf = (list: readonly string[]) => list.some((keys) => canonical(keys) === canonical(keybinding));
  if (!mod && !alt && !/^f\d+$/.test(key)) return "Hold Ctrl or Alt too. That key alone is needed for typing.";
  if (isOneOf([...FIXED_KEYBINDINGS.map(([keys]) => keys), ...TEXT_KEYBINDINGS])) return "Every editor uses that one already.";
  if (inBrowser() && isOneOf(BROWSER_KEYBINDINGS)) return "The browser keeps that one for itself.";
  return undefined;
}

export function formatKeybinding(keybinding?: string): string | undefined {
  if (!keybinding) {
    return undefined;
  }
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac/i.test(navigator.platform || navigator.userAgent || "");
  const mod = isMac ? "Cmd" : "Ctrl";
  return keybinding.replace(/Mod/g, mod);
}

export function eventMatchesKeybinding(event: KeyboardEvent, keybinding: string): boolean {
  const parsed = parseKeybinding(keybinding);
  const eventMod = event.ctrlKey || event.metaKey;
  if (parsed.mod !== eventMod) {
    return false;
  }
  if (parsed.shift !== event.shiftKey) {
    return false;
  }
  if (parsed.alt !== event.altKey) {
    return false;
  }
  const eventKey = eventKeyName(event);
  if (parsed.key === ",") {
    return eventKey === "," || event.code === "Comma";
  }
  return eventKey === parsed.key;
}

export function installForgeKeybindings(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    // Settings is waiting for the keys of a new shortcut.
    if (document.activeElement?.hasAttribute("data-recording-shortcut")) return;
    const commands = getCommands();
    for (let i = 0; i < commands.length; i++) {
      const command = commands[i];
      const keybinding = keybindingFor(command);
      if (!keybinding) {
        continue;
      }
      if (!eventMatchesKeybinding(event, keybinding)) {
        continue;
      }
      if (!isCommandEnabled(command.id)) {
        continue;
      }
      event.preventDefault();
      event.stopPropagation();
      void executeCommand(command.id);
      return;
    }
  };
  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
