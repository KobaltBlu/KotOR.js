import { beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";

/** Every edit marks its file unsaved, so closing the tab asks; looking and selecting don't. */

let editors: Editors;
let TabWOKEditorControlMode: typeof import("@apps/forge/states/tabs/TabWOKEditorState").TabWOKEditorControlMode;
beforeAll(() => {
  editors = loadEditors();
  ({ TabWOKEditorControlMode } = editors.tabs);
}, 180000);

const text = (value: string) => new TextEncoder().encode(value);
const layout = "beginlayout\r\n   roomcount 1\r\n      m01aa 1.5 2.25 0.0\r\n   trackcount 0\r\n   obstaclecount 0\r\n   doorhookcount 0\r\ndonelayout\r\n";

/** Handles like the viewport's: `change` for anything, `objectChange` for a move. */
const handles = () => {
  const { EditorTransformControls } = require("@apps/forge/controls/EditorTransformControls");
  return new EditorTransformControls({}, { addEventListener: () => undefined, removeEventListener: () => undefined });
};

describe("layout", () => {
  let tab: any;
  beforeEach(async () => {
    tab = await openEditor(editors, "TabLYTEditorState", "a", "lyt", text(layout));
    tab.file.unsaved_changes = false;
  });

  test("typing marks it unsaved and undo gives the text back", () => {
    tab.setCode(`${layout}# more`);
    expect(tab.file.unsaved_changes).toBe(true);
    tab.undo();
    expect(tab.code).toBe(layout);
  });

  test("the text editor reporting the same text is no edit", () => {
    tab.setCode(layout);
    expect(tab.file.unsaved_changes).toBe(false);
    expect(tab.canUndo).toBe(false);
  });

  test("selecting a room is no edit, moving it is", () => {
    const controls = handles();
    const model = new (editors.KotOR as any).Gpu.Node();
    model.position.set(1.5, 2.25, 0);
    tab.roomEntries[0].model = model;
    tab.ui3DRenderer.transformControls = controls;
    tab.attachTransformControlListeners(controls);

    tab.selectRoom(0);
    tab.selectRoom(-1);
    expect(tab.file.unsaved_changes).toBe(false);
    expect(tab.code).toBe(layout);

    tab.selectRoom(0);
    model.position.x = 4;
    controls.emit("objectChange");
    expect(tab.file.unsaved_changes).toBe(true);
    expect(tab.code).toContain("m01aa 4");
  });

  test("a load that was overtaken leaves no rooms behind", async () => {
    const { MDLLoader, TextureLoader, Gpu } = editors.KotOR as any;
    const preview = require("@apps/forge/helpers/utxPreview3D");
    const shows = preview.utxShouldShow3DPreview;
    preview.utxShouldShow3DPreview = () => true;
    const loads = jest.spyOn(MDLLoader.loader, "load").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {};
    });
    const queue = jest.spyOn(TextureLoader, "LoadQueue").mockImplementation(async () => undefined);
    const drawn = new Set<unknown>();
    tab.ui3DRenderer.selectable = { add: (model: unknown) => drawn.add(model), remove: (model: unknown) => drawn.delete(model) };
    tab.ui3DRenderer.createModel = async () => Object.assign(new Gpu.Node(), { dispose: () => undefined });
    tab.ui3DRenderer.fitCameraToScene = () => undefined;
    tab.refreshModelViewerLayers = () => undefined;
    try {
      await Promise.all([tab.loadRoomModels(), tab.loadRoomModels()]);
      expect(tab.roomEntries).toHaveLength(1);
      expect(drawn.size).toBe(1);
    } finally {
      preview.utxShouldShow3DPreview = shows;
      loads.mockRestore();
      queue.mockRestore();
    }
  });
});

/** An editor made without its file, for what doesn't need one read. */
const bare = (name: keyof Editors["tabs"], ext: string, own: object): any => {
  const Tab = editors.tabs[name] as any;
  const file = new editors.EditorFile({ resref: "a", ext } as any);
  const tab = new Tab({ editorFile: file });
  file.unsaved_changes = false;
  return Object.assign(tab, own);
};

describe("walkmesh", () => {
  let tab: any;
  beforeEach(() => {
    const { Gpu } = editors.KotOR as any;
    const point = () => new Gpu.Node().position;
    tab = bare("TabWOKEditorState", "wok", {
      wok: {
        faces: [{ walkIndex: 1 }],
        vertices: [point()],
        edges: new Map([[0, { transition: -1, line: { distance: () => 0 }, update: () => undefined }]]),
        renderRevision: 0,
        setFaceWalkIndex(face: number, index: number) { this.faces[face].walkIndex = index; },
        toExportBuffer: () => new Uint8Array(1),
      },
      getMouseNDC: () => ({ x: 0, y: 0 }),
      raycastWok: () => ({ faceIndex: 0 }),
      recomputeAllFaceNormalsAndCentroids: () => undefined,
    });
  });

  test("painting a face marks it unsaved, painting it the same doesn't", () => {
    tab.controlMode = TabWOKEditorControlMode.PAINT;
    tab.paintWalkIndex = 1;
    tab.onMouseDown({ button: 0 });
    tab.onMouseUp({});
    expect(tab.file.unsaved_changes).toBe(false);
    expect(tab.canUndo).toBe(false);

    tab.paintWalkIndex = 4;
    tab.onMouseDown({ button: 0 });
    expect(tab.wok.faces[0].walkIndex).toBe(4);
    expect(tab.file.unsaved_changes).toBe(true);
    expect(tab.undoStack).toHaveLength(1);
  });

  test("typing a transition is one undo step and marks it unsaved", () => {
    tab.setEdgeTransition(0, 1);
    tab.setEdgeTransition(0, 12);
    expect(tab.wok.edges.get(0).transition).toBe(12);
    expect(tab.file.unsaved_changes).toBe(true);
    expect(tab.undoStack).toHaveLength(1);
  });

  test("moving a vertex marks it unsaved", () => {
    tab.controlMode = TabWOKEditorControlMode.VERTEX;
    tab.buildVertexHelpers();
    tab.selectedVertexIndex = 0;
    tab.animate();
    expect(tab.file.unsaved_changes).toBe(false);
    tab.vertexHelpers[0].position.x = 3;
    tab.animate();
    expect(tab.wok.vertices[0].x).toBe(3);
    expect(tab.file.unsaved_changes).toBe(true);
  });

  test("vertex mode waits for the file", () => {
    tab.wok = undefined;
    tab.controlMode = TabWOKEditorControlMode.VERTEX;
    expect(() => tab.animate()).not.toThrow();
  });
});

describe("path", () => {
  const pointAt = (id: number, x: number) => new (editors.KotOR as any).PathPoint({ id, connections: [], first_connection: 0, num_connections: 0, vector: new (editors.KotOR as any).Gpu.Node().position.clone().set(x, 0, 0) });
  let tab: any;
  let points: any[];
  beforeEach(() => {
    points = [pointAt(0, 0), pointAt(1, 1), pointAt(2, 2)];
    tab = bare("TabPTHEditorState", "pth", { points, roomsLoaded: true });
    tab.updatePathVisualization();
    tab.ui3DRenderer.transformControls = handles();
    tab.bindTransformControlsHistory();
  });

  test("selecting a point is no edit, moving it is", () => {
    tab.selectPoint(1);
    tab.selectPoint(-1);
    expect(tab.file.unsaved_changes).toBe(false);
    expect(tab.canUndo).toBe(false);

    tab.selectPoint(1);
    tab.pointMeshes[1].position.x = 5;
    tab.ui3DRenderer.transformControls.emit("objectChange");
    expect(points[1].vector.x).toBe(5);
    expect(tab.file.unsaved_changes).toBe(true);
  });

  test("Delete in a text field leaves the point alone", () => {
    tab.selectPoint(1);
    tab.processEventListener("onKeyUp", [{ key: "Delete", target: { tagName: "INPUT" } }]);
    expect(tab.points).toHaveLength(3);
    tab.processEventListener("onKeyUp", [{ key: "Delete", target: { tagName: "BODY" } }]);
    expect(tab.points).toHaveLength(2);
  });

  test("deleting a point also drops links that only led to it", () => {
    points[0].connections.push(points[1]);
    tab.selectPoint(1);
    tab.deleteSelectedPoint();
    expect(points[0].connections).toHaveLength(0);
  });
});

describe("lipsync", () => {
  const open = async (times: number[]) => {
    const lip = new (editors.KotOR as any).LIPObject(new Uint8Array(0));
    lip.keyframes = [];
    times.forEach((time) => lip.addKeyFrame(time, 1));
    lip.duration = 2;
    const tab = await openEditor(editors, "TabLIPEditorState", "a", "lip", lip.toExportBuffer());
    tab.file.unsaved_changes = false;
    return tab;
  };

  test("fitting the length marks it unsaved", async () => {
    const tab = await open([0, 1]);
    tab.fitDurationToKeyFrames();
    expect(tab.lip.duration).toBe(1);
    expect(tab.file.unsaved_changes).toBe(true);
    tab.undo();
    expect(tab.lip.duration).toBe(2);
  });

  test("with no keyframes the length stays", async () => {
    const tab = await open([0]);
    tab.lip.keyframes = [];
    tab.fitDurationToKeyFrames();
    expect(tab.lip.duration).toBe(2);
    expect(tab.file.unsaved_changes).toBe(false);
  });
});

describe("GUI", () => {
  test("adding and removing a control mark it unsaved even without a preview", async () => {
    const { GFFObject, GFFStruct } = editors.KotOR as any;
    const gff = new GFFObject();
    gff.FileType = "GUI ";
    gff.RootNode = new GFFStruct(-1);
    const warned = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const tab = await openEditor(editors, "TabGUIEditorState", "a", "gui", gff.getExportBuffer());
    tab.file.unsaved_changes = false;
    tab.rebuildMenu = async () => { throw new Error("no preview"); };
    try {
      tab.selectPath(undefined);
      tab.addControl();
      expect(tab.file.unsaved_changes).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(tab.selectedPath).toBe("controls/0");

      tab.file.unsaved_changes = false;
      tab.removeSelectedControl();
      expect(tab.file.unsaved_changes).toBe(true);
    } finally {
      warned.mockRestore();
    }
  });
});

describe("GFF field names", () => {
  test("one that is taken or empty is refused", async () => {
    const { GFFObject, GFFField, GFFDataType } = editors.KotOR as any;
    const gff = new GFFObject();
    gff.FileType = "UTC ";
    ["A", "B"].forEach((label, i) => gff.RootNode.addField(new GFFField(GFFDataType.INT, label, i)));
    const tab = await openEditor(editors, "TabGFFEditorState", "a", "gff", gff.getExportBuffer());
    const labels = () => tab.gff.RootNode.getFields().map((field: any) => field.getLabel());
    tab.renameField("B", "A");
    tab.renameField("B", "");
    expect(labels()).toEqual(["A", "B"]);
    expect(tab.canUndo).toBe(false);
    tab.renameField("B", "C");
    expect(labels()).toEqual(["A", "C"]);
  });
});

describe("saving", () => {
  test("a table with too much text says so and leaves the file alone", async () => {
    const { TwoDAObject } = editors.KotOR as any;
    const small = new TwoDAObject();
    small.columns = ["__rowlabel", "a"];
    small.rows = { 0: { __index: 0, __rowlabel: "0", a: "x" } };
    const tab = await openEditor(editors, "TabTwoDAEditorState", "a", "2da", small.toExportBuffer());
    for (let i = 0; i < 7000; i++) tab.twoDAObject.rows[i] = { __index: i, __rowlabel: String(i), a: `value_${i}` };
    await expect(tab.getExportBuffer("a", "2da")).rejects.toThrow("too much text");

    const write = jest.fn(async () => true);
    Object.assign(tab.file, { hasPlace: () => true, writeBuffer: write });
    const told = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await tab.save()).toBe(false);
      expect(write).not.toHaveBeenCalled();
    } finally {
      told.mockRestore();
    }
  });

  test.each(["erf", "hak", "mod", "sav"])("Save As offers .%s for an archive of that kind", (ext) => {
    const tab = bare("TabERFEditorState", ext, {});
    expect(tab.saveTypes[0].accept["application/octet-stream"]).toEqual([`.${ext}`]);
  });
});
