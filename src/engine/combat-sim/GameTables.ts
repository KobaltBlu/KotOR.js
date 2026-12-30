import { TwoDAManager } from "@core/managers/TwoDAManager";
import { TLKManager } from "@core/managers/TLKManager";
import { TLKObject } from "@core/resource/TLKObject";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { GameState } from "@engine/runtime/GameState";

/** Files to use in place of the game's own while a session runs. */
export interface TableFiles {
  /** A spells.2da. */
  powers?: Uint8Array;
  /** A dialog.tlk. */
  text?: Uint8Array;
}

/** The game's power table and its text, with a project's laid over them. */
export class GameTables {
  #own: { powers: TwoDAObject | undefined; text: TLKObject; strings: TLKObject['TLKStrings'] } | null = null;

  /** Use these from now on. What is left out is the game's own again. */
  lay({ powers, text }: TableFiles): void {
    if (!this.#own && !powers && !text) return;
    // Read first, so that a broken file changes nothing.
    const table = powers && new TwoDAObject(powers);
    if (table && !table.columns.includes('impactscript')) throw new Error('The project’s spells.2da is not a table of powers.');
    const strings = text && new TLKObject();
    strings?.loadFromBuffer(text!, { lazy: true });

    this.#own ??= { powers: TwoDAManager.datatables.get('spells'), text: TLKManager.TLKObject, strings: TLKManager.TLKStrings };
    const next = table ?? this.#own.powers;
    if (next && next !== TwoDAManager.datatables.get('spells')) {
      TwoDAManager.datatables.set('spells', next);
      GameState.SWRuleSet.loadSpells();
    }
    TLKManager.TLKObject = strings ?? this.#own.text;
    TLKManager.TLKStrings = strings?.TLKStrings ?? this.#own.strings;
  }

  restore(): void {
    this.lay({});
    this.#own = null;
  }
}
