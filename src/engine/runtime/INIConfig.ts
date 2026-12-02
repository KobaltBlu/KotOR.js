import { DeepObject } from "@core/utility/DeepObject";
import * as swKotOR from "@engine/games/kotor/swkotor-config";
import * as swKotOR2 from "@engine/games/tsl/swkotor2-config";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";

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
   * Browser: the defaults with the game folder's INI over them. The folder can
   * be read but not written, so saves keep only what differs from this.
   */
  private base: any = {};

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

  /** Merge defaults with current options into a new object (does not mutate defaults). */
  private applyDefaults(overrides: any): void {
    this.options = DeepObject.Merge({}, this.defaults, overrides);
  }

  /** Parse INI text (same format as file / localStorage) into an object. */
  private parseIniText(raw: string): any {
    const lines = raw.split(/\r?\n/);
    const parsed: any = {};
    let currentSection: string | null = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.length) continue;
      if (line.startsWith(';') || line.startsWith('#')) continue;

      const section = line.match(/^\[(.*)\]$/);
      if (section) {
        currentSection = section[1].trim();
        parsed[currentSection] = parsed[currentSection] || {};
        continue;
      }

      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const name = line.slice(0, eq).trim();
      if (!name.length) continue;
      let value: any = line.slice(eq + 1).trim();
      try {
        value = JSON.parse(value);
      } catch {
        // keep as string
      }

      if (currentSection) {
        parsed[currentSection][name] = value;
      } else {
        parsed[name] = value;
      }
    }
    return parsed;
  }

  async load(): Promise<void> {
    if (ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON) {
      try {
        const buffer = await GameFileSystem.readFile(this.ini_path);
        const raw = new TextDecoder('utf-8').decode(buffer);
        this.applyDefaults(this.parseIniText(raw));
        return;
      } catch (e) {
        console.error(e);
        this.applyDefaults({});
        return;
      }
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
      try {
        await GameFileSystem.writeFile(this.ini_path, new TextEncoder().encode(this.toString()));
      } catch (e) {
        console.error(e);
      }
      return;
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
