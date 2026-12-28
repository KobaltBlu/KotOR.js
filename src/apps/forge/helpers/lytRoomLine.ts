/**
 * Put a room's new position in a layout's text. The rest of the text, comments
 * and spacing with it, stays as written. Undefined when the text has no such room.
 *
 * @file lytRoomLine.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function moveRoomInLayout(
  text: string,
  roomIndex: number,
  room: { name: string; position: { x: number; y: number; z: number } },
): string | undefined {
  const lines = text.split("\n");
  let index = lines.findIndex((line) => /^\s*roomcount\b/i.test(line));
  if (index < 0) return undefined;
  for (let seen = -1; seen < roomIndex;) {
    index += 1;
    if (index >= lines.length || /^\s*(\w+count|donelayout)\b/i.test(lines[index])) return undefined;
    if (lines[index].trim() && !/^\s*#/.test(lines[index])) seen += 1;
  }
  const parts = /^(\s*(\S+)\s+)\S+(\s+)\S+(\s+)[^\s]+(.*)$/s.exec(lines[index]);
  if (!parts || parts[2].toLowerCase() !== room.name.toLowerCase()) return undefined;
  const { x, y, z } = room.position;
  lines[index] = `${parts[1]}${x}${parts[3]}${y}${parts[4]}${z}${parts[5]}`;
  return lines.join("\n");
}
