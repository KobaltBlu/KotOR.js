import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const providers: Record<string, any> = {};
const models = new Map<string, any>();
jest.mock("monaco-editor/esm/vs/editor/editor.api", () => {
  class Range {
    constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {}
  }
  const register = (key: string) => (_id: string, provider: unknown) => { providers[key] = provider; };
  return {
    Range,
    Uri: { from: ({ scheme, path }: any) => ({ scheme, path, toString: () => `${scheme}:${path}` }) },
    editor: { registerEditorOpener: () => undefined, getModel: (uri: any) => models.get(uri.toString()) },
    languages: {
      CompletionItemKind: { Keyword: 1, Function: 2, Constant: 3, Variable: 4, Field: 5, Snippet: 6 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      DocumentHighlightKind: { Read: 1, Write: 2 },
      registerCompletionItemProvider: register("completion"),
      registerHoverProvider: register("hover"),
      registerSignatureHelpProvider: register("signature"),
      registerDefinitionProvider: register("definition"),
      registerReferenceProvider: register("references"),
      registerRenameProvider: register("rename"),
      registerDocumentHighlightProvider: register("highlight"),
      registerLinkProvider: register("links"),
    },
  };
});

import { nssEditorApi } from "@apps/forge/nwscript-language/NSSEditorApi";
import { registerNssIntelliSense } from "@apps/forge/nwscript-language/nssIntelliSense";
import { registerNssNavigation } from "@apps/forge/nwscript-language/nssNavigation";

function makeModel(name: string, text: string): any {
  const uri = { scheme: "inmemory", path: `/${name}.nss`, toString: () => `inmemory:/${name}.nss` };
  const lines = () => text.split("\n");
  const wordAt = (p: any, whole: boolean) => {
    const line = lines()[p.lineNumber - 1];
    let start = p.column - 1;
    while (start > 0 && /\w/.test(line[start - 1])) start--;
    let end = p.column - 1;
    while (whole && end < line.length && /\w/.test(line[end])) end++;
    return { word: line.slice(start, end), startColumn: start + 1, endColumn: end + 1 };
  };
  const model = {
    uri,
    getValue: () => text,
    setValue: (next: string) => { text = next; },
    getVersionId: () => 1,
    getLineCount: () => lines().length,
    getLineContent: (n: number) => lines()[n - 1],
    getOffsetAt: (p: any) => lines().slice(0, p.lineNumber - 1).reduce((sum, line) => sum + line.length + 1, 0) + p.column - 1,
    getPositionAt: (o: number) => {
      const before = text.slice(0, o).split("\n");
      return { lineNumber: before.length, column: before[before.length - 1].length + 1 };
    },
    getWordAtPosition: (p: any) => { const w = wordAt(p, true); return w.word ? w : null; },
    getWordUntilPosition: (p: any) => wordAt(p, false),
  };
  models.set(uri.toString(), model);
  return model;
}

let project: Map<string, string>;
let game: Map<string, string>;
let tabs: any[];
let failWrites: Set<string>;
let asked: string[][];
let undoClosed: (() => Promise<string[]>) | undefined;

const host: any = {
  getEngineTypes: () => [{ name: "effect", index: 0 }],
  findTabForModel: (model: any) => tabs.find((tab) => tab.model === model),
  listNssTabs: () => tabs,
  listProjectNss: async () => [...project].map(([resref, text]) => ({ path: `${resref}.nss`, resref, text })),
  openNss: () => undefined,
  getNwscriptBuffer: () => undefined,
  writeProjectFile: async (path: string, text: string) => {
    if (failWrites.has(path)) return false;
    project.set(path.replace(".nss", ""), text);
    return true;
  },
  resolveIncludes: async (text: string) => {
    const found = [...text.matchAll(/#include "(\w+)"/g)].map((m) => m[1]);
    return new Map(found.map((name) => [name, project.get(name) ?? game.get(name) ?? ""]));
  },
  confirmRenameInFiles: async (paths: string[]) => { asked.push(paths); return true; },
  renamedInFiles: (_paths: string[], undo: any) => { undoClosed = undo; },
};

/** Open a script; "|" marks the caret. */
async function open(name: string, marked: string) {
  const caret = marked.indexOf("|");
  const text = marked.replace("|", "");
  const model = makeModel(name, text);
  tabs.push({ model, code: text, file: { resref: name, ext: "nss", path: `${name}.nss` }, editor: { getModel: () => model }, resolvedIncludes: await host.resolveIncludes(text) });
  return { model, at: model.getPositionAt(caret) };
}

function apply(edits: any[]): void {
  const byModel = new Map<any, any[]>();
  for (const edit of edits) {
    const model = models.get(edit.resource.toString());
    byModel.set(model, [...(byModel.get(model) ?? []), edit.textEdit]);
  }
  byModel.forEach((list, model) => {
    const spans = list.map((e) => ({
      start: model.getOffsetAt({ lineNumber: e.range.startLineNumber, column: e.range.startColumn }),
      end: model.getOffsetAt({ lineNumber: e.range.endLineNumber, column: e.range.endColumn }),
      text: e.text,
    })).sort((a, b) => b.start - a.start);
    let text = model.getValue();
    for (const span of spans) text = text.slice(0, span.start) + span.text + text.slice(span.end);
    model.setValue(text);
  });
}

async function rename(name: string, marked: string, to: string) {
  const { model, at } = await open(name, marked);
  const where = await providers.rename.resolveRenameLocation(model, at);
  if (where.rejectReason) return { reason: where.rejectReason as string, text: model.getValue() as string };
  const result = await providers.rename.provideRenameEdits(model, at, to);
  if (!result.rejectReason) apply(result.edits);
  return { reason: result.rejectReason as string | undefined, text: model.getValue() as string };
}

beforeEach(() => {
  project = new Map();
  game = new Map();
  tabs = [];
  failWrites = new Set();
  asked = [];
  undoClosed = undefined;
  models.clear();
  nssEditorApi.setEngineSource("// Get the first PC\nobject GetFirstPC();\nvector GetPosition(object oTarget);\nint TRUE = 1;\n");
  registerNssIntelliSense(host);
  registerNssNavigation(host);
});

describe("completion", () => {
  const labels = async (marked: string) => {
    const { model, at } = await open("a", marked);
    const { suggestions } = providers.completion.provideCompletionItems(model, at);
    return { suggestions, names: suggestions.map((s: any) => s.label.label ?? s.label), at };
  };

  test("suggestions replace the word being typed, on its own line", async () => {
    const { suggestions, at } = await labels("void main()\n{\n    GetFi|\n}\n");
    const item = suggestions.find((s: any) => s.label.label === "GetFirstPC");
    expect(item.range).toEqual({ startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 10 });
    expect(suggestions.every((s: any) => s.range.startLineNumber === at.lineNumber)).toBe(true);
  });

  test("offers the function's own parameters and variables, but not another's or a later one", async () => {
    const { names } = await labels("void F(int nOther) { int nHidden; }\nvoid main(int nParam)\n{\n    int a = Max(1, 2), nSecond;\n    { int nInner; }\n    n|\n    int nLater;\n}\n");
    expect(names).toEqual(expect.arrayContaining(["nParam", "a", "nSecond"]));
    for (const hidden of ["nOther", "nHidden", "nInner", "nLater"]) expect(names).not.toContain(hidden);
  });

  test("offers them in a function that isn't closed yet", async () => {
    expect((await labels("void main()\n{\n    int nCount;\n    nC|")).names).toContain("nCount");
  });

  test("after a dot, only the members", async () => {
    expect((await labels("struct Pair { int a, b; vector v; };\nvoid main()\n{\n    struct Pair p;\n    p.|\n}\n")).names).toEqual(["a", "b", "v"]);
    expect((await labels("struct Pair { int a; vector v; };\nvoid main()\n{\n    struct Pair p;\n    p.v.|\n}\n")).names).toEqual(["x", "y", "z"]);
    expect((await labels("void main()\n{\n    float f = GetPosition(GetFirstPC()).|\n}\n")).names).toEqual([]);
    expect((await labels("void main()\n{\n    float f = GetPosition(oPC).|\n}\n")).names).toEqual(["x", "y", "z"]);
    expect((await labels("void main()\n{\n    float f = 1.|\n}\n")).names).toEqual([]);
  });

  test("#inc doesn't get a second #", async () => {
    const { suggestions } = await labels("// x\n#inc|\n");
    expect(suggestions.find((s: any) => s.label === "include")).toMatchObject({ filterText: "#include", range: { startLineNumber: 2, startColumn: 1 } });
  });
});

test("hovering a variable shows its type", async () => {
  const { model, at } = await open("a", "void main()\n{\n    struct Pair p, q;\n    F(|q);\n}\n");
  expect(providers.hover.provideHover(model, at).contents[0].value).toContain("struct Pair q");
  const text = await open("b", "void main()\n{\n    int nCount;\n    F(\"|nCount\");\n}\n");
  expect(providers.hover.provideHover(text.model, text.at)).toBeUndefined();
});

describe("rename a variable", () => {
  test.each([
    ["from return", "int F()\n{\n    int nCount = 1;\n    if (TRUE) nCount = 2;\n    else nCount = 3;\n    return |nCount;\n}\n"],
    ["from its declaration", "int F()\n{\n    int |nCount = 1;\n    if (TRUE) nCount = 2;\n    else nCount = 3;\n    return nCount;\n}\n"],
    ["from the end of a use", "int F()\n{\n    int nCount = 1;\n    if (TRUE) nCount = 2;\n    else nCount| = 3;\n    return nCount;\n}\n"],
  ])("changes every use, %s", async (_name, source) => {
    const { reason, text } = await rename("a", source, "nTotal");
    expect(reason).toBeUndefined();
    expect(text).toBe(source.replace("|", "").replace(/nCount/g, "nTotal"));
  });

  test("the second of two declared together", async () => {
    expect((await rename("a", "void main()\n{\n    int a = Max(1, 2), nCount;\n    |nCount = a;\n}\n", "n")).text)
      .toBe("void main()\n{\n    int a = Max(1, 2), n;\n    n = a;\n}\n");
  });

  test("leaves struct members and other blocks' variables of that name", async () => {
    expect((await rename("a", "struct S { int nCount; };\nvoid main()\n{\n    struct S s;\n    int |nCount = 1;\n    { int nCount = 5; nCount++; }\n    s.nCount = nCount;\n}\n", "n")).text)
      .toBe("struct S { int nCount; };\nvoid main()\n{\n    struct S s;\n    int n = 1;\n    { int nCount = 5; nCount++; }\n    s.nCount = n;\n}\n");
  });

  test.each([["b", "already"], ["if", "word of the NWScript"], ["effect", "word of the NWScript"], ["GetFirstPC", "already"], ["2x", "valid"]])(
    "won't call it %s", async (to, why) => {
      const { reason } = await rename("a", "void main()\n{\n    int b = 1;\n    int |c = 2;\n    b = c;\n}\n", to);
      expect(reason).toContain(why);
    });

  test("a name used only in a separate block is free", async () => {
    expect((await rename("a", "void main()\n{\n    { int b; }\n    { int |c; }\n}\n", "b")).reason).toBeUndefined();
  });
});

describe("rename a function", () => {
  const LIB = "int Foo()\r\n{\r\n    return 1;\r\n}\r\n";

  test("changes closed files, keeping their line endings, and can take it back", async () => {
    project.set("lib", LIB);
    project.set("other", "#include \"lib\"\r\nvoid main() { int Bar; Foo(); }\r\n");
    project.set("unrelated", "int Foo() { return 2; }\n");
    const { reason, text } = await rename("a", "#include \"lib\"\nvoid main()\n{\n    |Foo();\n}\n", "Baz");
    expect(reason).toBeUndefined();
    expect(text).toContain("Baz();");
    expect(asked).toEqual([["lib.nss", "other.nss"]]);
    expect(project.get("lib")).toBe(LIB.replace("Foo", "Baz"));
    expect(project.get("other")).toContain("Baz(); }\r\n");
    expect(project.get("unrelated")).toContain("Foo");
    project.set("other", "edited since");
    expect(await undoClosed!()).toEqual(["other.nss"]);
    expect(project.get("lib")).toBe(LIB);
    expect(project.get("other")).toBe("edited since");
  });

  test("changes an open file with unsaved edits in its editor, not on disk", async () => {
    project.set("lib", LIB);
    const lib = await open("lib", "// unsaved line\nint Foo()\n{\n    return 1;\n}\n|");
    await rename("a", "#include \"lib\"\nvoid main()\n{\n    |Foo();\n}\n", "Baz");
    expect(lib.model.getValue()).toBe("// unsaved line\nint Baz()\n{\n    return 1;\n}\n");
    expect(project.get("lib")).toBe(LIB);
    expect(asked).toEqual([]);
  });

  test("one from a game script that isn't in the project can't be renamed", async () => {
    game.set("k_inc", LIB);
    const { reason, text } = await rename("a", "#include \"k_inc\"\nvoid main()\n{\n    |Foo();\n}\n", "Baz");
    expect(reason).toContain("k_inc.nss");
    expect(text).toContain("Foo();");
  });

  test("a file that can't be saved puts the others back", async () => {
    project.set("lib", LIB);
    project.set("other", "#include \"lib\"\nvoid main() { Foo(); }\n");
    failWrites.add("other.nss");
    const { reason, text } = await rename("a", "#include \"lib\"\nvoid main()\n{\n    |Foo();\n}\n", "Baz");
    expect(reason).toContain("other.nss couldn't be saved");
    expect(project.get("lib")).toBe(LIB);
    expect(text).toContain("Foo();");
  });

  test("a name taken in another file is refused", async () => {
    project.set("lib", LIB);
    project.set("other", "#include \"lib\"\nvoid main() { int Baz = 1; Foo(); }\n");
    expect((await rename("a", "#include \"lib\"\nvoid main()\n{\n    |Foo();\n}\n", "Baz")).reason).toContain("other.nss has a variable");
  });
});
