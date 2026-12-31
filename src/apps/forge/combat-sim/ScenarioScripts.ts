import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";
import {
  compileNssSource, getForgeScriptCompileTarget, loadGameNssSource, NssIncludeCache, resolveIncludesForNss,
} from "@apps/forge/helpers/ForgeNWScriptCompile";
import { decodeGameText, encodeGameText } from "@apps/forge/helpers/gameText";
import { describeNssProblem, hasNssEntryPoint, type NssSites } from "@apps/forge/helpers/nssSource";
import { ScriptDrafts, type ScriptEdit } from "@apps/forge/combat-sim/ScriptDrafts";
import { changeBytes, writeEdits } from "@apps/forge/combat-sim/writeEdits";
import { callableFunctions, withCall } from "@apps/forge/combat-sim/scriptCall";
import { scriptParts } from "@apps/forge/combat-sim/scriptParts";

export interface ScenarioCompile {
  /** Every script of the fight, by name. */
  scripts: Map<string, Uint8Array>;
  /** The ones that are not as they were at the last compile that worked. */
  changed: Map<string, Uint8Array>;
  /** Why nothing was taken, each with its file. */
  problems: string[];
  /** Changed values that had no place in the scripts any more, and are gone. */
  lost: ScriptEdit[];
}

interface CompiledScript {
  /** What it was made from: its own text and everything it includes. */
  madeFrom: string;
  ncs: Uint8Array;
  sites?: NssSites;
}

/** A piece of script ready to run on its own. */
export interface CompiledCall {
  ncs?: Uint8Array;
  sites?: NssSites;
  problems: string[];
}

/** Reads includes from the scenario's folders, with the values changed there, then from the game. Open tabs and other folders don't count. */
export class LayeredIncludes extends NssIncludeCache {
  readonly #sources = new Map<string, Promise<string | undefined>>();

  constructor(private readonly drafts: ScriptDrafts){
    super();
  }

  override read(resref: string): Promise<string | undefined> {
    let source = this.#sources.get(resref);
    if (!source) {
      const own = this.drafts.text(resref);
      source = own !== undefined
        ? Promise.resolve(own || undefined)
        : loadGameNssSource(resref).then((buffer) => (buffer?.length ? decodeGameText(buffer) : undefined));
      this.#sources.set(resref, source);
    }
    return source;
  }
}

/** The scripts a scenario lays over its module, compiled from its folders. */
export class ScenarioScripts {
  /** The scripts with the values that are being tried out. */
  readonly drafts = new ScriptDrafts();
  #lost: ScriptEdit[] = [];
  readonly #folders: string[];
  /** The last of them as it was given, where new scripts go. */
  readonly #newest: string | undefined;
  #compiled = new Map<string, CompiledScript>();
  /** The scripts' files by lower-case name, as they were last looked for. */
  #files = new Map<string, string>();

  /** Folders from the project's folder, which is "." itself. A script in a later one wins over an earlier one's. */
  constructor(folders: readonly string[]){
    this.#newest = folders.length ? normalizeProjectRel(folders[folders.length - 1]).replace(/^\.(?:\/|$)|\/$/g, '') : undefined;
    this.#folders = folders.map((folder) => normalizeProjectRel(folder).replace(/^\.(?:\/|$)/, '').toLowerCase());
  }

  /** Whether a saved file can change the fight. */
  covers(path: string): boolean {
    const rel = normalizeProjectRel(path).toLowerCase();
    return /\.(nss|ncs)$/.test(rel) && this.#folders.includes(rel.slice(0, Math.max(0, rel.lastIndexOf('/'))));
  }

  /** Files by lower-case name, from the last folder that has each. */
  async #list(problems: string[]): Promise<Map<string, string>> {
    if (!this.#folders.length) return new Map();
    const byFolder = new Map<string, string[]>(this.#folders.map((folder): [string, string[]] => [folder, []]));
    for (const entry of await ProjectFileSystem.readdir('', { recursive: true })) {
      const rel = normalizeProjectRel(entry);
      if (this.covers(rel)) byFolder.get(rel.slice(0, Math.max(0, rel.lastIndexOf('/'))).toLowerCase())?.push(rel);
    }
    const files = new Map<string, string>();
    for (const [folder, paths] of byFolder) {
      if (!paths.length) problems.push(`There are no scripts in "${folder}".`);
      for (const path of paths) {
        const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
        // A folder's script replaces an earlier one's in either form.
        const other = name.endsWith('.nss') ? name.replace(/nss$/, 'ncs') : name.replace(/ncs$/, 'nss');
        if (!paths.some((each) => each.toLowerCase().endsWith(`/${other}`))) files.delete(other);
        files.set(name, path);
      }
    }
    return files;
  }

  /** Look for the files again, and read every source. */
  async #refresh(problems: string[]): Promise<Map<string, string>> {
    const files = await this.#list(problems);
    const sources = await Promise.all([...files].filter(([name]) => name.endsWith('.nss')).map(async ([name, path]): Promise<[string, string]> =>
      [name.slice(0, -4), decodeGameText(await ProjectFileSystem.readFile(path))]));
    this.#files = files;
    this.#lost.push(...this.drafts.update(new Map(sources)));
    return files;
  }

  /** Put the changed values of a script into its file. Returns the file as it is now. */
  async write(resref: string): Promise<Uint8Array> {
    const path = this.pathOf(resref);
    if (!path) throw new Error('it is not in the scenario’s script folders any more.');
    const bytes = await writeEdits(path, this.drafts.edits.filter((edit) => edit.file === resref));
    this.drafts.written(resref, decodeGameText(bytes));
    return bytes;
  }

  /** Sources as these scripts see them. */
  includes(): LayeredIncludes {
    return new LayeredIncludes(this.drafts);
  }

  includesOf(source: string): Promise<Map<string, string>> {
    return resolveIncludesForNss(source, this.includes());
  }

  /** Whether a script or anything it includes has a function by this name. */
  async defines(resref: string, name: string): Promise<boolean> {
    const source = this.drafts.saved(resref.toLowerCase()) ?? '';
    return [source, ...(await this.includesOf(source)).values()].some((text) =>
      text.includes(name) && scriptParts(text).some((part) => part.kind !== 'global' && part.names[0] === name));
  }

  get hasFolder(): boolean { return this.#newest !== undefined; }

  /** Add a script to the last folder. Returns its path. */
  async create(resref: string, text: string): Promise<string> {
    if (this.#newest === undefined) throw new Error('The scenario has no script folder.');
    const path = this.#newest ? `${this.#newest}/${resref}.nss` : `${resref}.nss`;
    if (await ProjectFileSystem.exists(path)) throw new Error(`There is a ${path} already.`);
    if (this.#newest) await ProjectFileSystem.mkdir(this.#newest, { recursive: true });
    if (!(await ProjectFileSystem.writeFile(path, encodeGameText(text.replace(/\r?\n/g, '\r\n'))))) throw new Error(`${path} could not be written.`);
    await this.#refresh([]);
    return path;
  }

  /** Change a script's file, when it still compiles with the change. Values being tried out stay as they are. */
  async change(resref: string, change: (source: string) => string): Promise<{ before: Uint8Array; after: Uint8Array }> {
    const path = this.pathOf(resref);
    if (!path) throw new Error(`${resref}.nss is not in the scenario’s script folders any more.`);
    const before = new Uint8Array(await ProjectFileSystem.readFile(path));
    let text = '';
    const after = changeBytes(before, (source) => {
      if (source !== this.drafts.saved(resref)) throw new Error(`${resref}.nss was changed just now. Look again where the step goes.`);
      text = change(source);
      return text;
    });
    const whole = hasNssEntryPoint(text) ? text : `${text}\nvoid main() {}\n`;
    const { problems } = await compileNssSource(whole, { includes: this.includes(), target: getForgeScriptCompileTarget() });
    if (problems.length) throw new Error(`${resref}.nss would not compile with that, so it is as it was. ${problems.slice(0, 3).map(describeNssProblem).join(' ')}`);
    if (!(await ProjectFileSystem.writeFile(path, after))) throw new Error(`${path} could not be written.`);
    await this.#refresh([]);
    return { before, after };
  }

  /** Compile what changed since the last time. Any problem leaves the last working scripts in place. */
  async compile(): Promise<ScenarioCompile> {
    const problems: string[] = [];
    const files = await this.#refresh(problems);
    const lost = this.#lost.splice(0);
    const includes = new LayeredIncludes(this.drafts);
    const target = getForgeScriptCompileTarget();
    const compiled = new Map<string, CompiledScript>();
    const changed = new Map<string, Uint8Array>();

    for (const [name, path] of files) {
      const resref = name.slice(0, -4);
      if (name.endsWith('.ncs')) {
        // Compiled by something else; its source, when there is one, is newer.
        if (files.has(`${resref}.nss`)) continue;
        const ncs = await ProjectFileSystem.readFile(path);
        const last = this.#compiled.get(resref);
        const same = last?.ncs.length === ncs.length && last.ncs.every((byte, i) => byte === ncs[i]);
        compiled.set(resref, same ? last! : { madeFrom: '', ncs });
        if (!same) changed.set(resref, ncs);
        continue;
      }
      if (resref === 'nwscript') continue;
      const source = await includes.read(resref);
      if (!source) continue;
      const parts = await resolveIncludesForNss(source, includes);
      const madeFrom = JSON.stringify([target, source, ...parts]);
      const last = this.#compiled.get(resref);
      if (last?.madeFrom === madeFrom) {
        compiled.set(resref, last);
        continue;
      }
      const result = await compileNssSource(source, { includes, target, sites: true });
      if (result.includeOnly) continue;
      if (!result.ok || !result.ncs) {
        problems.push(...result.problems.map((problem) => `${path}: ${describeNssProblem(problem)}`));
        continue;
      }
      compiled.set(resref, { madeFrom, ncs: result.ncs, sites: result.sites });
      changed.set(resref, result.ncs);
    }

    if (problems.length) return { scripts: this.#bytes(this.#compiled), changed: new Map(), problems, lost };
    this.#compiled = compiled;
    return { scripts: this.#bytes(compiled), changed, problems, lost };
  }

  #bytes(compiled: Map<string, CompiledScript>): Map<string, Uint8Array> {
    return new Map([...compiled].map(([name, { ncs }]) => [name, ncs]));
  }

  /** Where the calls of one of these scripts are in its source, for the ones compiled here. */
  sitesOf(resref: string): NssSites | undefined {
    return this.#compiled.get(resref.toLowerCase())?.sites;
  }

  has(resref: string): boolean {
    return this.#compiled.has(resref.toLowerCase());
  }

  /** The project's file for a source, when it is one of these. */
  pathOf(resref: string): string | undefined {
    return this.#files.get(`${resref.toLowerCase()}.nss`);
  }

  /** Every source here, without its extension. */
  async sources(): Promise<string[]> {
    await this.#refresh([]);
    return [...this.#files.keys()].filter((name) => name.endsWith('.nss') && name !== 'nwscript.nss').map((name) => name.slice(0, -4)).sort();
  }

  /** What can be called in a script: its own functions, and those of the includes that are here too. */
  async functions(resref: string): Promise<string[]> {
    const includes = new LayeredIncludes(this.drafts);
    const source = this.pathOf(resref) ? await includes.read(resref.toLowerCase()) : undefined;
    if (!source) return [];
    const own = [...await resolveIncludesForNss(source, includes)].filter(([name]) => this.pathOf(name)).map(([, text]) => text);
    return [...new Set([source, ...own].flatMap(callableFunctions))].sort();
  }

  /** Compile a script with its main function replaced by one call, and a function added that the call needs. */
  async compileCall(resref: string, call: string, helper?: { name: string; text: string }): Promise<CompiledCall> {
    const problems: string[] = [];
    const files = await this.#refresh(problems);
    if (problems.length) return { problems };
    const includes = new LayeredIncludes(this.drafts);
    const source = files.has(`${resref.toLowerCase()}.nss`) ? await includes.read(resref.toLowerCase()) : undefined;
    if (source === undefined && resref) return { problems: [`There is no ${resref}.nss in the scenario's script folders.`] };
    const needed = helper && !(await this.defines(resref, helper.name)) ? `\n${helper.text}` : '';
    const { ncs, sites, problems: errors } = await compileNssSource(withCall(`${source ?? ''}${needed}`, call), {
      includes, target: getForgeScriptCompileTarget(), sites: true,
    });
    const lines = (source ?? '').split('\n').length;
    return {
      ncs, sites,
      problems: errors.map((problem) => (!problem.include && (problem.line ?? 0) > lines
        ? `${call}: ${problem.message}`
        : `${resref}.nss: ${describeNssProblem(problem)}`)),
    };
  }

  /** Scripts the game's Override folder has too, which it plays instead of these. */
  hiddenByOverride(): string[] {
    return [...this.#compiled.keys()].filter((name) => KotOR.ResourceLoader.hasOverrideFile(KotOR.ResourceTypes.ncs, name));
  }
}
