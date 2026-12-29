import { beforeAll, describe, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { LIPObject } from "@core/resource/LIPObject";
import { SSFObject } from "@core/resource/SSFObject";
import { TLKObject } from "@core/resource/TLKObject";
import { TLKString } from "@core/resource/TLKString";
import { TwoDAObject } from "@core/resource/TwoDAObject";

/**
 * Open a file, change one thing, save it, read it back: nothing else in the
 * file may differ, whether or not its editor knows the field. Undo gives the
 * unedited file back.
 */

let editors: Editors;
beforeAll(() => { editors = loadEditors(); }, 180000);

type Fields = Record<string, any>;
const { BYTE, WORD, INT, DWORD, FLOAT, CEXOSTRING, RESREF, CEXOLOCSTRING, LIST, STRUCT } = GFFDataType;

/** `{ Label: [type, value] }` as a struct; a list's value is `[struct type, fields]` for each entry. */
const struct = (type: number, fields: Fields): GFFStruct => {
  const made = new GFFStruct(type);
  Object.entries(fields).forEach(([label, [kind, value]]) => {
    if (kind === LIST) made.addList(label, value.map(([id, child]: [number, Fields]) => struct(id, child)));
    else if (kind === STRUCT) made.addStruct(label, struct(value[0], value[1]));
    else made.addField(new (editors.KotOR as any).GFFField(kind, label, value));
  });
  return made;
};

const gffFile = (type: string, fields: Fields): Uint8Array => {
  const gff = new GFFObject();
  gff.FileType = type;
  gff.RootNode = struct(-1, fields);
  return gff.getExportBuffer();
};

const talk = (id: number) => new CExoLocString(id);

/** Every value in a GFF by its path, with its type, so two files can be compared field by field. */
const flat = (bytes: Uint8Array): Record<string, string> => {
  const found: Record<string, string> = {};
  const walk = (from: GFFStruct, path: string) => {
    found[`${path}#`] = String(from.type >>> 0);
    from.fields.forEach((field) => {
      const at = `${path}/${field.label}`;
      if (field.type === LIST || field.type === STRUCT) {
        found[`${at}[]`] = String(field.childStructs.length);
        field.childStructs.forEach((child, i) => walk(child, `${at}[${i}]`));
        return;
      }
      const value = field.cexoLocString
        ? [field.cexoLocString.getRESREF(), ...field.cexoLocString.getStrings().map((text) => text.str)].join("|")
        : JSON.stringify(field.vector ?? field.orientation ?? field.getValue());
      found[at] = `${GFFDataType[field.type]} ${value}`;
    });
  };
  walk(new GFFObject(bytes).RootNode, "");
  return found;
};

const changes = (before: Uint8Array, after: Uint8Array): Record<string, [string, string]> => {
  const [a, b] = [flat(before), flat(after)];
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => a[key] !== b[key])
    .map((key) => [key, [a[key], b[key]]]));
};

/** What modders' tools and the games put in files that these editors don't show. */
const unknown: Fields = { SomebodysField: [INT, 42], Notes: [CEXOSTRING, "kept"], Extra: [STRUCT, [7, { Deep: [BYTE, 3] }]] };
const item = (name: string, extra: Fields = {}): Fields => ({ InventoryRes: [RESREF, name], Repos_PosX: [WORD, 3], Repos_Posy: [WORD, 2], ...extra });

interface Blueprint { tab: keyof Editors["tabs"]; ext: string; object: string; fields: Fields; edit: (object: any) => void; changed: Record<string, [string, string]> }

const blueprints: Blueprint[] = [
  { tab: "TabUTCEditorState", ext: "utc", object: "creature",
    fields: {
      Tag: [CEXOSTRING, "guard"], FirstName: [CEXOLOCSTRING, talk(31)], LastName: [CEXOLOCSTRING, talk(-1)], Str: [BYTE, 0], TextureVar: [BYTE, 0], WalkRate: [INT, 0],
      ClassList: [LIST, [[2, { Class: [INT, 0], ClassLevel: [WORD, 4] }]]],
      Equip_ItemList: [LIST, [[16, { EquippedRes: [RESREF, "g_w_blstr"], Dropable: [BYTE, 1] }], [2, { EquippedRes: [RESREF, "g_a_class4"] }]]],
      ItemList: [LIST, [[0, item("g_i_medpac", { Dropable: [BYTE, 1] })], [1, item("g_i_belt")]]],
    },
    edit: (creature) => { creature.tag = "captain"; }, changed: { "/Tag": ['CEXOSTRING "guard"', 'CEXOSTRING "captain"'] } },
  { tab: "TabUTDEditorState", ext: "utd", object: "door",
    fields: { Tag: [CEXOSTRING, "door"], LocName: [CEXOLOCSTRING, talk(12)], OpenLockDC: [BYTE, 20], NotBlastable: [BYTE, 1], OpenLockDiff: [BYTE, 2] },
    edit: (door) => { door.tag = "gate"; }, changed: { "/Tag": ['CEXOSTRING "door"', 'CEXOSTRING "gate"'] } },
  { tab: "TabUTEEditorState", ext: "ute", object: "encounter",
    fields: { Tag: [CEXOSTRING, "enc"], CreatureList: [LIST, [[0, { ResRef: [RESREF, "c_kath"], Appearance: [INT, 6], CR: [FLOAT, 1], GuaranteedCount: [INT, 2] }]]] },
    edit: (encounter) => { encounter.tag = "pack"; }, changed: { "/Tag": ['CEXOSTRING "enc"', 'CEXOSTRING "pack"'] } },
  { tab: "TabUTIEditorState", ext: "uti", object: "item",
    fields: { Tag: [CEXOSTRING, "ring"], LocalizedName: [CEXOLOCSTRING, talk(8)], BaseItem: [INT, 5], Cost: [DWORD, 90000], ModelPart1: [BYTE, 3], PropertiesList: [LIST, [[0, { PropertyName: [WORD, 1], Subtype: [WORD, 0], UpgradeType: [BYTE, 4] }]]] },
    edit: (thing) => { thing.tag = "belt"; }, changed: { "/Tag": ['CEXOSTRING "ring"', 'CEXOSTRING "belt"'] } },
  { tab: "TabUTMEditorState", ext: "utm", object: "store",
    fields: { Tag: [CEXOSTRING, "shop"], LocName: [CEXOLOCSTRING, talk(5)], MarkUp: [INT, 100], ItemList: [LIST, [[0, item("g_i_medpac", { Infinite: [BYTE, 1] })], [1, item("g_i_belt")]]] },
    edit: (store) => { store.tag = "stall"; }, changed: { "/Tag": ['CEXOSTRING "shop"', 'CEXOSTRING "stall"'] } },
  { tab: "TabUTPEditorState", ext: "utp", object: "placeable",
    fields: { Tag: [CEXOSTRING, "crate"], LocName: [CEXOLOCSTRING, talk(9)], HasInventory: [BYTE, 1], NotBlastable: [BYTE, 1], ItemList: [LIST, [[0, item("g_i_medpac")]]] },
    edit: (placeable) => { placeable.tag = "box"; }, changed: { "/Tag": ['CEXOSTRING "crate"', 'CEXOSTRING "box"'] } },
  { tab: "TabUTSEditorState", ext: "uts", object: "sound",
    fields: { Tag: [CEXOSTRING, "hum"], Volume: [BYTE, 90], Times: [BYTE, 3], VolumeVrtn: [BYTE, 5], Sounds: [LIST, [[0, { Sound: [RESREF, "as_hum"] }]]] },
    edit: (sound) => { sound.tag = "buzz"; }, changed: { "/Tag": ['CEXOSTRING "hum"', 'CEXOSTRING "buzz"'] } },
  { tab: "TabUTTEditorState", ext: "utt", object: "trigger",
    fields: { Tag: [CEXOSTRING, "trap"], LinkedTo: [CEXOSTRING, "wp_there"], LinkedToFlags: [BYTE, 2], PartyRequired: [BYTE, 1] },
    edit: (trigger) => { trigger.tag = "exit"; }, changed: { "/Tag": ['CEXOSTRING "trap"', 'CEXOSTRING "exit"'] } },
  { tab: "TabUTWEditorState", ext: "utw", object: "waypoint",
    fields: { Tag: [CEXOSTRING, "wp_1"], LocalizedName: [CEXOLOCSTRING, talk(3)], LinkedTo: [CEXOSTRING, "x"] },
    edit: (waypoint) => { waypoint.tag = "wp_2"; }, changed: { "/Tag": ['CEXOSTRING "wp_1"', 'CEXOSTRING "wp_2"'] } },
];

describe("a blueprint keeps all that wasn't edited", () => {
  test.each(blueprints)("$ext", async ({ tab: name, ext, object, fields, edit, changed }) => {
    const before = gffFile(`${ext.toUpperCase()} `, { TemplateResRef: [RESREF, "thing"], ...fields, ...unknown });
    const tab = await openEditor(editors, name, "thing", ext, before);
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual({});

    edit(tab[object]);
    tab.updateFile();
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual(changed);
    // Saving again must not drift.
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual(changed);

    tab.undo();
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual({});
    tab.redo();
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual(changed);
  });

  test("a removed item takes only its own entry with it", async () => {
    const { tab: name, fields } = blueprints[0];
    const before = gffFile("UTC ", { TemplateResRef: [RESREF, "thing"], ...fields });
    const tab = await openEditor(editors, name, "thing", "utc", before);
    tab.creature.itemList.splice(0, 1);
    tab.updateFile();
    const after = flat(await tab.getExportBuffer("thing", "utc"));
    expect(after["/ItemList[]"]).toBe("1");
    expect(after["/ItemList[0]/InventoryRes"]).toBe('RESREF "g_i_belt"');
    expect(after["/ItemList[0]/Dropable"]).toBeUndefined();
    expect(after["/Equip_ItemList[0]/Dropable"]).toBe("BYTE 1");
  });

  test("a creature whose class has no force powers opens", async () => {
    const before = gffFile("UTC ", { TemplateResRef: [RESREF, "thing"], ClassList: [LIST, [[2, { Class: [INT, 7] }]]] });
    const tab = await openEditor(editors, "TabUTCEditorState", "thing", "utc", before);
    expect(changes(before, await tab.getExportBuffer("thing", "utc"))).toEqual({});
  });
});

describe("a dialogue keeps all that wasn't edited", () => {
  const line = (text: number, extra: Fields = {}): Fields => ({ Text: [CEXOLOCSTRING, talk(text)], Speaker: [CEXOSTRING, ""], Delay: [DWORD, 0xffffffff], SoundExists: [BYTE, 0], CameraAngle: [DWORD, 2], ...extra });
  const link = (index: number, extra: Fields = {}): Fields => ({ Index: [DWORD, index], Active: [RESREF, ""], ...extra });
  const dlg = () => gffFile("DLG ", {
    NumWords: [DWORD, 12], NextNodeID: [INT, 9], ...unknown,
    EntryList: [LIST, [
      [0, line(100, { NodeID: [INT, 1], RepliesList: [LIST, [[0, link(0, { IsChild: [BYTE, 0], Kept: [INT, 1] })], [1, link(1)]]] })],
      [1, line(101, { NodeID: [INT, 2], RepliesList: [LIST, []] })],
    ]],
    ReplyList: [LIST, [[0, line(200, { EntriesList: [LIST, [[0, link(1)]]] })], [1, line(201, { EntriesList: [LIST, []] })]]],
    StartingList: [LIST, [[0, link(0, { Active: [RESREF, "c_first"] })]]],
  });

  test("changing one line's speaker", async () => {
    const before = dlg();
    const tab = await openEditor(editors, "TabDLGEditorState", "talk", "dlg", before);
    expect(changes(before, await tab.getExportBuffer("talk", "dlg"))).toEqual({});
    tab.captureUndoSnapshot();
    tab.dlg.entries[0].speaker = "carth";
    const changed = { "/EntryList[0]/Speaker": ['CEXOSTRING ""', 'CEXOSTRING "carth"'] };
    expect(changes(before, await tab.getExportBuffer("talk", "dlg"))).toEqual(changed);
    tab.undo();
    expect(changes(before, await tab.getExportBuffer("talk", "dlg"))).toEqual({});
  });

  test("deleting a line renumbers links to the ones after it and leaves the rest", async () => {
    const before = dlg();
    const tab = await openEditor(editors, "TabDLGEditorState", "talk", "dlg", before);
    tab.dlg.deleteNode(tab.dlg.replies[0].id);
    const after = flat(await tab.getExportBuffer("talk", "dlg"));
    expect(after["/ReplyList[]"]).toBe("1");
    expect(after["/ReplyList[0]/Text"]).toBe("CEXOLOCSTRING 201");
    expect(after["/EntryList[0]/RepliesList[]"]).toBe("1");
    expect(after["/EntryList[0]/RepliesList[0]/Index"]).toBe("DWORD 0");
    expect(after["/EntryList[1]/NodeID"]).toBe("INT 2");
  });
});

describe("a journal keeps all that wasn't edited", () => {
  const jrl = () => gffFile("JRL ", { Categories: [LIST, [
    [0, { Tag: [CEXOSTRING, "k_one"], Name: [CEXOLOCSTRING, talk(300)], Priority: [DWORD, 1], PlotIndex: [INT, 4], PlanetID: [INT, 2], XP: [DWORD, 50],
      EntryList: [LIST, [[0, { ID: [DWORD, 10], Text: [CEXOLOCSTRING, talk(301)], End: [WORD, 0], XP_Percentage: [FLOAT, 0.5] }]]] }],
    [1, { Tag: [CEXOSTRING, "k_two"], Name: [CEXOLOCSTRING, talk(302)], Priority: [DWORD, 1], EntryList: [LIST, []] }],
  ]] });

  test("changing one plot's tag, and undoing it", async () => {
    const before = jrl();
    const tab = await openEditor(editors, "TabJRLEditorState", "global", "jrl", before);
    tab.categories[1].tag = "k_three";
    tab.updateFile();
    expect(changes(before, await tab.getExportBuffer("global", "jrl"))).toEqual({ "/Categories[1]/Tag": ['CEXOSTRING "k_two"', 'CEXOSTRING "k_three"'] });
    tab.undo();
    expect(changes(before, await tab.getExportBuffer("global", "jrl"))).toEqual({});
  });

  test("removing the first plot leaves the second as it was", async () => {
    const tab = await openEditor(editors, "TabJRLEditorState", "global", "jrl", jrl());
    tab.removeCategory(0);
    const after = flat(await tab.getExportBuffer("global", "jrl"));
    expect(after["/Categories[0]/Name"]).toBe("CEXOLOCSTRING 302");
    expect(after["/Categories[0]/PlotIndex"]).toBeUndefined();
  });
});

describe("the other GFF editors", () => {
  test.each([
    ["TabAREEditorState", "are", { Tag: [CEXOSTRING, "area"], Rooms: [LIST, [[0, { RoomName: [CEXOSTRING, "a"], Odd: [INT, 1] }]]] }],
    ["TabIFOEditorState", "ifo", { Mod_Tag: [CEXOSTRING, "MODULE"], Mod_Entry_Area: [RESREF, "area"] }],
    ["TabGFFEditorState", "fac", { FactionList: [LIST, [[0, { FactionName: [CEXOSTRING, "PC"] }]]] }],
    ["TabGUIEditorState", "gui", { TAG: [CEXOSTRING, "menu"], CONTROLS: [LIST, []] }],
  ] as [keyof Editors["tabs"], string, Fields][])("%s writes back what it read", async (name, ext, fields) => {
    const before = gffFile(`${ext.toUpperCase()} `, { ...fields, ...unknown });
    const tab = await openEditor(editors, name, "thing", ext, before);
    tab.updateFile?.();
    expect(changes(before, await tab.getExportBuffer("thing", ext))).toEqual({});
  });
});

describe("the module editor", () => {
  const camera = { CameraID: [INT, 1], FieldOfView: [FLOAT, 45], Height: [FLOAT, 1.5], Orientation: [GFFDataType.ORIENTATION, { x: 0, y: 0, z: -0.5, w: 0.25 }], Pitch: [FLOAT, 80] };
  const creature = (name: string, x: number, extra: Fields = {}): Fields => ({ TemplateResRef: [RESREF, name], XPosition: [FLOAT, x], YPosition: [FLOAT, 0], ZPosition: [FLOAT, 0], XOrientation: [FLOAT, 0], YOrientation: [FLOAT, 1], ...extra });
  const git = () => gffFile("GIT ", {
    AreaProperties: [STRUCT, [100, { MusicDay: [INT, 4], Odd: [INT, 9] }]], CurrentWeather: [BYTE, 2], ...unknown,
    CameraList: [LIST, [[14, camera as Fields]]],
    "Creature List": [LIST, [[4, creature("n_guard", 1, { Mine: [INT, 1] })], [4, creature("n_guard", 2, { Mine: [INT, 2] })]]],
    WaypointList: [LIST, [[5, { TemplateResRef: [RESREF, "wp"], Tag: [CEXOSTRING, "wp_1"], Appearance: [BYTE, 1] }]]],
  });
  const are = () => gffFile("ARE ", { Tag: [CEXOSTRING, "area"], Rooms: [LIST, [[0, { RoomName: [CEXOSTRING, "m01_a"], EnvAudio: [INT, 1], Odd: [INT, 3] }]]], ...unknown });
  const open = async () => {
    const { ForgeArea } = require("@apps/forge/module-editor/ForgeArea");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const area = new ForgeArea(new editors.KotOR.GFFObject(git()), new editors.KotOR.GFFObject(are()));
    await area.load().finally(() => warn.mockRestore());
    return area;
  };

  test("moving one creature changes only where it stands", async () => {
    const area = await open();
    expect(changes(git(), area.exportToGIT().getExportBuffer())).toEqual({});
    expect(changes(are(), area.exportToARE().getExportBuffer())).toEqual({});
    area.creatures[1].position.x = 7;
    expect(changes(git(), area.exportToGIT().getExportBuffer())).toEqual({ "/Creature List[1]/XPosition": ["FLOAT 2", "FLOAT 7"] });
  });

  test("deleting the first of two alike leaves the second with its own fields", async () => {
    const area = await open();
    area.detachObject(area.creatures[0]);
    const after = flat(area.exportToGIT().getExportBuffer());
    expect(after["/Creature List[]"]).toBe("1");
    expect(after["/Creature List[0]/Mine"]).toBe("INT 2");
  });

  test("a copy keeps what its original held", async () => {
    const area = await open();
    const copy = area.creatures[0].instanceForSaving();
    copy.getFieldByLabel("TemplateResRef").setValue("n_other");
    expect(copy.getFieldByLabel("Mine").getValue()).toBe(1);
    expect(changes(git(), area.exportToGIT().getExportBuffer())).toEqual({});
  });

  test("module properties", () => {
    const { ForgeModule } = require("@apps/forge/module-editor/ForgeModule");
    const before = gffFile("IFO ", { Mod_Tag: [CEXOSTRING, "one"], Mod_DawnHour: [BYTE, 6], Mod_Area_list: [LIST, [[6, { Area_Name: [RESREF, "m01"] }]]], ...unknown });
    const mod = new ForgeModule(new editors.KotOR.GFFObject(before));
    expect(changes(before, mod.exportToIFO().getExportBuffer())).toEqual({});
    mod.tag = "two";
    expect(changes(before, mod.exportToIFO().getExportBuffer())).toEqual({ "/Mod_Tag": ['CEXOSTRING "one"', 'CEXOSTRING "two"'] });
  });
});

describe("files that aren't GFF", () => {
  const text = (value: string) => new TextEncoder().encode(value);
  const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

  test("a sound set keeps the slots the game has no name for", async () => {
    const made = new SSFObject(new Uint8Array(0));
    made.sound_refs = Array.from({ length: 40 }, (_, i) => 1000 + i);
    const before = made.toExportBuffer().slice();
    const tab = await openEditor(editors, "TabSSFEditorState", "voice", "ssf", before);
    expect(await tab.getExportBuffer("voice", "ssf")).toEqual(before);
    tab.captureUndoSnapshot();
    tab.ssfObject.setStrRef(2, 7);
    const after = new SSFObject((await tab.getExportBuffer("voice", "ssf")).slice());
    expect(after.sound_refs).toEqual(made.sound_refs.map((ref, i) => (i === 2 ? 7 : ref)));
    tab.undo();
    expect(await tab.getExportBuffer("voice", "ssf")).toEqual(before);
  });

  test("a new sound set says where its slots start", () => {
    const bytes = new SSFObject(new Uint8Array(0)).toExportBuffer();
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true)).toBe(12);
  });

  test("a talk table", async () => {
    const made = new TLKObject();
    made.FileType = "TLK ";
    made.FileVersion = "V3.0";
    made.LanguageID = 0;
    ["one", "it\u2019s \u201Ctwo\u201D", "three"].forEach((value) => {
      made.AddTLKString(new TLKString(1, "", 0, 0, 0, value.length, 0, value));
    });
    const before = made.toExportBuffer();
    const tab = await openEditor(editors, "TabTLKEditorState", "dialog", "tlk", before);
    expect(await tab.getExportBuffer("dialog", "tlk")).toEqual(before);
    tab.captureEntryUndo(0);
    tab.updateString(0, { Value: "uno" });
    const after = new TLKObject();
    after.loadFromBuffer(await tab.getExportBuffer("dialog", "tlk"));
    expect(after.TLKStrings.map((entry) => entry.Value)).toEqual(["uno", "it\u2019s \u201Ctwo\u201D", "three"]);
    tab.undo();
    expect(await tab.getExportBuffer("dialog", "tlk")).toEqual(before);
  });

  test("changing a string's text leaves the flags of its empty sound alone", async () => {
    const made = new TLKObject();
    made.FileType = "TLK ";
    made.FileVersion = "V3.0";
    made.LanguageID = 0;
    made.AddTLKString(new TLKString(7, "", 0, 0, 0, 3, 0, "one"));
    const tab = await openEditor(editors, "TabTLKEditorState", "dialog", "tlk", made.toExportBuffer());
    const entry = () => tab.tlkObject.TLKStrings[0];
    tab.updateString(0, { Value: "uno" });
    expect(entry().flags).toBe(7);
    tab.updateString(0, { Value: "" });
    expect(entry().flags).toBe(6);
    tab.updateString(0, { SoundLength: TLKString.soundLengthFromSeconds(2.5) });
    expect(entry().getDisplaySoundLength()).toBe(2.5);
    tab.updateString(0, { SoundLength: 0 });
    expect(entry().flags).toBe(2);
  });

  test("lip sync", async () => {
    const made = new LIPObject(new Uint8Array(0));
    made.keyframes = [];
    made.duration = 2;
    [[0, 1], [0.5, 4], [1.5, 9]].forEach(([time, shape]) => made.addKeyFrame(time, shape));
    const before = made.toExportBuffer().slice();
    const tab = await openEditor(editors, "TabLIPEditorState", "line", "lip", before);
    expect((await tab.getExportBuffer("line", "lip")).slice()).toEqual(before);
    tab.lip.keyframes[1].shape = 5;
    const after = (await tab.getExportBuffer("line", "lip")).slice();
    expect([...after.keys()].filter((i) => after[i] !== before[i])).toHaveLength(1);
  });

  test("a 2DA", async () => {
    const made = "2DA V2.b\nname\tcost\t\0";
    const before = new Uint8Array([...text(made), 2, 0, 0, 0, ...text("0\t1\t"), 0, 0, 2, 0, 0, 0, 4, 0, 4, 0, 8, 0, ...text("abc\0" + "****".slice(4) + "xyz\0")]);
    const tab = await openEditor(editors, "TabTwoDAEditorState", "table", "2da", before);
    const after = await tab.getExportBuffer("table", "2da");
    expect(new TwoDAObject(after).rows).toEqual(new TwoDAObject(before).rows);
  });

  describe("text the games have no letters for", () => {
    const save = async (answer: string, value: string) => {
      const before = gffFile("UTI ", { TemplateResRef: [RESREF, "item"], Comment: [CEXOSTRING, "kept"] });
      const tab = await openEditor(editors, "TabGFFEditorState", "item", "uti", before);
      tab.gff.RootNode.getFieldByLabel("Comment").setValue(value);
      const writes: Uint8Array[] = [];
      tab.file.hasPlace = () => true;
      tab.file.writeBuffer = async (bytes: Uint8Array) => { writes.push(bytes); return true; };
      const { ForgeMessages } = require("@apps/forge/messages/ForgeMessages");
      const asked: string[] = [];
      ForgeMessages.attachHost();
      const stop = ForgeMessages.subscribe(() => {
        const question = ForgeMessages.getQuestion();
        if (question) { asked.push(question.message); question.answer(answer); }
      });
      const ok = await tab.save();
      stop();
      return { ok, asked, writes: writes.map((bytes) => new GFFObject(bytes).RootNode.getFieldByLabel("Comment").getValue()) };
    };

    test("is asked about, each character once", async () => {
      const { ok, asked, writes } = await save("cancel", "\u041f\u0440\u0438\u0432\u0435\u0442 \u0440 \u{1F600} caf\u00e9");
      expect([ok, writes]).toEqual([false, []]);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain("\u041f \u0440 \u0438 \u0432 \u0435 \u0442 \u{1F600}");
      expect(asked[0]).not.toContain("\u00e9");
    });

    test("is saved when that is fine", async () => {
      expect(await save("ok", "\u0416!")).toMatchObject({ ok: true, writes: ["?!"] });
    });

    test("other text is saved without asking", async () => {
      expect(await save("cancel", "caf\u00e9 \u201cok\u201d")).toEqual({ ok: true, asked: [], writes: ["caf\u00e9 \u201cok\u201d"] });
    });
  });

  describe("the interface editor", () => {
    const control = (tag: string, parent: string, id: number): [number, Fields] =>
      [0, { CONTROLTYPE: [INT, 4], ID: [INT, id], TAG: [CEXOSTRING, tag], Obj_Parent: [CEXOSTRING, parent] }];
    const layoutFile = () => gffFile("GUI ", {
      CONTROLTYPE: [INT, 2], TAG: [CEXOSTRING, "ROOT"],
      CONTROLS: [LIST, [control("BTN", "ROOT", 1), control("BTN_A", "ROOT", 2), control("IN_BTN", "BTN", 3), control("IN_A", "BTN_A", 4)]],
    });
    const rename = async (path: string, names: string[]) => {
      const tab = await openEditor(editors, "TabGUIEditorState", "menu", "gui", layoutFile());
      tab.selectPath(path);
      names.forEach((name) => tab.setSelectedScalar("TAG", CEXOSTRING, name, "tag"));
      return tab.gff.RootNode.getFieldByLabel("CONTROLS").getChildStructs()
        .map((child: GFFStruct) => [child.getFieldByLabel("TAG").getValue(), child.getFieldByLabel("Obj_Parent").getValue()]);
    };

    test("typing past another control's name doesn't take its children", async () => {
      expect(await rename("controls/1", ["BTN_", "BTN", "BTN_", "BTN_C"])).toEqual([
        ["BTN", "ROOT"], ["BTN_C", "ROOT"], ["IN_BTN", "BTN"], ["IN_A", "BTN_C"],
      ]);
    });

    test("nor does clearing the name first", async () => {
      expect(await rename("controls/1", ["", "N"])).toEqual([["BTN", "ROOT"], ["N", "ROOT"], ["IN_BTN", "BTN"], ["IN_A", "N"]]);
    });
  });

  describe("copying and moving controls", () => {
    const at = (left: number, top: number): Fields[string] => [STRUCT, [0, { LEFT: [INT, left], TOP: [INT, top], WIDTH: [INT, 40], HEIGHT: [INT, 20] }]];
    const moveTo = (up: number, down: number): Fields[string] => [STRUCT, [0, { UP: [INT, up], DOWN: [INT, down] }]];
    const made = () => gffFile("GUI ", {
      CONTROLTYPE: [INT, 2], TAG: [CEXOSTRING, "ROOT"],
      CONTROLS: [LIST, [
        [0, { CONTROLTYPE: [INT, 11], ID: [INT, 1], TAG: [CEXOSTRING, "LB_1"], Obj_Parent: [CEXOSTRING, "ROOT"], Obj_ParentID: [INT, -1], EXTENT: at(10, 20),
          PROTOITEM: [STRUCT, [0, { Obj_Parent: [CEXOSTRING, "LB_1"], Obj_ParentID: [INT, 1] }]] }],
        [0, { CONTROLTYPE: [INT, 6], ID: [INT, 2], TAG: [CEXOSTRING, "BTN"], Obj_Parent: [CEXOSTRING, "LB_1"], Obj_ParentID: [INT, 1], EXTENT: at(15, 25), MOVETO: moveTo(1, 3) }],
        [0, { CONTROLTYPE: [INT, 6], ID: [INT, 3], TAG: [CEXOSTRING, "OTHER"], Obj_Parent: [CEXOSTRING, "ROOT"], Obj_ParentID: [INT, -1], EXTENT: at(90, 90) }],
      ]],
    });
    const open = () => openEditor(editors, "TabGUIEditorState", "menu", "gui", made());
    const controls = (tab: any): GFFStruct[] => tab.gff.RootNode.getFieldByLabel("CONTROLS").getChildStructs();
    const read = (of: GFFStruct, path: string): any =>
      path.split("/").reduce((from: any, label, i, all) => (i < all.length - 1 ? from.getFieldByLabel(label).getChildStructs()[0] : from.getFieldByLabel(label).getValue()), of);
    const rows = (tab: any, ...paths: string[]) => controls(tab).map((of) => paths.map((path) => read(of, path)));

    test("arrow keys move a control with what is under it, as one step", async () => {
      const tab = await open();
      tab.selectPath("controls/0");
      tab.nudgeSelected(1, 0);
      tab.nudgeSelected(0, -10);
      expect(rows(tab, "EXTENT/LEFT", "EXTENT/TOP")).toEqual([[11, 10], [16, 15], [90, 90]]);
      tab.undo();
      expect(changes(made(), await tab.getExportBuffer("menu", "gui"))).toEqual({});
    });

    test("a copy has its own names and IDs, and what names them follows", async () => {
      const tab = await open();
      tab.selectPath("controls/0");
      tab.copySelected();
      tab.paste();
      expect(rows(tab, "TAG", "ID", "Obj_Parent", "Obj_ParentID", "EXTENT/LEFT", "EXTENT/TOP").slice(3)).toEqual([
        ["LB_2", 4, "ROOT", -1, 20, 30], ["BTN2", 5, "LB_2", 4, 25, 35],
      ]);
      expect([read(controls(tab)[3], "PROTOITEM/Obj_Parent"), read(controls(tab)[3], "PROTOITEM/Obj_ParentID")]).toEqual(["LB_2", 4]);
      // One goes to a copied control, the other to one that wasn't copied.
      expect([read(controls(tab)[4], "MOVETO/UP"), read(controls(tab)[4], "MOVETO/DOWN")]).toEqual([4, 3]);
      tab.undo();
      expect(changes(made(), await tab.getExportBuffer("menu", "gui"))).toEqual({});
    });

    test("in another layout, IDs of controls that aren't there are dropped", async () => {
      const from = await open();
      from.selectPath("controls/1");
      from.copySelected();
      const tab = await openEditor(editors, "TabGUIEditorState", "menu2", "gui", gffFile("GUI ", { TAG: [CEXOSTRING, "PANEL"], ID: [INT, 0], CONTROLS: [LIST, []] }));
      tab.paste();
      expect(rows(tab, "TAG", "ID", "Obj_Parent", "Obj_ParentID", "EXTENT/LEFT", "MOVETO/UP", "MOVETO/DOWN")).toEqual([["BTN", 1, "PANEL", 0, 15, -1, -1]]);
    });

    test("duplicating leaves what was copied alone, and cutting takes the control away", async () => {
      const tab = await open();
      tab.selectPath("controls/2");
      tab.cutSelected();
      tab.selectPath("controls/1");
      tab.duplicateSelected();
      tab.paste();
      expect(rows(tab, "TAG").flat()).toEqual(["LB_1", "BTN", "BTN2", "OTHER"]);
    });
  });

  test("many strings changed at once in a talk table are one step", async () => {
    const table = new TLKObject();
    table.FileType = "TLK ";
    table.FileVersion = "V3.0";
    table.LanguageID = 0;
    ["a Jedi", "b", "Jedi c"].forEach((value) => table.AddTLKString(new TLKString(7, "", 0, 0, 0, value.length, 0, value)));
    const before = table.toExportBuffer();
    const tab = await openEditor(editors, "TabTLKEditorState", "dialog", "tlk", before);
    const values = () => tab.tlkObject.TLKStrings.map((entry: TLKString) => entry.Value);
    expect(tab.replaceText({ find: "jedi", replace: "Sith" })).toBe(2);
    tab.updateMany([{ index: 1, update: { Value: "B" } }], [{ Value: "d" }, { Value: "e" }]);
    expect(values()).toEqual(["a Sith", "B", "Sith c", "d", "e"]);
    const after = await tab.getExportBuffer("dialog", "tlk");

    tab.undo();
    expect(values()).toEqual(["a Sith", "b", "Sith c"]);
    tab.undo();
    expect(await tab.getExportBuffer("dialog", "tlk")).toEqual(before);
    tab.redo();
    tab.redo();
    expect(await tab.getExportBuffer("dialog", "tlk")).toEqual(after);
  });

  test("duplicating in the GFF editor leaves the clipboard alone", async () => {
    const tab = await openEditor(editors, "TabGFFEditorState", "item", "uti", gffFile("UTI ", { A: [INT, 1], B: [INT, 2] }));
    tab.copyPath("B");
    tab.duplicatePath("A");
    expect(await tab.pasteInto("")).toBe(true);
    expect(tab.gff.RootNode.getFields().map((field: any) => [field.getLabel(), field.getValue()])).toEqual([["A", 1], ["A2", 1], ["B", 2], ["B2", 2]]);
  });

  const layout = [
    "#MAXLAYOUT ASCII", "filedependancy m01.max", "beginlayout", "# rooms from the east wing", "   roomcount 2",
    "      m01_a 10.0 20.50 0.0", "      m01_b 1.0 2.0 3.0", "   trackcount 0", "   obstaclecount 0", "   doorhookcount 0", "donelayout", "",
  ].join("\r\n");

  test("a layout is saved as written", async () => {
    const tab = await openEditor(editors, "TabLYTEditorState", "m01", "lyt", text(layout));
    expect(read(await tab.getExportBuffer("m01", "lyt"))).toBe(layout);
  });

  test("moving a room changes only its line, also after typing", async () => {
    const tab = await openEditor(editors, "TabLYTEditorState", "m01", "lyt", text(layout));
    tab.setCode(layout.replace("east", "west"));
    // Saved at once, before the rooms on screen have caught up.
    expect(read(await tab.getExportBuffer("m01", "lyt"))).toBe(layout.replace("east", "west"));
    tab.syncLYTFromText();
    tab.roomEntries = tab.lyt.rooms.map((lytRoom: unknown, i: number) => tab.roomEntries[i] ?? { lytRoom });
    tab.updateRoomPosition(1, 4, 5, 6);
    expect(read(await tab.getExportBuffer("m01", "lyt"))).toBe(layout.replace("east", "west").replace("m01_b 1.0 2.0 3.0", "m01_b 4 5 6"));
  });
});
