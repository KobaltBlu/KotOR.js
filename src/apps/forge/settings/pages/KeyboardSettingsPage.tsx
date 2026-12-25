/**
 * Every command and its shortcut, which can be changed here.
 *
 * @file KeyboardSettingsPage.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useState } from "react";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { commandMatchesQuery, getCommands, type ForgeCommand } from "@apps/forge/commands/forgeCommands";
import {
  commandWithKeybinding,
  defaultKeybinding,
  FIXED_KEYBINDINGS,
  formatKeybinding,
  keybindingFor,
  keybindingFromEvent,
  keybindingProblem,
} from "@apps/forge/commands/forgeKeybindings";
import { forgeKeybindingSettings } from "@apps/forge/settings/forgeKeybindingSettings";
import { registerSettingsPage, useSettingsSearch } from "@apps/forge/settings/settingsRegistry";
import { useForgeSettings } from "@apps/forge/settings/useForgeSettings";

export function KeyboardSettingsPage() {
  const search = useSettingsSearch();
  const [settings, setSettings] = useForgeSettings(forgeKeybindingSettings);
  const [filter, setFilter] = useState("");
  const [recording, setRecording] = useState("");
  const [problem, setProblem] = useState("");

  const store = (changes: Record<string, string | undefined>) => {
    const bindings: Record<string, string> = { ...settings.bindings };
    for (const [id, keys] of Object.entries(changes)) {
      if (keys === undefined) delete bindings[id];
      else bindings[id] = keys;
    }
    setSettings({ bindings });
  };

  const record = (command: ForgeCommand, event: React.KeyboardEvent) => {
    if (event.key === "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording("");
      setProblem("");
      return;
    }
    const keys = keybindingFromEvent(event.nativeEvent);
    if (!keys) return;
    const reason = keybindingProblem(keys);
    if (reason) {
      setProblem(reason);
      return;
    }
    const other = commandWithKeybinding(keys);
    if (other && other.id !== command.id) {
      setProblem(`${formatKeybinding(keys)} already runs "${other.title}". Remove it there first.`);
      return;
    }
    store({ [command.id]: keys === defaultKeybinding(command) ? undefined : keys });
    setRecording("");
    setProblem("");
  };

  const query = filter.trim() || (/^(key|short|bind|hot)/i.test(search.trim()) ? "" : search.trim());
  const commands = getCommands()
    .filter((command) => command.palette !== false)
    .filter((command) => commandMatchesQuery(command, query) || (formatKeybinding(keybindingFor(command)) ?? "").toLowerCase().includes(query.toLowerCase()));
  const changed = Object.keys(settings.bindings).length;

  return (
    <div className="forge-settings-page">
      <h3 className="forge-settings-page__title">Keyboard</h3>
      <p className="forge-settings-page__lead">Choose Change and press the keys you want. Escape cancels.</p>
      <div className="forge-shortcuts__bar">
        <ForgeInput type="search" aria-label="Filter commands" placeholder="Filter by command or keys" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ForgeButton disabled={!changed} onClick={() => setSettings({ bindings: {} })}>Reset All</ForgeButton>
      </div>
      <table className="forge-settings-table forge-shortcuts">
        <thead><tr><th scope="col">Command</th><th scope="col">Shortcut</th><th scope="col">Change</th></tr></thead>
        <tbody>
          {commands.map((command) => {
            const keys = keybindingFor(command);
            const isRecording = recording === command.id;
            return (
              <tr key={command.id}>
                <td>{command.category}: {command.title.replace(/\.\.\.$/, "")}</td>
                <td>{keys ? <kbd>{formatKeybinding(keys)}</kbd> : <span className="forge-shortcuts__none">None</span>}</td>
                <td>
                  <ForgeButton
                    size="sm"
                    aria-label={isRecording ? `Press the keys for ${command.title}` : `Change the shortcut of ${command.title}`}
                    data-recording-shortcut={isRecording || undefined}
                    onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                      // Safari leaves a clicked button unfocused, so the keys would go elsewhere.
                      e.currentTarget.focus();
                      setRecording(isRecording ? "" : command.id);
                      setProblem("");
                    }}
                    onKeyDown={isRecording ? (e: React.KeyboardEvent) => record(command, e) : undefined}
                    onBlur={isRecording ? () => { setRecording(""); setProblem(""); } : undefined}
                  >
                    {isRecording ? "Press keys..." : "Change"}
                  </ForgeButton>
                  {keys ? <ForgeButton size="sm" aria-label={`Remove the shortcut of ${command.title}`} onClick={() => store({ [command.id]: defaultKeybinding(command) ? "" : undefined })}>Remove</ForgeButton> : null}
                  {command.id in settings.bindings ? (
                    <ForgeButton size="sm" aria-label={`Reset the shortcut of ${command.title}`} onClick={() => store({ [command.id]: undefined })}>Reset</ForgeButton>
                  ) : null}
                  {isRecording && problem ? <div role="alert" className="forge-shortcuts__problem">{problem}</div> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!commands.length ? <p className="forge-settings-page__empty">No command matches.</p> : null}
      <h4 className="forge-settings-page__section">In every editor</h4>
      <table className="forge-settings-table forge-shortcuts">
        <tbody>
          {FIXED_KEYBINDINGS.map(([keys, does]) => (
            <tr key={keys}><td>{does}</td><td><kbd>{formatKeybinding(keys)}</kbd></td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

registerSettingsPage({
  id: "keyboard",
  label: "Keyboard",
  group: "application",
  icon: "fa-solid fa-keyboard",
  keywords: ["keyboard", "shortcut", "shortcuts", "keys", "keybinding", "hotkey", "bind"],
  matchesQuery: (query) => getCommands().some((command) => command.palette !== false && commandMatchesQuery(command, query)),
  render: () => React.createElement(KeyboardSettingsPage),
});
