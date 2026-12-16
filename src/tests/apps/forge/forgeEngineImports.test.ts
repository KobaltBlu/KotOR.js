/**
 * Forge's bundle takes every `@core/*` and `@engine/*` import from the KotOR
 * library at runtime (see the externals in webpack/Forge.js), so each value
 * Forge imports from them must be exported by src/KotOR.ts. A missing export
 * would be `undefined` in Forge with no build error.
 */
import { beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";

const ROOT = path.resolve(__dirname, "../../../..");
/** The app code that ends up in the Forge bundle. */
const FORGE_SOURCES = ["src/apps/forge", "src/apps/common", "src/apps/launcher"];
/**
 * The debugger takes engine modules from the library the same way, except the
 * React map component it bundles itself (webpack/Debugger.js).
 */
const DEBUGGER_SOURCES = ["src/apps/debugger", "src/engine/debug/inspect/TopDownMap.tsx"];
const DEBUGGER_BUNDLED = "@engine/debug/inspect/TopDownMap";
const ENGINE_IMPORT = /^@(core|engine)\//;

interface EngineImport {
  file: string;
  module: string;
  name: string;
}

function sourceFiles(dir: string): string[] {
  if (fs.statSync(dir).isFile()) return [dir];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

/** Value imports (not `import type`) from engine modules, plus any default or namespace import. */
function engineValueImports(file: string): EngineImport[] {
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: EngineImport[] = [];
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!ENGINE_IMPORT.test(module) || !clause || clause.isTypeOnly) continue;
    if (clause.name) {
      found.push({ file: rel, module, name: "default" });
    }
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      found.push({ file: rel, module, name: "* as " + bindings.name.text });
    } else if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue;
        found.push({ file: rel, module, name: (element.propertyName ?? element.name).text });
      }
    }
  }
  return found;
}

function libraryExports(): Set<string> {
  const configPath = path.join(ROOT, "tsconfig.json");
  const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: () => undefined,
  });
  const entry = path.join(ROOT, "src/KotOR.ts");
  const program = ts.createProgram([entry], { ...config!.options, noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const symbol = checker.getSymbolAtLocation(program.getSourceFile(entry)!);
  return new Set(checker.getExportsOfModule(symbol!).map((s) => s.name));
}

function missingExports(sources: string[], exported: Set<string>, bundled: string[] = []): string[] {
  const imports = sources
    .flatMap((dir) => sourceFiles(path.join(ROOT, dir)))
    .flatMap(engineValueImports)
    .filter((entry) => !bundled.includes(entry.module));
  expect(imports.length).toBeGreaterThan(0);
  return imports
    .filter((entry) => !exported.has(entry.name))
    .map((entry) => `${entry.file}: ${entry.name} from ${entry.module}`);
}

describe("engine imports taken from the KotOR library", () => {
  let exported: Set<string>;
  beforeAll(() => {
    exported = libraryExports();
  }, 120000);

  it("are all exported for Forge", () => {
    expect(missingExports(FORGE_SOURCES, exported)).toEqual([]);
  });

  it("are all exported for the debugger", () => {
    expect(missingExports(DEBUGGER_SOURCES, exported, [DEBUGGER_BUNDLED])).toEqual([]);
  });
});
