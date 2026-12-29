import { describe, expect, test } from "@jest/globals";
import { menuKeyStep, submenuPathOf } from "@apps/forge/components/common/menuKeys";

const leaf = (label: string, more = {}): any => ({ label, onClick: () => undefined, ...more });
const items: any[] = [
  { label: "File", children: [
    leaf("Open"),
    { separator: true },
    { label: "Recent", children: [{ header: true, label: "Files" }, leaf("a.utc"), leaf("gone", { disabled: true }), leaf("b.utc")] },
    { label: "Empty", children: [{ header: true, label: "None" }] },
  ] },
  { label: "Edit", children: [leaf("Undo")] },
];
const press = (path: string | null, key: string) => menuKeyStep(items, 0, path, key);

describe("menu bar keys", () => {
  test("Right and Enter go into a submenu, on its first usable item", () => {
    expect(press("0-2", "ArrowRight")).toEqual({ kind: "point", path: "0-2-1" });
    expect(press("0-2", "Enter")).toEqual({ kind: "point", path: "0-2-1" });
    expect(submenuPathOf("0-2-1")).toBe("0-2");
  });

  test("Up and Down stay in the submenu, over what can't be picked and round the ends", () => {
    expect(press("0-2-1", "ArrowDown")).toEqual({ kind: "point", path: "0-2-3" });
    expect(press("0-2-3", "ArrowDown")).toEqual({ kind: "point", path: "0-2-1" });
    expect(press("0-2-1", "ArrowUp")).toEqual({ kind: "point", path: "0-2-3" });
  });

  test("Enter runs the submenu's item", () => {
    expect(press("0-2-3", "Enter")).toEqual({ kind: "run", item: items[0].children[2].children[3] });
  });

  test("Left and Escape come back out one level", () => {
    expect(press("0-2-1", "ArrowLeft")).toEqual({ kind: "point", path: "0-2" });
    expect(press("0-2-1", "Escape")).toEqual({ kind: "point", path: "0-2" });
    expect(submenuPathOf("0-2")).toBeNull();
    expect(press("0-2", "Escape")).toEqual({ kind: "close" });
  });

  test("in the menu itself Left and Right change menus, Down starts at the top", () => {
    expect(press("0-0", "ArrowRight")).toEqual({ kind: "top", offset: 1 });
    expect(press("0-0", "ArrowLeft")).toEqual({ kind: "top", offset: -1 });
    expect(press(null, "ArrowDown")).toEqual({ kind: "point", path: "0-0" });
    expect(press("0-0", "ArrowDown")).toEqual({ kind: "point", path: "0-2" });
    expect(press("0-0", "ArrowUp")).toEqual({ kind: "point", path: "0-3" });
  });

  test("a submenu with nothing to pick isn't entered, and other keys are left alone", () => {
    expect(press("0-3", "Enter")).toBeUndefined();
    expect(press("0-0", "a")).toBeUndefined();
  });
});
