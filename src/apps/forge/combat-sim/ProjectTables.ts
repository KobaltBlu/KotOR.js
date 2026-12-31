import * as KotOR from "@apps/forge/KotOR";
import { fitsWindows1252 } from "@core/binary/windows1252";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { addPower, cellOf, setCells } from "@apps/forge/combat-sim/powerTable";

export const POWERS_FILE = 'spells.2da';
export const TEXT_FILE = 'dialog.tlk';
export const EFFECTS_FILE = 'visualeffects.2da';

/** A power as a form leaves it. */
export interface PowerChange {
  /** Its row, or none for a new one. */
  row?: number;
  /** For a new one: the row it begins as a copy of. */
  like?: number;
  cells: Record<string, string>;
  name?: string;
  description?: string;
}

/** The project's own tables of powers and effects and its game text. The game's are only read. */
export class ProjectTables {
  async read(): Promise<KotOR.TableFiles> {
    const [powers, text, effects] = await Promise.all([POWERS_FILE, TEXT_FILE, EFFECTS_FILE].map(async (name) => {
      const path = await ProjectFileSystem.locate(name);
      return path ? ProjectFileSystem.readFile(path) : undefined;
    }));
    return { powers, text, effects };
  }

  /** Where each is in the project, or would go. */
  async paths(): Promise<{ powers: string; text: string; effects: string }> {
    return {
      powers: await ProjectFileSystem.locate(POWERS_FILE) ?? `${GAME_OVERRIDE_DIR}/${POWERS_FILE}`,
      text: await ProjectFileSystem.locate(TEXT_FILE) ?? TEXT_FILE,
      effects: await ProjectFileSystem.locate(EFFECTS_FILE) ?? `${GAME_OVERRIDE_DIR}/${EFFECTS_FILE}`,
    };
  }

  /** The project's table of effects, or a copy of the game's. */
  async effects(): Promise<KotOR.TwoDAObject> {
    const { effects } = await this.read();
    // Not the one in use, which may be a project's.
    return new KotOR.TwoDAObject(effects ?? await KotOR.ResourceLoader.loadGameResource(KotOR.ResourceTypes['2da'], 'visualeffects'));
  }

  /** Change the project's table of effects, which begins as the game's. */
  async changeEffects<T>(change: (table: KotOR.TwoDAObject) => T): Promise<T> {
    const table = await this.effects();
    const changed = change(table);
    await write((await this.paths()).effects, table.toExportBuffer());
    return changed;
  }

  /** Change or add a power. Returns its row. */
  async save({ row, like, cells, name, description }: PowerChange): Promise<number> {
    const files = await this.read();
    const table = new KotOR.TwoDAObject(files.powers ?? KotOR.TwoDAManager.datatables.get('spells')!.toExportBuffer());
    const saved = row ?? addPower(table, like ?? 0, {});
    if (!table.rows[saved]) throw new Error(`There is no power in row ${saved}.`);
    setCells(table, saved, cells);
    const text = await this.#withText(files.text, table, saved, { name, spelldesc: description });
    const bytes = table.toExportBuffer();
    const paths = await this.paths();
    if (text) await write(paths.text, text);
    await write(paths.powers, bytes);
    return saved;
  }

  /** The text table with new wording in it, or nothing when all of it was there. */
  async #withText(
    own: Uint8Array | undefined, table: KotOR.TwoDAObject, row: number, wording: Record<string, string | undefined>,
  ): Promise<Uint8Array | undefined> {
    const now = (column: string) => {
      const cell = cellOf(table, row, column);
      return cell ? KotOR.TLKManager.GetStringById(Number(cell))?.Value ?? '' : '';
    };
    const changed = Object.entries(wording).filter(([column, text]) => text !== undefined && text !== now(column)) as [string, string][];
    if (!changed.length) return undefined;
    const game = await KotOR.GameFileSystem.readFile(TEXT_FILE);
    const strings = new KotOR.TLKObject();
    strings.loadFromBuffer(own ?? game);
    const ofGame = new DataView(game.buffer, game.byteOffset).getUint32(12, true);
    let isChanged = false;
    for (const [column, text] of changed) {
      if (!fitsWindows1252(text)) throw new Error('The game has no letters for some of that name or description.');
      if (!text) {
        setCells(table, row, { [column]: '' });
        continue;
      }
      const at = Number(cellOf(table, row, column) || -1);
      // Text of the game's own may be used elsewhere, so only lines added here are changed.
      const line = at >= ofGame && at < strings.getStringCount() && !this.#isShared(table, row, column, at) ? at : strings.appendString();
      strings.updateString(line, { Value: text });
      setCells(table, row, { [column]: String(line) });
      isChanged = true;
    }
    return isChanged ? strings.toExportBuffer() : undefined;
  }

  #isShared(table: KotOR.TwoDAObject, row: number, column: string, line: number): boolean {
    return Object.keys(table.rows).some((each) => Number(each) !== row && Number(cellOf(table, Number(each), column) || -1) === line);
  }
}

export async function write(path: string, bytes: Uint8Array): Promise<void> {
  const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
  if (folder) await ProjectFileSystem.mkdir(folder, { recursive: true });
  if (!(await ProjectFileSystem.writeFile(path, bytes))) throw new Error(`${path} could not be written.`);
}
