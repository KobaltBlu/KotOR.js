import { ILayoutRoom } from "@core/interface/resource/ILayoutRoom";
import { ILayoutDoorHook } from "@core/interface/resource/ILayoutDoorHook";
import { ILayoutObstacle } from "@core/interface/resource/ILayoutObstacle";
import { ILayoutTrack } from "@core/interface/resource/ILayoutTrack";

/** A number as the games read it: what can't be read is 0. */
const readNumber = (value: string): number => parseFloat(value) || 0;

/**
 * LYTObject class.
 * 
 * Class representing a LYT file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file LYTObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class LYTObject {
  rooms: ILayoutRoom[];
  doorhooks: ILayoutDoorHook[];
  tracks: ILayoutTrack[];
  obstacles: ILayoutObstacle[];
  filedependancy: string;
  text: any;

  constructor( data?: Uint8Array ){

    if(typeof data == 'undefined')
      data = new Uint8Array(0);

    this.rooms = [];
    this.doorhooks = [];
    this.tracks = [];
    this.obstacles = [];
    this.filedependancy = '';

    let decoder = new TextDecoder('utf8');
    this.text = decoder.decode(data);
    
    this._parse(this.text);

  }

  private _tokenize(text: string): Array<{type: string, value: string, line: number, tokens?: string[]}> {
    const lines = text.split('\n');
    const tokens: Array<{type: string, value: string, line: number, tokens?: string[]}> = [];

    for(let i = 0; i < lines.length; i++){
      const line = lines[i].trim();
      const lineNum = i + 1;

      // Skip empty lines
      if(line.length === 0){
        continue;
      }

      // Token types
      if(line === '#MAXLAYOUT ASCII'){
        tokens.push({ type: 'HEADER', value: line, line: lineNum });
      } else if(line.startsWith('filedependancy ')){
        const value = line.substring('filedependancy '.length);
        tokens.push({ type: 'FILEDEPENDANCY', value: value, line: lineNum });
      } else if(line === 'beginlayout'){
        tokens.push({ type: 'BEGIN_LAYOUT', value: line, line: lineNum });
      } else if(line === 'donelayout'){
        tokens.push({ type: 'DONE_LAYOUT', value: line, line: lineNum });
      } else if(line.startsWith('roomcount ')){
        const count = line.substring('roomcount '.length).trim();
        tokens.push({ type: 'ROOM_COUNT', value: count, line: lineNum });
      } else if(line.startsWith('trackcount ')){
        const count = line.substring('trackcount '.length).trim();
        tokens.push({ type: 'TRACK_COUNT', value: count, line: lineNum });
      } else if(line.startsWith('obstaclecount ')){
        const count = line.substring('obstaclecount '.length).trim();
        tokens.push({ type: 'OBSTACLE_COUNT', value: count, line: lineNum });
      } else if(line.startsWith('doorhookcount ')){
        const count = line.substring('doorhookcount '.length).trim();
        tokens.push({ type: 'DOORHOOK_COUNT', value: count, line: lineNum });
      } else {
        // Data line (6 spaces indent)
        const parts = line.split(/\s+/).filter((p: string) => p.length > 0);
        tokens.push({ type: 'DATA', value: line, line: lineNum, tokens: parts });
      }
    }

    return tokens;
  }

  private _parse(text: string): void {
    const tokens = this._tokenize(text);
    
    let mode: 'NONE' | 'ROOMS' | 'TRACKS' | 'OBSTACLES' | 'DOORS' = 'NONE';
    let inLayout = false;

    for(const token of tokens){
      switch(token.type){
        case 'HEADER':
          // Validate header
          break;
        
        case 'FILEDEPENDANCY':
          this.filedependancy = token.value;
          break;
        
        case 'BEGIN_LAYOUT':
          inLayout = true;
          break;
        
        case 'DONE_LAYOUT':
          inLayout = false;
          mode = 'NONE';
          break;
        
        case 'ROOM_COUNT':
          if(!inLayout){
            throw new Error(`Unexpected roomcount at line ${token.line}: not inside layout section`);
          }
          mode = 'ROOMS';
          break;
        
        case 'TRACK_COUNT':
          if(!inLayout){
            throw new Error(`Unexpected trackcount at line ${token.line}: not inside layout section`);
          }
          mode = 'TRACKS';
          break;
        
        case 'OBSTACLE_COUNT':
          if(!inLayout){
            throw new Error(`Unexpected obstaclecount at line ${token.line}: not inside layout section`);
          }
          mode = 'OBSTACLES';
          break;
        
        case 'DOORHOOK_COUNT':
          if(!inLayout){
            throw new Error(`Unexpected doorhookcount at line ${token.line}: not inside layout section`);
          }
          mode = 'DOORS';
          break;
        
        case 'DATA':
          if(!inLayout){
            continue; // Skip data outside layout section
          }
          
          if(!token.tokens || token.tokens.length === 0){
            continue;
          }

          const params = token.tokens;

          switch(mode){
            case 'ROOMS':
              if(params.length >= 4){
                this.rooms.push({
                  name: params[0],
                  position: {
                    x: readNumber(params[1]),
                    y: readNumber(params[2]),
                    z: readNumber(params[3])
                  }
                });
              } else {
                throw new Error(`Invalid room data at line ${token.line}: expected 4 values, got ${params.length}`);
              }
              break;
            
            case 'TRACKS':
              if(params.length >= 4){
                this.tracks.push({
                  name: params[0],
                  position: {
                    x: readNumber(params[1]),
                    y: readNumber(params[2]),
                    z: readNumber(params[3])
                  }
                });
              } else {
                throw new Error(`Invalid track data at line ${token.line}: expected 4 values, got ${params.length}`);
              }
              break;
            
            case 'OBSTACLES':
              if(params.length >= 4){
                this.obstacles.push({
                  name: params[0],
                  position: {
                    x: readNumber(params[1]),
                    y: readNumber(params[2]),
                    z: readNumber(params[3])
                  }
                });
              } else {
                throw new Error(`Invalid obstacle data at line ${token.line}: expected 4 values, got ${params.length}`);
              }
              break;
            
            case 'DOORS':
              // Format: room_name door_name number x y z qx qy qz qw
              if(params.length >= 10){
                this.doorhooks.push({
                  room: params[0],
                  name: params[1],
                  position: {
                    x: readNumber(params[3]),
                    y: readNumber(params[4]),
                    z: readNumber(params[5])
                  },
                  quaternion: {
                    x: readNumber(params[6]),
                    y: readNumber(params[7]),
                    z: readNumber(params[8]),
                    w: readNumber(params[9])
                  }
                });
              } else {
                throw new Error(`Invalid doorhook data at line ${token.line}: expected 10 values, got ${params.length}`);
              }
              break;
            
            case 'NONE':
              // Data line but no active mode - might be valid, just skip
              break;
          }
          break;
        
        case 'UNKNOWN':
          // Unknown tokens are ignored (could be comments or future extensions)
          break;
      }
    }
  }

  /** Both games need every line to end in CR LF. */
  export(){
    const encoder = new TextEncoder();
    let text = '';
    
    // Header
    text += '#MAXLAYOUT ASCII\r\n';
    
    // File dependency
    if(this.filedependancy){
      text += 'filedependancy ' + this.filedependancy + '\r\n';
    }
    
    // Begin layout
    text += 'beginlayout\r\n';
    
    // Rooms section
    text += '   roomcount ' + this.rooms.length + '\r\n';
    for(let i = 0; i < this.rooms.length; i++){
      text += '      ' + this.rooms[i].name + ' ' + this.rooms[i].position.x + ' ' + this.rooms[i].position.y + ' ' + this.rooms[i].position.z + '\r\n';
    }
    
    // Tracks section
    text += '   trackcount ' + this.tracks.length + '\r\n';
    for(let i = 0; i < this.tracks.length; i++){
      text += '      ' + this.tracks[i].name + ' ' + this.tracks[i].position.x + ' ' + this.tracks[i].position.y + ' ' + this.tracks[i].position.z + '\r\n';
    }
    
    // Obstacles section
    text += '   obstaclecount ' + this.obstacles.length + '\r\n';
    for(let i = 0; i < this.obstacles.length; i++){
      text += '      ' + this.obstacles[i].name + ' ' + this.obstacles[i].position.x + ' ' + this.obstacles[i].position.y + ' ' + this.obstacles[i].position.z + '\r\n';
    }
    
    // Door hooks section
    text += '   doorhookcount ' + this.doorhooks.length + '\r\n';
    for(let i = 0; i < this.doorhooks.length; i++){
      text += '      ' + this.doorhooks[i].room + ' ' + this.doorhooks[i].name + ' 0 ' + 
              this.doorhooks[i].position.x + ' ' + this.doorhooks[i].position.y + ' ' + this.doorhooks[i].position.z + ' ' + 
              this.doorhooks[i].quaternion.x + ' ' + this.doorhooks[i].quaternion.y + ' ' + this.doorhooks[i].quaternion.z + ' ' + this.doorhooks[i].quaternion.w + '\r\n';
    }
    
    // End layout
    text += 'donelayout\r\n';
    
    return encoder.encode(text);
  }

}
