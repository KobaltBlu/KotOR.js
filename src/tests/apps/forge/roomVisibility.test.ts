import { computeRoomVisibility, type VisRoom } from "@apps/forge/module-editor/room/roomVisibility";

/**
 * Rooms in a row along X, each one metre wide; room i and i + 1 share a
 * doorway on the line x = i + 1, spanning `doors[i]` in Y.
 */
function row(doors: [number, number][], extra = 0): VisRoom[] {
  const rooms: VisRoom[] = Array.from({ length: doors.length + 1 + extra }, (): VisRoom => ({ doorways: [] }));
  doors.forEach(([y0, y1], i) => {
    const start = { x: i + 1, y: y0 }, end = { x: i + 1, y: y1 };
    rooms[i].doorways.push({ start, end, joins: i + 1 });
    rooms[i + 1].doorways.push({ start: end, end: start, joins: i });
  });
  return rooms;
}

describe("computeRoomVisibility", () => {
  it("sees down a straight corridor, but not itself", () => {
    const seen = computeRoomVisibility(row([[0.3, 0.7], [0.3, 0.7], [0.3, 0.7]]));
    expect(seen[0]).toEqual([1, 2, 3]);
    expect(seen[3]).toEqual([0, 1, 2]);
  });

  it("lists itself when asked", () => {
    const seen = computeRoomVisibility(row([[0.3, 0.7]]), { includeSelf: true });
    expect(seen[0]).toEqual([0, 1]);
  });

  it("stops where no straight line passes through every doorway", () => {
    // Low, high, low: a line through the first two climbs too steeply to meet the third.
    const seen = computeRoomVisibility(row([[0.1, 0.2], [0.8, 0.9], [0.1, 0.2]]), { cameraReach: false });
    expect(seen[0]).toEqual([1, 2]);
    expect(seen[3]).toEqual([1, 2]);
  });

  it("adds what the room next door sees, for a camera trailing the player", () => {
    const seen = computeRoomVisibility(row([[0.1, 0.2], [0.8, 0.9], [0.1, 0.2]]));
    expect(seen[0]).toEqual([1, 2, 3]);
  });

  it("joins a doorway made of several edges", () => {
    const rooms = row([[0.3, 0.7], [0.3, 0.7]]);
    // Split the first doorway into two edges on each side.
    rooms[0].doorways = [
      { start: { x: 1, y: 0.3 }, end: { x: 1, y: 0.5 }, joins: 1 },
      { start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.7 }, joins: 1 },
    ];
    expect(computeRoomVisibility(rooms, { cameraReach: false })[0]).toEqual([1, 2]);
  });

  it("has rooms without doorways see, and be seen from, every room", () => {
    const seen = computeRoomVisibility(row([[0.1, 0.2], [0.8, 0.9], [0.1, 0.2]], 1), { cameraReach: false });
    expect(seen[0]).toEqual([1, 2, 4]);
    expect(seen[4]).toEqual([0, 1, 2, 3]);
    const without = computeRoomVisibility(row([[0.3, 0.7]], 1), { unlinkedSeenFromAll: false });
    expect(without[0]).toEqual([1]);
    expect(without[2]).toEqual([]);
  });

  it("ignores a doorway only one side opens", () => {
    const rooms = row([[0.3, 0.7]]);
    rooms[1].doorways = [];
    rooms.push({ doorways: [{ start: { x: 5, y: 0 }, end: { x: 5, y: 1 }, joins: 3 }] }, { doorways: [{ start: { x: 5, y: 1 }, end: { x: 5, y: 0 }, joins: 2 }] });
    const seen = computeRoomVisibility(rooms, { unlinkedSeenFromAll: false });
    expect(seen[0]).toEqual([]);
  });
});
