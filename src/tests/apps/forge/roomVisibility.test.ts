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

/** Two triangles: a flat square on the ground. */
function floor(x0: number, y0: number, x1: number, y1: number): Float32Array {
  return new Float32Array([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0]);
}

/** Two triangles: an upright wall across Y at `x`. */
function wall(x: number, y0: number, y1: number, height = 6): Float32Array {
  return new Float32Array([x, y0, 0, x, y1, 0, x, y1, height, x, y0, 0, x, y1, height, x, y0, height]);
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
    const seen = computeRoomVisibility(row([[0.1, 0.2], [0.8, 0.9], [0.1, 0.2]]));
    expect(seen[0]).toEqual([1, 2]);
    expect(seen[3]).toEqual([1, 2]);
  });

  it("joins a doorway made of several edges", () => {
    const rooms = row([[0.3, 0.7], [0.3, 0.7]]);
    rooms[0].doorways = [
      { start: { x: 1, y: 0.3 }, end: { x: 1, y: 0.5 }, joins: 1 },
      { start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.7 }, joins: 1 },
    ];
    expect(computeRoomVisibility(rooms)[0]).toEqual([1, 2]);
  });

  it("has rooms without doorways seen from everywhere when there is no geometry", () => {
    const seen = computeRoomVisibility(row([[0.1, 0.2], [0.8, 0.9], [0.1, 0.2]], 1));
    expect(seen[0]).toEqual([1, 2, 4]);
    expect(seen[4]).toEqual([0, 1, 2, 3]);
  });

  it("ignores a doorway only one side opens", () => {
    const rooms = row([[0.3, 0.7]], 1);
    rooms[1].doorways = [];
    rooms[1].geometry = floor(1, 0, 2, 1);
    rooms[0].geometry = floor(0, 0, 1, 1);
    rooms[0].floor = rooms[0].geometry;
    // Room 2 is far off, so only the doorway could have joined it; room 1 touches room 0.
    rooms[2].geometry = floor(50, 0, 51, 1);
    const seen = computeRoomVisibility(rooms);
    expect(seen[0]).toEqual([1]);
  });

  it("keeps doorway sight that the geometry blocks out of the list", () => {
    const rooms = row([[0.3, 0.7], [0.3, 0.7]]);
    rooms.forEach((room, i) => { room.floor = floor(i, 0, i + 1, 1); room.geometry = room.floor; });
    // A wall in room 1 between the doorways, taller than the camera.
    rooms[1].geometry = new Float32Array([...rooms[1].geometry!, ...wall(1.5, -1, 2)]);
    const seen = computeRoomVisibility(rooms);
    expect(seen[0]).toEqual([1]);
    expect(seen[2]).toEqual([1]);
  });

  it("places rooms without doorways by sight and distance", () => {
    const stand: VisRoom = { doorways: [], floor: floor(0, 0, 4, 4), geometry: floor(0, 0, 4, 4) };
    const near: VisRoom = { doorways: [], geometry: wall(8, 0, 4) };
    const far: VisRoom = { doorways: [], geometry: wall(30, 0, 4) };
    const overlapping: VisRoom = { doorways: [], geometry: floor(2, 2, 6, 6) };
    const seen = computeRoomVisibility([stand, near, far, overlapping]);
    expect(seen[0]).toEqual([1, 3]);
    expect(seen[2]).toEqual([]);
  });

  it("hides a room without doorways behind a wall", () => {
    const stand: VisRoom = { doorways: [], floor: floor(0, 0, 4, 4), geometry: floor(0, 0, 4, 4) };
    const screen: VisRoom = { doorways: [], geometry: wall(6, -20, 24, 20) };
    const behind: VisRoom = { doorways: [], geometry: wall(8, 0, 4) };
    const seen = computeRoomVisibility([stand, screen, behind]);
    expect(seen[0]).toEqual([1]);
  });
});
