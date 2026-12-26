/**
 * Monaco navigation: definition, references, rename, highlights, and #include links.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file nssNavigation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";
import {
  preferredSymbols,
  rangeKey,
  uniqueDefinitions,
  type EngineApiModel,
  type EngineSymbol,
  type NSSPosition,
  type NSSRange,
} from "./engineApiModel";
import { nssEditorApi } from "./NSSEditorApi";
import { documentResref, modelForEditor } from "./nssIntelliSense";
import type { NSSEditorTabLike, NSSLanguageHost } from "./nssLanguageHost";
import {
  collectLocals,
  isMemberName,
  localAt,
  NSS_RESERVED_WORDS,
  usesOfGlobal,
  usesOfLocal,
  type NSSLocal,
} from "./nssLocals";
import { includeFromLine, maskNonCode } from "./nssScan";

const LANGUAGE_ID = "nwscript";
const NSS_SCHEME = "forge-nss";

interface IdentifierTarget {
  name: string;
  range: NSSRange;
  symbols: EngineSymbol[];
  local?: NSSLocal;
}

export function nssResourceUri(resref: string): monacoEditor.Uri {
  const clean = resref.replace(/\.nss$/i, "").toLowerCase();
  return monacoEditor.Uri.from({ scheme: NSS_SCHEME, path: `/${clean}.nss` });
}

export function resrefFromUri(uri: monacoEditor.Uri): string | undefined {
  if (uri.scheme !== NSS_SCHEME) return undefined;
  const base = (uri.path || "").split("/").pop() || "";
  return base.replace(/\.nss$/i, "") || undefined;
}

function toMonacoRange(range: NSSRange): monacoEditor.Range {
  return new monacoEditor.Range(
    range.start.line,
    range.start.column,
    range.end.line,
    range.end.column,
  );
}

function toNssPosition(position: monacoEditor.Position): NSSPosition {
  return { line: position.lineNumber, column: position.column };
}

function offsetRange(model: monacoEditor.editor.ITextModel, start: number, end: number): monacoEditor.Range {
  const s = model.getPositionAt(start);
  const e = model.getPositionAt(end);
  return new monacoEditor.Range(s.lineNumber, s.column, e.lineNumber, e.column);
}

function includeAtPosition(
  model: monacoEditor.editor.ITextModel,
  position: monacoEditor.Position,
) {
  return includeFromLine(model.getLineContent(position.lineNumber), position.lineNumber, position.column);
}

function resolveIdentifierTarget(
  model: monacoEditor.editor.ITextModel,
  position: monacoEditor.Position,
  host: NSSLanguageHost,
): IdentifierTarget | undefined {
  const word = model.getWordAtPosition(position);
  if (!word) return undefined;

  const range: NSSRange = {
    start: { line: position.lineNumber, column: word.startColumn },
    end: { line: position.lineNumber, column: word.endColumn },
  };

  const text = model.getValue();
  const offset = model.getOffsetAt({ lineNumber: position.lineNumber, column: word.startColumn });
  const masked = maskNonCode(text);
  // Words in strings and comments, and the members of structs, only look like names of ours.
  if (masked.slice(offset, offset + word.word.length) !== word.word || isMemberName(masked, offset)) {
    return undefined;
  }
  const local = localAt(collectLocals(text), word.word, offset);
  if (local) {
    return { name: word.word, range, symbols: [], local };
  }

  const api = modelForEditor(model, host);
  const symbols = preferredSymbols(
    api,
    word.word,
    documentResref(model, host),
    toNssPosition(position),
  ).filter((symbol) => symbol.definition);
  if (symbols.length === 0) {
    return undefined;
  }
  return { name: word.word, range, symbols };
}

function locationForSymbol(
  model: monacoEditor.editor.ITextModel,
  symbol: EngineSymbol,
  host: NSSLanguageHost,
): monacoEditor.languages.Location | undefined {
  if (!symbol.definition) return undefined;
  const current = documentResref(model, host);
  if (symbol.definition.resref === current) {
    return { uri: model.uri, range: toMonacoRange(symbol.definition.selectionRange) };
  }
  return {
    uri: nssResourceUri(symbol.definition.resref),
    range: toMonacoRange(symbol.definition.selectionRange),
  };
}

function revealInTab(tab: NSSEditorTabLike, range: NSSRange): void {
  tab.show();
  if (tab.editor) {
    tab.editor.revealLineInCenter(range.start.line);
    tab.editor.setPosition({ lineNumber: range.start.line, column: range.start.column });
    tab.editor.focus();
  }
}

function isNssFileTab(tab: NSSEditorTabLike, resref: string): boolean {
  const tabResref = String(tab.file?.resref || "").toLowerCase();
  const tabExt = String(tab.file?.ext || "nss").toLowerCase();
  return tabResref === resref.toLowerCase() && tabExt === "nss";
}

function findNssTab(host: NSSLanguageHost, resref: string): NSSEditorTabLike | undefined {
  return host.listNssTabs().find((tab) => isNssFileTab(tab, resref));
}

function waitForTab(host: NSSLanguageHost, resref: string, timeoutMs = 4000): Promise<NSSEditorTabLike | undefined> {
  const existing = findNssTab(host, resref);
  if (existing?.editor) return Promise.resolve(existing);

  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const tab = findNssTab(host, resref);
      if (tab?.editor) {
        resolve(tab);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        resolve(tab);
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

async function openNssAt(host: NSSLanguageHost, resref: string, range: NSSRange): Promise<void> {
  const existing = findNssTab(host, resref);
  if (existing) {
    revealInTab(existing, range);
    return;
  }

  let buffer = resref.toLowerCase() === "nwscript" ? host.getNwscriptBuffer() : undefined;
  if ((!buffer || !buffer.length) && host.loadNssBuffer) {
    buffer = await host.loadNssBuffer(resref);
  }
  host.openNss(resref, buffer?.length ? buffer : undefined);
  const tab = await waitForTab(host, resref);
  if (tab) {
    revealInTab(tab, range);
  }
}

function offsetToPosition(text: string, offset: number): NSSPosition {
  let line = 1;
  let column = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

interface ReferenceFile {
  text: string;
  resref: string;
  path?: string;
  model?: monacoEditor.editor.ITextModel;
  /** Open in a tab whose editor isn't there yet. */
  openWithoutModel?: boolean;
}

interface FileUses {
  file: ReferenceFile;
  uses: Array<{ start: number; end: number }>;
  /** The names that `file` can use. */
  api: EngineApiModel;
  /** Where in `file` the name is declared, as offsets. */
  declarations: Set<number>;
}

async function collectReferenceFiles(
  host: NSSLanguageHost,
  sourceModel: monacoEditor.editor.ITextModel,
): Promise<ReferenceFile[]> {
  const files = new Map<string, ReferenceFile>();
  const sourceResref = documentResref(sourceModel, host);
  files.set(sourceResref.toLowerCase(), {
    text: sourceModel.getValue(),
    resref: sourceResref,
    model: sourceModel,
  });

  for (const tab of host.listNssTabs()) {
    const resref = tab.file?.resref;
    if (!resref || files.get(resref.toLowerCase())?.model) continue;
    const model = tab.editor?.getModel() ?? undefined;
    files.set(resref.toLowerCase(), {
      text: model?.getValue() ?? tab.code,
      resref,
      path: tab.file?.path,
      model,
      openWithoutModel: !model,
    });
  }

  for (const file of await host.listProjectNss()) {
    const key = file.resref.toLowerCase();
    if (!files.has(key)) {
      files.set(key, { text: file.text, resref: file.resref, path: file.path });
    }
  }

  return [...files.values()];
}

/** The uses of a function or global in every script that means the same one. */
async function collectGlobalUses(
  target: IdentifierTarget,
  sourceModel: monacoEditor.editor.ITextModel,
  host: NSSLanguageHost,
): Promise<FileUses[]> {
  // By script, not by place in it: an unsaved edit moves the place.
  const definedIn = new Set(target.symbols.map((symbol) => symbol.definition?.resref.toLowerCase()).filter((resref): resref is string => !!resref));
  const found: FileUses[] = [];
  if (definedIn.size === 0) return found;

  const files = await collectReferenceFiles(host, sourceModel);
  const textOf = new Map(files.map((file) => [file.resref.toLowerCase(), file.text]));
  for (const file of files) {
    if (!file.text.includes(target.name)) continue;
    const includes = host.resolveIncludes ? await host.resolveIncludes(file.text) : new Map<string, string>();
    // Open scripts are read as they stand, saved or not.
    const current = new Map([...includes].map(([resref, text]) => [resref, textOf.get(resref.toLowerCase()) ?? text]));
    const api = nssEditorApi.getModel(file.text, file.resref, current);
    const visible = preferredSymbols(api, target.name)
      .filter((symbol) => symbol.definition && definedIn.has(symbol.definition.resref.toLowerCase()));
    if (!visible.length) continue;

    const declared = new Set(
      visible
        .filter((symbol) => symbol.definition?.resref === file.resref)
        .map((symbol) => rangeKey(symbol.definition!.selectionRange)),
    );
    const uses = usesOfGlobal(file.text, target.name);
    const declarations = new Set(
      uses
        .filter(({ start, end }) => declared.has(rangeKey({
          start: offsetToPosition(file.text, start),
          end: offsetToPosition(file.text, end),
        })))
        .map(({ start }) => start),
    );
    if (uses.length) found.push({ file, uses, api, declarations });
  }
  return found;
}

async function collectReferences(
  target: IdentifierTarget,
  sourceModel: monacoEditor.editor.ITextModel,
  host: NSSLanguageHost,
  includeDeclaration: boolean,
): Promise<monacoEditor.languages.Location[]> {
  const { local } = target;
  if (local) {
    return usesOfLocal(sourceModel.getValue(), local)
      .filter(({ start }) => includeDeclaration || start !== local.offset)
      .map(({ start, end }) => ({ uri: sourceModel.uri, range: offsetRange(sourceModel, start, end) }));
  }

  const references: monacoEditor.languages.Location[] = [];
  for (const { file, uses, declarations } of await collectGlobalUses(target, sourceModel, host)) {
    const uri = file.model?.uri ?? nssResourceUri(file.resref);
    for (const { start, end } of uses) {
      if (!includeDeclaration && declarations.has(start)) continue;
      const from = offsetToPosition(file.text, start);
      const to = offsetToPosition(file.text, end);
      references.push({ uri, range: new monacoEditor.Range(from.line, from.column, to.line, to.column) });
    }
  }
  return references;
}

/** Why nothing can be called `name`, or undefined when something can. */
function badName(name: string, host: NSSLanguageHost): string | undefined {
  if (!/^[A-Za-z_]\w*$/.test(name)) {
    return `${JSON.stringify(name)} is not a valid NWScript identifier.`;
  }
  if (NSS_RESERVED_WORDS.has(name) || host.getEngineTypes().some((type) => type.name === name)) {
    return `"${name}" is a word of the NWScript language.`;
  }
  return undefined;
}

/** Why the symbols can't be renamed: what declares them isn't ours to change. */
async function fixedDefinition(
  symbols: EngineSymbol[],
  model: monacoEditor.editor.ITextModel,
  host: NSSLanguageHost,
): Promise<string | undefined> {
  if (symbols.every((symbol) => symbol.sourceKind === "engine")) {
    return "Engine API symbols come from the active nwscript.nss and cannot be renamed from a script.";
  }
  const current = documentResref(model, host).toLowerCase();
  const ours = new Set([current]);
  for (const tab of host.listNssTabs()) {
    if (tab.file?.resref && tab.file.path && !tab.file.archive_path && !tab.file.useGameFileSystem) {
      ours.add(tab.file.resref.toLowerCase());
    }
  }
  const outside = symbols
    .map((symbol) => symbol.definition?.resref)
    .filter((resref): resref is string => !!resref && !ours.has(resref.toLowerCase()));
  if (!outside.length) return undefined;
  const project = new Set((await host.listProjectNss()).map((file) => file.resref.toLowerCase()));
  const game = outside.find((resref) => !project.has(resref.toLowerCase()));
  return game && `This is declared in ${game}.nss, a game script that isn't in the project. Copy it into the project to rename it.`;
}

/** Put `newName` in place of each of `uses`; everything else in the text, line endings included, stays. */
export function replaceUses(text: string, uses: ReadonlyArray<{ start: number; end: number }>, newName: string): string {
  let out = "";
  let from = 0;
  for (const { start, end } of [...uses].sort((a, b) => a.start - b.start)) {
    out += text.slice(from, start) + newName;
    from = end;
  }
  return out + text.slice(from);
}

type RenameResult = monacoEditor.languages.WorkspaceEdit & monacoEditor.languages.Rejection;

async function renameEdits(
  model: monacoEditor.editor.ITextModel,
  position: monacoEditor.Position,
  newName: string,
  host: NSSLanguageHost,
): Promise<RenameResult> {
  const reject = (rejectReason: string): RenameResult => ({ edits: [], rejectReason });
  const target = resolveIdentifierTarget(model, position, host);
  if (!target) return reject("No NWScript symbol at this location.");
  if (newName === target.name) return { edits: [] };
  const bad = badName(newName, host);
  if (bad) return reject(bad);

  const { local } = target;
  if (local) {
    const text = model.getValue();
    // One of that name whose block overlaps this one's would take over some of the uses, or lose its own.
    const taken = collectLocals(text).some((other) =>
      other.name === newName && other.offset < local.scopeEnd && local.offset < other.scopeEnd);
    if (taken) return reject(`This function already has a variable called ${newName}.`);
    if (modelForEditor(model, host).symbolsByName.has(newName)) {
      return reject(`${newName} is already the name of a function or constant.`);
    }
    return {
      edits: usesOfLocal(text, local).map(({ start, end }) => ({
        resource: model.uri,
        versionId: model.getVersionId(),
        textEdit: { range: offsetRange(model, start, end), text: newName },
      })),
    };
  }

  const fixed = await fixedDefinition(target.symbols, model, host);
  if (fixed) return reject(fixed);

  const edits: monacoEditor.languages.IWorkspaceTextEdit[] = [];
  const closed: Array<{ path: string; before: string; after: string }> = [];
  for (const { file, uses, api } of await collectGlobalUses(target, model, host)) {
    if (api.symbolsByName.has(newName)) {
      return reject(`${newName} is already the name of a function or constant in ${file.resref}.nss.`);
    }
    const locals = collectLocals(file.text);
    if (uses.some(({ start }) => localAt(locals, newName, start))) {
      return reject(`${file.resref}.nss has a variable called ${newName} where this is used.`);
    }
    if (file.model) {
      for (const { start, end } of uses) {
        edits.push({
          resource: file.model.uri,
          versionId: file.model.getVersionId(),
          textEdit: { range: offsetRange(file.model, start, end), text: newName },
        });
      }
    } else if (file.openWithoutModel) {
      return reject(`${file.resref}.nss is still opening. Show its tab, then rename again.`);
    } else if (file.path && host.writeProjectFile) {
      closed.push({ path: file.path, before: file.text, after: replaceUses(file.text, uses, newName) });
    }
  }

  if (closed.length && host.writeProjectFile) {
    const paths = closed.map((file) => file.path);
    if (host.confirmRenameInFiles && !(await host.confirmRenameInFiles(paths, target.name, newName))) {
      return reject("Nothing was renamed.");
    }
    const written: typeof closed = [];
    for (const file of closed) {
      if (await host.writeProjectFile(file.path, file.after)) {
        written.push(file);
        continue;
      }
      const stuck: string[] = [];
      for (const done of written) {
        if (!(await host.writeProjectFile(done.path, done.before))) stuck.push(done.path);
      }
      return reject(`${file.path} couldn't be saved, so nothing was renamed.`
        + (stuck.length ? ` These couldn't be put back: ${stuck.join(", ")}.` : ""));
    }
    host.renamedInFiles?.(paths, async () => {
      const now = new Map((await host.listProjectNss()).map((file) => [file.path, file.text]));
      const kept: string[] = [];
      for (const file of closed) {
        const same = now.get(file.path) === file.after;
        if (!same || !(await host.writeProjectFile!(file.path, file.before))) kept.push(file.path);
      }
      return kept;
    });
  }
  return { edits };
}

export function registerNssNavigation(host: NSSLanguageHost): void {
  monacoEditor.editor.registerEditorOpener({
    openCodeEditor: async (_source, resource, selection) => {
      const resref = resrefFromUri(resource);
      if (!resref) return false;
      const range: NSSRange = !selection
        ? { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } }
        : "startLineNumber" in selection
          ? {
            start: { line: selection.startLineNumber, column: selection.startColumn },
            end: { line: selection.endLineNumber, column: selection.endColumn },
          }
          : {
            start: { line: selection.lineNumber, column: selection.column },
            end: { line: selection.lineNumber, column: selection.column },
          };
      await openNssAt(host, resref, range);
      return true;
    },
  });

  monacoEditor.languages.registerDefinitionProvider(LANGUAGE_ID, {
    provideDefinition: (model, position) => {
      const include = includeAtPosition(model, position);
      if (include) {
        const resref = include.resource.replace(/\.nss$/i, "");
        return [{ uri: nssResourceUri(resref), range: new monacoEditor.Range(1, 1, 1, 1) }];
      }

      const target = resolveIdentifierTarget(model, position, host);
      if (!target) return [];

      if (target.local) {
        return [{ uri: model.uri, range: offsetRange(model, target.local.offset, target.local.offset + target.name.length) }];
      }

      const locations: monacoEditor.languages.Location[] = [];
      for (const symbol of uniqueDefinitions(target.symbols)) {
        const location = locationForSymbol(model, symbol, host);
        if (location) {
          locations.push(location);
        }
      }
      return locations;
    },
  });

  monacoEditor.languages.registerReferenceProvider(LANGUAGE_ID, {
    provideReferences: async (model, position, context) => {
      const target = resolveIdentifierTarget(model, position, host);
      if (!target) return [];
      return collectReferences(target, model, host, context.includeDeclaration);
    },
  });

  monacoEditor.languages.registerRenameProvider(LANGUAGE_ID, {
    resolveRenameLocation: async (model, position) => {
      if (includeAtPosition(model, position)) {
        return {
          rejectReason: "Rename Symbol does not rename #include resource files.",
          range: new monacoEditor.Range(1, 1, 1, 1),
          text: "",
        };
      }
      const target = resolveIdentifierTarget(model, position, host);
      if (!target) {
        return {
          rejectReason: "No NWScript symbol at this location.",
          range: new monacoEditor.Range(position.lineNumber, position.column, position.lineNumber, position.column),
          text: "",
        };
      }
      const rejectReason = target.local ? undefined : await fixedDefinition(target.symbols, model, host);
      if (rejectReason) {
        return { rejectReason, range: toMonacoRange(target.range), text: target.name };
      }
      return {
        range: toMonacoRange(target.range),
        text: target.name,
      };
    },
    provideRenameEdits: (model, position, newName) => renameEdits(model, position, newName, host),
  });

  monacoEditor.languages.registerDocumentHighlightProvider(LANGUAGE_ID, {
    provideDocumentHighlights: (model, position) => {
      const target = resolveIdentifierTarget(model, position, host);
      if (!target) return [];

      const text = model.getValue();
      const { local } = target;
      const currentResref = documentResref(model, host);
      const declarations = new Set(
        target.symbols
          .filter((symbol) => symbol.definition?.resref === currentResref)
          .map((symbol) => rangeKey(symbol.definition!.selectionRange)),
      );
      return (local ? usesOfLocal(text, local) : usesOfGlobal(text, target.name)).map(({ start, end }) => {
        const range = offsetRange(model, start, end);
        const declared = local
          ? start === local.offset
          : declarations.has(`${range.startLineNumber}:${range.startColumn}-${range.endLineNumber}:${range.endColumn}`);
        return {
          range,
          kind: declared
            ? monacoEditor.languages.DocumentHighlightKind.Write
            : monacoEditor.languages.DocumentHighlightKind.Read,
        };
      });
    },
  });

  monacoEditor.languages.registerLinkProvider(LANGUAGE_ID, {
    provideLinks: (model) => {
      const links: monacoEditor.languages.ILink[] = [];
      for (let lineNumber = 1; lineNumber <= model.getLineCount(); lineNumber += 1) {
        const include = includeFromLine(model.getLineContent(lineNumber), lineNumber);
        if (!include) continue;
        const resref = include.resource.replace(/\.nss$/i, "");
        links.push({
          range: toMonacoRange(include.range),
          url: nssResourceUri(resref),
          tooltip: `Open ${resref}.nss`,
        });
      }
      return { links };
    },
  });
}
