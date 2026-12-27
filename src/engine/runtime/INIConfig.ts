import { DeepObject } from "@core/utility/DeepObject";
import * as swKotOR from "@engine/games/kotor/swkotorConfig";
import * as swKotOR2 from "@engine/games/tsl/swkotor2Config";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { editIniText, type IniChanges } from "@engine/runtime/iniTextEdit";

/**
 * INIConfig class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file INIConfig.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class INIConfig {
  ini_path: string;
  defaults: any;
  options: any = {};
  /**
   * The defaults with the game folder's INI over them; saves keep only what
   * differs from this. In the browser the folder can be read but not written.
   */
  private base: any = {};
  /** The save under way, so that two never write the file at once. */
  private saving: Promise<void> = Promise.resolve();

  static defaultConfigs: any = {
    swKotOR: swKotOR.default,
    swKotOR2: swKotOR2.default
  };

  private get storageKey(): string {
    return `kotor_ini_config_${this.ini_path.replace(/\./g, '_')}`;
  }

  constructor(ini_path: string, defaults: any = {}) {
    this.ini_path = ini_path;
    this.defaults = defaults;
    this.options = {};
  }

  /**
   * Parse INI text (same format as file / localStorage) into an object, by the
   * games' rules: names count exactly as written, the first section and the
   * first key of a name win, and a number is whatever digits the value starts
   * with.
   */
  private parseIniText(raw: string): any {
    const lines = raw.split(/\r?\n/);
    const parsed: any = {};
    let target: any = parsed;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim().length) continue;
      if (/^\s*[;#]/.test(line)) continue;

      const section = line.match(/^\s*\[([^\]]*)\]/);
      if (section) {
        // A second section of the same name is never looked at.
        target = {};
        if (!Object.prototype.hasOwnProperty.call(parsed, section[1])) parsed[section[1]] = target;
        continue;
      }

      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const name = line.slice(0, eq);
      if (!name.trim().length || Object.prototype.hasOwnProperty.call(target, name)) continue;
      let value: any = line.slice(eq + 1).trim();
      const number = value.match(/^([+-]?\d+(?:\.\d+)?)(?:\s|;|$)/);
      if (number) {
        value = Number(number[1]);
      } else {
        try {
          value = JSON.parse(value);
        } catch {
          // keep as string
        }
      }
      target[name] = value;
    }
    return parsed;
  }

  async load(): Promise<void> {
    if (ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON) {
      let onDisk: any = {};
      try {
        const buffer = await GameFileSystem.readFile(this.ini_path);
        onDisk = this.parseIniText(new TextDecoder('utf-8').decode(buffer));
      } catch (e) {
        console.error(e);
      }
      this.base = DeepObject.Merge({}, this.defaults, onDisk);
      this.options = DeepObject.Merge({}, this.base);
      return;
    }

    // Browser: the defaults, then the game folder's INI (read only), then the
    // changes saved in localStorage.
    let fromFile: any = {};
    try {
      const buffer = await GameFileSystem.readFile(this.ini_path);
      fromFile = this.parseIniText(new TextDecoder('utf-8').decode(buffer));
    } catch {
      // No INI in the game folder: the defaults stand.
    }
    this.base = DeepObject.Merge({}, this.defaults, fromFile);
    try {
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(this.storageKey) : null;
      this.options = DeepObject.Merge({}, this.base, stored ? this.parseIniText(stored) : {});
    } catch (e) {
      console.error(e);
      this.options = DeepObject.Merge({}, this.base);
    }
  }

  /** The options that differ from {@link base}, as nested sections. */
  private changedOptions(options: any = this.options, base: any = this.base): any {
    const out: any = {};
    for (const key of Object.keys(options)) {
      const value = options[key];
      const was = base?.[key];
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const changed = this.changedOptions(value, typeof was === 'object' && was !== null ? was : {});
        if (Object.keys(changed).length) out[key] = changed;
      } else if (String(value) !== String(was)) {
        out[key] = value;
      }
    }
    return out;
  }

  /** What a save has to change in the file: new values, and null for removed keys. */
  private fileChanges(): IniChanges {
    const changes: IniChanges = {};
    const isSection = (value: any) => typeof value === 'object' && value !== null && !Array.isArray(value);
    const changed = this.changedOptions();
    for (const section of Object.keys(changed)) {
      if (!isSection(changed[section])) continue;
      const keys = changes[section] = {} as Record<string, string | null>;
      for (const key of Object.keys(changed[section])) {
        const value = changed[section][key];
        keys[key] = value === undefined ? null : String(value);
      }
    }
    for (const section of Object.keys(this.base)) {
      if (!isSection(this.base[section]) || !isSection(this.options[section])) continue;
      for (const key of Object.keys(this.base[section])) {
        if (!(key in this.options[section])) (changes[section] ??= {})[key] = null;
      }
    }
    return changes;
  }

  /**
   * Write the changed settings into the game's INI, line by line, as the games
   * do: comments, order and settings this port does not know all stay.
   */
  private async saveToFile(): Promise<void> {
    const changes = this.fileChanges();
    if (!Object.keys(changes).length) return;
    const saved = DeepObject.Merge({}, this.options);
    let bytes: Uint8Array = new Uint8Array(0);
    try {
      bytes = await GameFileSystem.readFile(this.ini_path);
    } catch (e) {
      // A file that is there but can't be read is left alone.
      if ((e as { code?: string })?.code !== 'ENOENT') throw e;
    }
    const written = await GameFileSystem.writeFile(this.ini_path, editIniText(bytes, changes));
    if (!written) throw new Error(`Failed to write ${this.ini_path}`);
    this.base = saved;
  }

  // Code copied from linked Stack Overflow question
  // https://stackoverflow.com/questions/how-to-deep-merge-instead-of-shallow-merge
  // Answer by Salakar:
  // https://stackoverflow.com/users/salakar
  getProperty(key: string): any {
    const parts = key.split('.');
    let o: any = this.options;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!o[parts[i]]) o[parts[i]] = {};
      o = o[parts[i]];
    }
    return o[parts[parts.length - 1]];
  }

  setProperty(key: string, value: any): void {
    const parts = key.split('.');
    let o: any = this.options;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!o[parts[i]]) o[parts[i]] = {};
      o = o[parts[i]];
    }
    o[parts[parts.length - 1]] = value;
  }

  /** Remove a key, so it reads as unset again. */
  deleteProperty(key: string): void {
    const parts = key.split('.');
    let o: any = this.options;
    for (let i = 0; i < parts.length - 1; i++) {
      o = o?.[parts[i]];
      if (!o || typeof o !== 'object') return;
    }
    delete o[parts[parts.length - 1]];
  }

  toString(options: any = this.options): string {
    const parts: string[] = [];
    for (const key of Object.keys(options)) {
      parts.push(this.toStringNodeWalker(key, options[key]));
    }
    return '\r\n' + parts.join('');
  }

  private toStringNodeWalker(key: string, value: any): string {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      let out = '[' + key + ']\r\n';
      for (const k of Object.keys(value)) {
        out += this.toStringNodeWalker(k, value[k]);
      }
      return out + '\r\n';
    }
    return key + '=' + value + '\r\n';
  }

  async save(): Promise<void> {
    if (ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON) {
      this.saving = this.saving.then(() => this.saveToFile()).catch((e) => console.error(e));
      return this.saving;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, this.toString(this.changedOptions()));
      }
    } catch (e) {
      console.error(e);
    }
  }

}
