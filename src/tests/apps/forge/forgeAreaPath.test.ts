import { describe, expect, test } from "@jest/globals";
import { ForgeAreaPath } from "@apps/forge/module-editor/ForgeAreaPath";

const at = (x: number, y: number) => ({ x, y, z: 0 });

describe("area path", () => {
  test("links are two-way and kept once", () => {
    const path = new ForgeAreaPath();
    path.addPoint(at(0, 0));
    path.addPoint(at(1, 0), 0);
    expect(path.isLinked(0, 1)).toBe(true);
    expect(path.isLinked(1, 0)).toBe(true);
    expect(path.link(1, 0)).toBe(false);
    expect(path.link(1, 1)).toBe(false);
    expect(path.links).toEqual([[0, 1]]);
    expect(path.unlink(1, 0)).toBe(true);
    expect(path.links).toEqual([]);
  });

  test("removing a point drops its links and renumbers the rest", () => {
    const path = new ForgeAreaPath();
    path.addPoint(at(0, 0));
    path.addPoint(at(1, 0), 0);
    path.addPoint(at(2, 0), 1);
    path.addPoint(at(3, 0), 2);
    path.link(0, 3);
    path.removePoint(1);
    expect(path.points.map((p) => p.x)).toEqual([0, 2, 3]);
    expect(path.links.sort()).toEqual([[0, 2], [1, 2]]);
  });

  test("round-trips through a .pth with each link listed under both points", () => {
    const path = new ForgeAreaPath();
    path.addPoint(at(1.5, -2));
    path.addPoint(at(4, 8), 0);
    path.addPoint(at(-3, 0.25), 0);
    const gff = path.toGFF();
    const points = gff.getFieldByLabel("Path_Points").getChildStructs();
    const connections = gff.getFieldByLabel("Path_Conections").getChildStructs();
    expect(connections.length).toBe(4);
    expect(points.map((s) => [s.getFieldByLabel("First_Conection").getValue(), s.getFieldByLabel("Conections").getValue()]))
      .toEqual([[0, 2], [2, 1], [3, 1]]);
    expect(connections.map((s) => s.getFieldByLabel("Destination").getValue())).toEqual([1, 2, 0, 0]);

    const read = ForgeAreaPath.fromBuffer(path.toBuffer());
    expect(read.points.map((p) => [p.x, p.y])).toEqual([[1.5, -2], [4, 8], [-3, 0.25]]);
    expect(read.links.sort()).toEqual([[0, 1], [0, 2]]);
  });

  test("an empty path still writes both lists", () => {
    const gff = new ForgeAreaPath().toGFF();
    expect(gff.RootNode.hasField("Path_Points")).toBe(true);
    expect(gff.RootNode.hasField("Path_Conections")).toBe(true);
    expect(ForgeAreaPath.fromGFF(gff).points).toEqual([]);
  });
});
