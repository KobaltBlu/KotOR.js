import { matchAreaRoomList } from "@apps/forge/module-editor/room/areaRoomList";

const byName = (name: string) => name;

describe("matchAreaRoomList", () => {
  it("follows the layout's order when both name the same rooms", () => {
    const match = matchAreaRoomList(["b", "A"], byName, ["a", "b"]);
    expect(match.rooms).toEqual([{ name: "a", layoutIndex: 0, room: "A" }, { name: "b", layoutIndex: 1, room: "b" }]);
    expect(match.added).toEqual([]);
    expect(match.dropped).toEqual([]);
  });

  it("keeps a room only the layout names", () => {
    const match = matchAreaRoomList(["a"], byName, ["a", "C"]);
    expect(match.rooms[1]).toEqual({ name: "c", layoutIndex: 1 });
    expect(match.added).toEqual(["c"]);
  });

  it("leaves out a room only the ARE names", () => {
    const match = matchAreaRoomList(["a", "gone"], byName, ["a"]);
    expect(match.rooms.map((entry) => entry.name)).toEqual(["a"]);
    expect(match.dropped).toEqual(["gone"]);
  });

  it("skips blank layout names", () => {
    const match = matchAreaRoomList(["a"], byName, ["", "a"]);
    expect(match.rooms).toEqual([{ name: "a", layoutIndex: 1, room: "a" }]);
  });
});
