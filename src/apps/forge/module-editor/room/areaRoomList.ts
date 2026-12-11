/**
 * Matches an area's room list (ARE) against its layout (LYT). In every
 * shipped area the two name the same rooms; where they don't agree, the
 * layout wins: it says where each room stands.
 *
 * @file areaRoomList.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface AreaRoomListMatch<T> {
  /** One entry per layout room, in layout order: the ARE's room, or none when the ARE leaves it out. */
  rooms: { name: string; layoutIndex: number; room?: T }[];
  /** Layout rooms the ARE leaves out (lower case). */
  added: string[];
  /** ARE rooms the layout doesn't name. */
  dropped: T[];
}

export function matchAreaRoomList<T>(rooms: T[], nameOf: (room: T) => string, layout: string[]): AreaRoomListMatch<T> {
  const out: AreaRoomListMatch<T> = { rooms: [], added: [], dropped: [] };
  const used = new Set<T>();
  layout.forEach((layoutName, layoutIndex) => {
    const name = String(layoutName || '').toLowerCase();
    if(!name) return;
    const matches = rooms.filter((room) => nameOf(room).toLowerCase() === name);
    if(!matches.length){
      out.rooms.push({ name, layoutIndex });
      out.added.push(name);
      return;
    }
    for(const room of matches){
      out.rooms.push({ name, layoutIndex, room });
      used.add(room);
    }
  });
  out.dropped = rooms.filter((room) => !used.has(room));
  return out;
}
