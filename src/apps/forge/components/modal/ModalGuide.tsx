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

interface GuideSection { title: string; points: () => string[] }

const SECTIONS: GuideSection[] = [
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

const EFFECT_SECTIONS: GuideSection[] = [
  {
    title: "Start an effect",
    points: () => [
      "Effects are kept in a project, so open or make one first. Then choose Project > New Effect Model.",
      "Start with nothing, with one of Forge's own, or with one of the game's effects. The game's own file is never changed: you work on a copy.",
      "An effect from your project opens with its layers as you left them.",
    ],
  },
  {
    title: "Build it from layers",
    points: () => [
      "Add Layer opens the gallery. It has every layer of every effect in the game, Forge's own, and your templates. Pick one to see it with the rest, then press Add.",
      "Each layer has a few settings, such as color, size, amount and when it starts. 100% is how it came, and Reset puts a setting back.",
      "Swap puts another piece in a layer's place, and keeps its time and settings. Shuffle makes another one of the same kind.",
      "Drag a layer on the stage to move it. Drag its bar under the stage to change when it shows.",
      "M hides a layer and S shows it alone. That is only here: a hidden layer is still saved with the effect.",
      "Double-click a layer to change its parts one by one.",
    ],
  },
  {
    title: "Beams and jets",
    points: () => [
      "Second Person shows who an effect goes to. It comes on by itself for a beam or a jet. Set how many meters away they are.",
      "A beam that you make always goes as far as you made it, straight ahead of who it is on. Length changes how far, and Reach Second Person makes it just far enough.",
      "For a beam that follows its target, add one of the game's own beams in the Spell Builder.",
    ],
  },
  {
    title: "Keep layers for later",
    points: () => [
      "Save as Template keeps a layer with its pictures. It is in the gallery in every project.",
      "Export a template from the gallery to share it, and import one that somebody made.",
    ],
  },
  {
    title: "Before it goes into the game",
    points: () => [
      "A note under the list says when something may not look right in the game, such as a picture that is missing or too many particles. Show lists what it is.",
      "Use in a Spell saves the effect and picks it in the Spell Builder, where you add sound, damage and camera shake.",
      "Export puts the effect, its pictures and its number in visualeffects.2da into a folder, such as the game's Override folder. You see what changes first.",
    ],
  },
];

function ModalGuide({ modal, sections }: { modal: ModalState; sections: GuideSection[] }) {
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
        {sections.map((section) => (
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
    this.setView(<ModalGuide modal={this} sections={SECTIONS} />);
  }
}

/** How the Spell Designer works. */
export class ModalEffectGuideState extends ModalState {
  title: string = "How to Make Effects";

  constructor() {
    super();
    this.setView(<ModalGuide modal={this} sections={EFFECT_SECTIONS} />);
  }
}
