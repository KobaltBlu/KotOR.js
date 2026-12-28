import { BinaryWriter } from "@core/binary/BinaryWriter";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import type { IVISRoom } from "@core/interface/module/IVISRoom";

/** Minimal area surface needed to attach VIS room links (implemented by Area). */
export interface IVISAreaHost {
  rooms: Array<{ roomName: string; visObject?: VISObject }>;
}

/**
 * VISObject class.
 * 
 * Class representing a Extra Texture Information file in memory.
 * 
 * CHILD_ROOMS are rooms that are visible from the parent room. The engine will not 
 * render rooms that are not present in this list when you are standing in a parent room
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file VISObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class VISObject {
  rooms: Map<string, IVISRoom> = new Map<string, IVISRoom>();
  area: IVISAreaHost;
  data: Uint8Array;

  constructor ( data?: Uint8Array ) {
    this.data = data;
  }

  read(data?: Uint8Array){
    // console.log('VISObject.read');
    if(data){
      this.data = data;
    }

    if(!this.data){
      console.warn('VISObject.read: No data to read');
      return;
    }

    const text = (new TextDecoder('utf8')).decode(this.data).toLocaleLowerCase();
    const lines = text.split('\n');
    this.rooms.clear();

    /**
     * VIS Object File Format
     * - a room's line: room_name number_of_visible_rooms
     * - then exactly that many lines, blank ones included, each starting with a visible room's name
     *
     * How far a line is indented means nothing. A number that is too high takes in the
     * next room's own line, and what follows that line is then no list at all.
     */
    for( let i = 0; i < lines.length; i++ ) {
      const [, name, digits] = /^\s*(\S+)(?:\s+([+-]?\d+))?/.exec(lines[i]) ?? [];
      if(!name || (this.area && !this.getRoomByName(name))) continue;

      const count = Math.max(0, parseInt(digits ?? '0', 10));
      const known = this.rooms.get(name);
      if(!count){
        if(!known && digits !== undefined) this.rooms.set(name, { name, count: 0, rooms: [] });
        continue;
      }

      const visible = lines.slice(i + 1, i + 1 + count)
        .map((line) => line.trim().split(/\s+/)[0])
        .filter((room) => room.length);
      i += count;

      const rooms = [...(known?.rooms ?? []), ...visible];
      this.rooms.set(name, { name, count: rooms.length, rooms });
    }
  }

  attachArea(area?: IVISAreaHost){
    if(area){
      this.area = area;
    }

    if(!this.area){
      console.warn('VISObject.attachArea: No area to process');
      return;
    }

    const rooms = Array.from(this.rooms.values());
    for(let i = 0; i < rooms.length; i++){
      const visRoom = rooms[i];
      for(let j = 0; j < this.area.rooms.length; j++){
        const room = this.area.rooms[j];
        if( (room.roomName == visRoom.name) ){
          room.visObject = this;
        }
      }
    }
  }

  /**
   * Get the array of VISRooms
   * @returns The array of VISRooms
   */
  getRooms(): IVISRoom[] {
    return Array.from(this.rooms.values());
  }

  /**
   * Get a VISRoom by name
   * @param room - The name of the room to get
   * @returns The VISRoom or null if it is not found
   */
  getRoom(room = ''): IVISRoom | null {
    return this.rooms.get(room.toLocaleLowerCase()) || null;
  }

  /**
   * Get the visible rooms for a given room
   * @param room - The name of the room to get the visible rooms for
   * @returns The array of visible rooms
   */
  getVisibleRooms(room = ''): string[] {
    const visRoom = this.getRoom(room.toLocaleLowerCase());
    if(visRoom){
      return visRoom.rooms;
    }

    return [];
  }

  /**
   * Get a room by name
   * @param name - The name of the room to get
   * @returns The room or null if it is not found
   */
  getRoomByName(name: string): IVISAreaHost['rooms'][number] | null {
    if(!this.area){
      console.warn('VISObject.getRoomByName: No area to process');
      return null;
    }
    return this.area.rooms.find(room => room.roomName.toLocaleLowerCase() === name.toLocaleLowerCase()) || null;
  }

  /**
   * Export the VISObject to a file
   * @param fileName - The name of the file to export to
   */
  export (fileName = 'm01aa') {
    // console.log(`VISObject.export: ${fileName}.vis`);
    const data = new BinaryWriter();

    const rooms = Array.from(this.rooms.values());
    console.log(`VISObject.export: ${rooms.length} rooms found`);

    /**
     * Write the rooms to the output buffer
     */
    for(let i = 0; i < rooms.length; i++){
      const room = rooms[i];
      const roomCount = room.rooms.length;
      // console.log(`VISObject.export: ${room.name} - ${roomCount} child rooms`);

      data.writeChars(room.name+' '+roomCount);

      data.writeByte(13); //CarriageReturn
      data.writeByte(10); //NewLine

      /**
       * Write the child rooms to the output buffer
       */
      for( let j = 0; j < roomCount; j++ ){
        // console.log(`VISObject.export: ${room.rooms[j]}`);
        data.writeChars('  '+room.rooms[j]);
        if(i < ( rooms.length - 1 ) || j < (roomCount - 1)){
          data.writeByte(13); //CarriageReturn
          data.writeByte(10); //NewLine
        }
      }

    }

    /**
     * Write the output buffer to a file
     */
    GameFileSystem.writeFile(`${fileName}.vis`, data.buffer).then( () => {
      // console.log(`VISObject.export: ${fileName}.vis saved`);
    });

  }

}


