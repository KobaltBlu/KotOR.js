/**
 * A short guide to Forge, from Help.
 *
 * @file ModalGuide.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useState } from "react";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import { getCommand } from "@apps/forge/commands/forgeCommands";
import { formatKeybinding, keybindingFor } from "@apps/forge/commands/forgeKeybindings";
import { ModalState } from "@apps/forge/states/modal/ModalState";

/** A command's shortcut in brackets, as the user has it set. */
const keys = (id: string): string => {
  const command = getCommand(id);
  const shortcut = command && formatKeybinding(keybindingFor(command));
  return shortcut ? ` (${shortcut})` : "";
};

const SECTIONS: Array<{ title: string; points: () => string[] }> = [
  {
    title: "Look at the game's files",
    points: () => [
      "File > Load Game Directory tells Forge where the game is installed. The Game panel then lists everything in it.",
      `Quick Open${keys("forge.file.quickOpen")} opens a file by name. Search in Files${keys("forge.edit.searchInFiles")} looks inside them.`,
      "A file from the game's archives can be opened and changed, but saving asks for a new place: the archives themselves are never written to.",
    ],
  },
  {
    title: "Change a game file for your mod",
    points: () => [
      "Make a project first, with File > New Project. It is the folder your mod's files live in.",
      "Right-click a file in the Game panel and choose Copy to Project. Open the copy from the Project panel and save it as often as you like.",
      "Copy to Override puts a file straight in the game's Override folder, where the game reads it before its own.",
    ],
  },
  {
    title: "Work on a whole module",
    points: () => [
      "File > New Project from Module unpacks one of the game's modules, or your own, into a new project.",
      "Project > Open Module Editor shows its area. Place, move and turn things there, and preview it with P.",
      "Project > Export Module makes a .mod file of it. Export Module to Game puts that in the game's modules folder.",
    ],
  },
  {
    title: "Scripts",
    points: () => [
      `Open an .nss file and compile it with Project > Compile This Script${keys("forge.project.compile")}. Errors are listed under the script.`,
      "Where Is This File Used?, in a tab's right-click menu, lists the files that name a script, blueprint or texture.",
    ],
  },
  {
    title: "Find your way around",
    points: () => [
      `The command palette${keys("forge.view.commandPalette")} runs any command by name.`,
      `Move Editor to the Side${keys("forge.view.splitEditor")} shows two editors next to each other.`,
      "Settings > Keyboard lists every shortcut, and you can change them there.",
    ],
  },
];

function ModalGuide({ modal }: { modal: ModalState }) {
  const [show, setShow] = useState(modal.visible);
  useEffect(() => {
    const sync = () => setShow(modal.visible);
    modal.addEventListener("onHide", sync);
    modal.addEventListener("onShow", sync);
    return () => {
      modal.removeEventListener("onHide", sync);
      modal.removeEventListener("onShow", sync);
    };
  }, [modal]);
  return (
    <ForgeDialog show={show} onHide={() => modal.close()} size="lg" className="forge-guide">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>{modal.title}</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h3>{section.title}</h3>
            <ul>{section.points().map((point) => <li key={point}>{point}</li>)}</ul>
          </section>
        ))}
      </ForgeDialog.Body>
      <ForgeDialog.Footer><ForgeButton onClick={() => modal.close()}>Close</ForgeButton></ForgeDialog.Footer>
    </ForgeDialog>
  );
}

export class ModalGuideState extends ModalState {
  title: string = "How to Use Forge";

  constructor() {
    super();
    this.setView(<ModalGuide modal={this} />);
  }
}
