import { ROOM_ECHO_TYPES } from "@engine/audio/EAXPresets";
import { GameState } from "@engine/runtime/GameState";
import type { Vector3Like } from "@math";
import type { RoomEcho } from "@engine/machinima/roomEcho";

/**
 * The echoes there are to pick: the game's own list, and those of the rooms
 * of the area.
 *
 * @file gameEchoes.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface GameEcho { type: number; label: string }

/** The game writes its names as one word. */
const LABELS: Record<string, string> = {
  paddedcell: 'Padded cell', livingroom: 'Living room', stoneroom: 'Stone room', concerthall: 'Concert hall',
  carpettedhallway: 'Carpeted hallway', stonecorridor: 'Stone corridor', parkinglot: 'Parking lot', sewerpipe: 'Sewer pipe',
};

/** Every echo the game has. */
export function gameEchoes(): GameEcho[] {
  const rows = Object.values(GameState.TwoDAManager?.datatables?.get('soundeax')?.rows ?? {}) as Array<{ __index: number; label?: string }>;
  return rows.filter((row) => row.__index < ROOM_ECHO_TYPES).map((row) => {
    const name = String(row.label ?? '').toLowerCase();
    return { type: row.__index, label: LABELS[name] ?? (name ? name[0].toUpperCase() + name.slice(1) : `Echo ${row.__index}`) };
  });
}

export function echoName(type: number): string {
  return gameEchoes().find((echo) => echo.type === type)?.label ?? `Echo ${type}`;
}

interface EchoRoom { roomName: string; envAudio: number }
const echoOf = (room: EchoRoom | undefined): RoomEcho | null =>
  room && room.envAudio >= 0 ? { type: room.envAudio, room: room.roomName } : null;

/** The echo of each room of the area that has one, by name. */
export function roomEchoes(): RoomEcho[] {
  const rooms: EchoRoom[] = GameState.module?.area?.rooms ?? [];
  return rooms.map(echoOf).filter((echo): echo is RoomEcho => !!echo).sort((a, b) => a.room!.localeCompare(b.room!));
}

/** The echo of the room a point is in; null outside the rooms. */
export function echoAtPoint(point: Vector3Like): RoomEcho | null {
  return echoOf(GameState.module?.area?.getRoomAtPosition(point as Parameters<NonNullable<typeof GameState.module>['area']['getRoomAtPosition']>[0]));
}
