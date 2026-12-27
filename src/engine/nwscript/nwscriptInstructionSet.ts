import { refusesOrder } from "@engine/nwscript/uncommandableOrders";
import { Vector3 } from "@math";
import { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";
import { INWScriptDefAction } from "@core/interface/nwscript/INWScriptDefAction";
// import { GameObjectManager } from "@engine/managers/GameObjectManager";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { NWScriptTypes } from "@core/enums/nwscript/NWScriptTypes";
import { NWScriptSubroutine } from "@engine/nwscript/NWScriptSubroutine";
import { NWScriptStack } from "@engine/nwscript/NWScriptStack";
import { NW_FALSE, NW_TRUE } from "@core/nwscript/nwscriptConstants";
import type { INWScriptStoreState } from "@engine/interface/nwscript/INWScriptStoreState";
import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import { GameState } from "@engine/runtime/GameState";
import { NWScriptVMError } from "@engine/nwscript/NWScriptVMError";

function pushVector(script: NWScriptInstance, x: number, y: number, z: number){
  script.stack.push(Math.fround(x), NWScriptDataType.FLOAT);
  script.stack.push(Math.fround(y), NWScriptDataType.FLOAT);
  script.stack.push(Math.fround(z), NWScriptDataType.FLOAT);
}

const f32 = new Float32Array(1);
const f32Bits = new Int32Array(f32.buffer);

/** A float's 32-bit pattern; the retail interpreter compares floats this way, so 0.0 != -0.0. */
function floatBits(value: number): number {
  f32[0] = value;
  return f32Bits[0];
}

/** Whether two stack cells hold equal values, compared the way the retail interpreter does. */
function cellsEqual(a: any, b: any): boolean {
  if(a?.type === NWScriptDataType.FLOAT) return floatBits(a.value) === floatBits(b?.value);
  if(a?.type === NWScriptDataType.STRING) return String(a.value).toLowerCase() === String(b?.value).toLowerCase();
  return a?.value === b?.value;
}

const EVENT_LISTS = ['intList', 'floatList', 'objectList', 'stringList'] as const;

/** Two events are equal when they carry the same values; their type is not looked at. */
function eventsEqual(a: any, b: any): boolean {
  if(a === b) return true;
  return EVENT_LISTS.every((name) => {
    const left: any[] = a?.[name] ?? [];
    const right: any[] = b?.[name] ?? [];
    return left.length === right.length && left.every((value, i) => value === right[i]);
  });
}

/**
 * INC and DEC change a cell only for type byte 3 and only when it holds an int, wrapping at
 * 32 bits; anything else is left as it is.
 */
function stepInteger(cell: any, instruction: NWScriptInstruction, delta: number){
  if(instruction.type !== NWScriptTypes.I || cell?.type !== NWScriptDataType.INTEGER) return;
  cell.value = (cell.value + delta) | 0;
}

const popFloats = (script: NWScriptInstance, count: number): number[] => {
  const values: number[] = [];
  for(let i = 0; i < count; i++) values.unshift(script.stack.pop()?.value);
  return values;
};

/**
 * ADD, SUB, MUL and DIV with the retail interpreter's rules: ints wrap at 32 bits and divide
 * toward zero, float results are 32-bit, and dividing by zero stops the script. Strings only
 * join; vectors only add and subtract each other, and a vector and a float only multiply or
 * divide (the vector, whichever side it is on). The other pairings pop both operands and push
 * nothing.
 */
function arithmetic(script: NWScriptInstance, instruction: NWScriptInstruction, op: 'add' | 'sub' | 'mul' | 'div'){
  const type = instruction.type;
  switch(type){
    case NWScriptTypes.II: {
      const r = script.stack.pop()?.value | 0;
      const l = script.stack.pop()?.value | 0;
      let result: number;
      if(op === 'add') result = (l + r) | 0;
      else if(op === 'sub') result = (l - r) | 0;
      else if(op === 'mul') result = Math.imul(l, r);
      else {
        if(r === 0) throw new NWScriptVMError('ZERO_DIVISION_ERROR');
        if(l === -0x80000000 && r === -1) throw new NWScriptVMError('INTEGER_DIVIDE_FAULT');
        result = Math.trunc(l / r) | 0;
      }
      script.stack.push(result, NWScriptDataType.INTEGER);
      return;
    }
    case NWScriptTypes.FF:
    case NWScriptTypes.IF:
    case NWScriptTypes.FI: {
      const r = Math.fround(script.stack.pop()?.value);
      const l = Math.fround(script.stack.pop()?.value);
      let result: number;
      if(op === 'add') result = l + r;
      else if(op === 'sub') result = l - r;
      else if(op === 'mul') result = l * r;
      else {
        if(r === 0) throw new NWScriptVMError('ZERO_DIVISION_ERROR');
        result = l / r;
      }
      script.stack.push(Math.fround(result), NWScriptDataType.FLOAT);
      return;
    }
    case NWScriptTypes.SS: {
      const r = script.stack.pop()?.value;
      const l = script.stack.pop()?.value;
      if(op === 'add') script.stack.push(`${l}${r}`, NWScriptDataType.STRING);
      return;
    }
    case NWScriptTypes.VV: {
      const r = popFloats(script, 3);
      const l = popFloats(script, 3);
      if(op === 'add') pushVector(script, l[0] + r[0], l[1] + r[1], l[2] + r[2]);
      else if(op === 'sub') pushVector(script, l[0] - r[0], l[1] - r[1], l[2] - r[2]);
      return;
    }
    case NWScriptTypes.VF:
    case NWScriptTypes.FV: {
      let v: number[];
      let f: number;
      if(type === NWScriptTypes.VF){
        f = script.stack.pop()?.value;
        v = popFloats(script, 3);
      }else{
        v = popFloats(script, 3);
        f = script.stack.pop()?.value;
      }
      if(op === 'mul') pushVector(script, v[0] * f, v[1] * f, v[2] * f);
      else if(op === 'div'){
        if(Math.fround(f) === 0) throw new NWScriptVMError('ZERO_DIVISION_ERROR');
        pushVector(script, v[0] / f, v[1] / f, v[2] / f);
      }
      return;
    }
    default:
      throw new NWScriptVMError('INVALID_INSTRUCTION_TYPE', `${op} type ${type}`);
  }
}

/**
 * CALL_CPDOWNSP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_CPDOWNSP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  //Replace the target stack element with the appropriate element relative to the top of the stack
  this.stack.copyTopTo( Math.max((this.stack.pointer + instruction.offset) / 4, 0), instruction.size );
}

/**
 * CALL_RSADD
 *
 * Reserve Space On Stack
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_RSADD = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  switch(instruction.type){
    case 3:
      this.stack.push(0, NWScriptDataType.INTEGER);
    break;
    case 4:
      this.stack.push(0.0, NWScriptDataType.FLOAT);
    break;
    case 5:
      this.stack.push('', NWScriptDataType.STRING);
    break;
    case 6:
      this.stack.push(undefined, NWScriptDataType.OBJECT);
    break;
    case 16:
      this.stack.push(undefined, NWScriptDataType.EFFECT);
    break;
    case 17:
      this.stack.push(undefined, NWScriptDataType.EVENT);
    break;
    case 18:
      this.stack.push(undefined, NWScriptDataType.LOCATION);
    break;
    case 19:
      this.stack.push(undefined, NWScriptDataType.TALENT);
    break;
    default:
      console.log(instruction);
      throw 'unknown type '+instruction.type;
    break;
  }
}

/**
 * CALL_CPTOPSP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_CPTOPSP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  const elements = this.stack.copyAtPointer( instruction.offset, instruction.size );
  if(elements.length == (instruction.size / 4)){
    this.stack.stack.push( ...elements );
    this.stack.pointer += instruction.size;
  }else{
    throw new Error(`CPTOPSP: copy size miss-match, expected: ${instruction.size} | received: ${elements.length*4}`);
  }
}

/**
 * CALL_CONST
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_CONST = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  switch(instruction.type){
    case 3:
      this.stack.push(instruction.integer, NWScriptDataType.INTEGER);
    break;
    case 4:
      this.stack.push(instruction.float, NWScriptDataType.FLOAT);
    break;
    case 5:
      this.stack.push(instruction.string, NWScriptDataType.STRING);
    break;
    case 6:
      if(instruction.object == 0){
        this.stack.push(this.caller, NWScriptDataType.OBJECT);
      }else{
        this.stack.push(undefined, NWScriptDataType.OBJECT);
      }
    break;
    case 12:
      this.stack.push(instruction.string, NWScriptDataType.LOCATION);
    break;
    default:
      console.warn('CONST', instruction.type, instruction);
    break;
  }
}

/**
 * CALL_ACTION
 *
 * Constant Type is declared by the next byte x03, x04, x05, x06
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/**
 * Stop the running script the way a failed engine command does: nothing after
 * the ACTION runs, but the script still completes normally (DelayCommands it
 * already queued are kept).
 */
export function abortScriptOnBadArgument(script: NWScriptInstance, action: INWScriptDefAction, argIndex: number, foundType: number | undefined){
  console.warn('[NWScript VM] command argument type mismatch, ending script', {
    script: script.name,
    action: action.name,
    argument: argIndex,
    expected: action.args[argIndex],
    found: foundType,
  });
  script.running = false;
}

/** The value of an optional argument the script left out. */
function defaultArgument(script: NWScriptInstance, type: NWScriptDataType, value: number | string | number[]): any {
  if(type === NWScriptDataType.OBJECT){
    return value === 0 ? script.caller : undefined;
  }
  if(Array.isArray(value)){
    return new Vector3(value[0], value[1], value[2]);
  }
  return value;
}

export const CALL_ACTION = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  const action_definition: INWScriptDefAction = instruction.actionDefinition;
  const args: any[] = [];
  const argCount = instruction.argCount ?? action_definition.args.length;

  for(let i = 0, len = action_definition.args.length; i < len; i++){
    // Scripts compiled with an earlier command list pass fewer arguments. The
    // optional ones they leave out were never put on the stack.
    const omitted = i >= argCount ? action_definition.defaults?.[i] : undefined;
    if(omitted !== undefined && omitted !== null){
      args.push( defaultArgument(this, action_definition.args[i], omitted) );
      continue;
    }
    switch(action_definition.args[i]){
      case NWScriptDataType.OBJECT:
        args.push( this.stack.pop()?.value );
        //Test for and fix instances where an object id is pushed instead of an object reference
        // (module ObjectList id, or SWMG mgo_index 0..0xfe).
        if(typeof args[i] == 'number') args[i] = GameState.GameObjectManager.GetObjectById(args[i]);
      break;
      case NWScriptDataType.STRING:
      case NWScriptDataType.INTEGER:
      case NWScriptDataType.FLOAT:
        args.push( this.stack.pop()?.value );
      break;
      case NWScriptDataType.EFFECT:
      case NWScriptDataType.EVENT:
      case NWScriptDataType.LOCATION:
      case NWScriptDataType.TALENT: {
        // An engine structure argument has to come off a stack slot of that
        // same type. Anything else (a script whose stack is out of step, for
        // one) fails the command, and a failed command ends the script.
        const entry = this.stack.pop();
        if(entry?.type !== action_definition.args[i]){
          abortScriptOnBadArgument(this, action_definition, i, entry?.type);
          return;
        }
        args.push( entry.value );
      } break;
      case NWScriptDataType.ACTION:
        args.push( this.state.pop() );
      break;
      case NWScriptDataType.VECTOR: {
        // : Z on top — pop z, y, x into Vector3(x, y, z).
        const z = this.stack.pop()?.value;
        const y = this.stack.pop()?.value;
        const x = this.stack.pop()?.value;
        args.push(new Vector3(x, y, z));
      } break;
      default:
        //Pop the function variables off the stack after we are done with them
        args.push(this.stack.pop()?.value);
        console.warn('UNKNOWN ARG', action_definition, args);
      break;
    }
  }

  // A command that returns a value always runs; none of the refused ones do.
  if(action_definition.type === NWScriptDataType.VOID && refusesOrder(this.caller, action_definition.name, args)){
    return;
  }

  if(typeof action_definition.action === 'function'){
    const actionValue = action_definition.action.call(this, args);
    if(action_definition.type != NWScriptDataType.VOID){
      if(typeof actionValue == 'undefined' && action_definition.type != NWScriptDataType.OBJECT){
        console.warn(`${action_definition.name} returned undefined`);
      }
      this.stack.push( actionValue, action_definition.type );
    }
  }else{
    console.warn(`NWScript Action ${action_definition.name} not found`, action_definition);
  }


}

/**
 * CALL_LOGANDII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_LOGANDII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  if(this.var1 && this.var2)
    this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
  else
    this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
}

/**
 * CALL_LOGORII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_LOGORII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  if(this.var1 || this.var2)
    this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
  else
    this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
}

/**
 * CALL_INCORII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_INCORII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  this.stack.push( this.var1 | this.var2, NWScriptDataType.INTEGER );
}

/**
 * CALL_EXCORII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_EXCORII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;
  this.stack.push( this.var1 ^ this.var2, NWScriptDataType.INTEGER );
}

/**
 * CALL_BOOLANDII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_BOOLANDII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  this.stack.push( this.var1 & this.var2, NWScriptDataType.INTEGER );
}

/**
 * CALL_EQUAL
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_EQUAL= function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  if(instruction.type == NWScriptDataType.STRUCTURE){
    this.struct2 = [];
    this.struct1 = [];

    const count = instruction.sizeOfStructure / 4;
    //populate structure2's variables
    for(let i = 0; i < count; i++){
      this.struct2.push(this.stack.pop());
    }
    //populate structure1's variables
    for(let i = 0; i < count; i++){
      this.struct1.push(this.stack.pop());
    }

    let areStructuresEqual = true;
    //Check for equality between the structures variables
    for(let i = 0; i < count; i++){
      if(!cellsEqual(this.struct1[i], this.struct2[i])){
        areStructuresEqual = false;
      }
    }

    // console.log('EQUALTT', areStructuresEqual, this.struct1, this.struct2);

    if(areStructuresEqual)
      this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
    else
      this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE

  }else{
    this.var2 = this.stack.pop()?.value;
    this.var1 = this.stack.pop()?.value;

    switch(instruction.type){
      case NWScriptTypes.II:
        if(this.var1 == this.var2)
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.FF:
        if(floatBits(this.var1) === floatBits(this.var2))
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.OO:
        if(this.var1 == this.var2)
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.SS:
        if(this.var1.toLowerCase() == this.var2.toLowerCase())
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.LOCLOC:
        if(this.locationCompare(this.var1, this.var2)){
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        }else{
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//TRUE
        }
      break;
      case NWScriptTypes.EVEV:
        this.stack.push( eventsEqual(this.var1, this.var2) ? NW_TRUE : NW_FALSE, NWScriptDataType.INTEGER );
      break;
      default:
        console.warn('EQUAL: Missing Type', instruction.type);
      break;
    }
  }
}

/**
 * CALL_NEQUAL
 *
 * Constant Type is declared by the next byte x03, x04, x05, x06
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_NEQUAL = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  if(instruction.type == NWScriptDataType.STRUCTURE){
    this.struct2 = [];
    this.struct1 = [];

    const count = instruction.sizeOfStructure / 4;

    //populate structure2's variables
    for(let i = 0; i < count; i++){
      this.struct2.push(this.stack.pop());
    }
    //populate structure1's variables
    for(let i = 0; i < count; i++){
      this.struct1.push(this.stack.pop());
    }

    let areStructuresEqual = true;
    //Check for equality between the structures variables
    for(let i = 0; i < count; i++){
      if(!cellsEqual(this.struct1[i], this.struct2[i])){
        areStructuresEqual = false;
      }
    }

    // console.log('NEQUALTT', !areStructuresEqual, this.struct1, this.struct2);

    if(!areStructuresEqual)
      this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
    else
      this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE

  }else{
    this.var2 = this.stack.pop()?.value;
    this.var1 = this.stack.pop()?.value;

    switch(instruction.type){
      case NWScriptTypes.II:
        if(this.var1 != this.var2)
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.FF:
        if(floatBits(this.var1) !== floatBits(this.var2))
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.OO:
        if(this.var1 != this.var2)
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.SS:
        if(this.var1.toLowerCase() != this.var2.toLowerCase())
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        else
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
      break;
      case NWScriptTypes.LOCLOC:
        if(!this.locationCompare(this.var1, this.var2)){
          this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
        }else{
          this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//TRUE
        }
      break;
      case NWScriptTypes.EVEV:
        this.stack.push( eventsEqual(this.var1, this.var2) ? NW_FALSE : NW_TRUE, NWScriptDataType.INTEGER );
      break;
      default:
        console.warn('NEQUAL: Missing Type', instruction.type);
      break;
    }
  }
}

/**
 * CALL_GEQ
 *
 * Constant Type is declared by the next byte x03, x04, x05, x06
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_GEQ = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  switch(instruction.type){
    case NWScriptTypes.II:
      if(this.var1 >= this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    case NWScriptTypes.FF:
      if(this.var1 >= this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    default:
      console.warn('GEQ: Missing Type', instruction.type);
    break;
  }
}

/**
 * CALL_GT
 *
 * Constant Type is declared by the next byte x03, x04
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_GT = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  switch(instruction.type){
    case NWScriptTypes.II:
      if(this.var1 > this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    case NWScriptTypes.FF:
      if(this.var1 > this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    default:
      console.warn('GT: Missing Type', instruction.type);
    break;
  }
}

/**
 * CALL_LT
 *
 * Constant Type is declared by the next byte 0x03, 0x04
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_LT = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  switch(instruction.type){
    case NWScriptTypes.II:
      if(this.var1 < this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    case NWScriptTypes.FF:
      if(this.var1 < this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    default:
      console.warn('LT: Missing Type', instruction.type);
    break;
  }
}

/**
 * CALL_LEQ
 *
 * Constant Type is declared by the next byte 0x03, 0x04
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_LEQ = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value;
  this.var1 = this.stack.pop()?.value;

  switch(instruction.type){
    case NWScriptTypes.II:
      if(this.var1 <= this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    case NWScriptTypes.FF:
      if(this.var1 <= this.var2)
        this.stack.push( NW_TRUE, NWScriptDataType.INTEGER )//TRUE
      else
        this.stack.push( NW_FALSE, NWScriptDataType.INTEGER )//FALSE
    break;
    default:
      console.warn('LEQ: Missing Type', instruction.type);
    break;
  }
}

/**
 * CALL_SHLEFTII
 *
 * Constant Type is declared by the next byte 0x03, 0x04
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_SHLEFTII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value | 0;
  this.var1 = this.stack.pop()?.value | 0;
  this.stack.push( this.var1 << (this.var2 & 31), NWScriptDataType.INTEGER );
}

/**
 * CALL_SHRIGHTII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_SHRIGHTII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value | 0;
  this.var1 = this.stack.pop()?.value | 0;
  // Negative numbers shift as their magnitude, so the result rounds toward zero: -5 >> 1 is -2.
  const n = this.var2 & 31;
  this.stack.push( this.var1 < 0 ? (-((-this.var1 | 0) >>> n) | 0) : this.var1 >> n, NWScriptDataType.INTEGER );
}

/**
 * CALL_USHRIGHTII
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_USHRIGHTII = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var2 = this.stack.pop()?.value | 0;
  this.var1 = this.stack.pop()?.value | 0;
  // The retail interpreter shifts with the sign kept, despite the name: -8 >>> 1 is -4.
  this.stack.push( this.var1 >> (this.var2 & 31), NWScriptDataType.INTEGER );
}

/**
 * CALL_ADD
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_ADD = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  arithmetic(this, instruction, 'add');
}

/**
 * CALL_SUB
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_SUB = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  arithmetic(this, instruction, 'sub');
}

/**
 * CALL_MUL
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_MUL = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  arithmetic(this, instruction, 'mul');
}

/**
 * CALL_DIV
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_DIV = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  arithmetic(this, instruction, 'div');
}

/**
 * CALL_MOD
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_MOD = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  if(instruction.type !== NWScriptTypes.II) throw new NWScriptVMError('INVALID_INSTRUCTION_TYPE', `mod type ${instruction.type}`);
  const r = this.stack.pop()?.value | 0;
  const l = this.stack.pop()?.value | 0;
  if(r === 0) throw new NWScriptVMError('ZERO_DIVISION_ERROR');
  // INT_MIN % -1 is 0 here; the retail game faults on it, as on INT_MIN / -1.
  if(l === -0x80000000 && r === -1) throw new NWScriptVMError('INTEGER_DIVIDE_FAULT');
  this.stack.push( (l % r) | 0, NWScriptDataType.INTEGER );
}

/**
 * CALL_NEG
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_NEG = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  switch(instruction.type){
    case NWScriptTypes.I:
      this.stack.push( (-this.stack.pop()?.value) | 0, NWScriptDataType.INTEGER );
    break;
    case NWScriptTypes.F:
      this.stack.push( Math.fround(-this.stack.pop()?.value), NWScriptDataType.FLOAT );
    break;
    default:
      throw new NWScriptVMError('INVALID_INSTRUCTION_TYPE', `neg type ${instruction.type}`);
  }
}

/**
 * CALL_COMPI
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_COMPI = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.stack.push( ~this.stack.pop()?.value, NWScriptDataType.INTEGER );
}

/**
 * CALL_MOVSP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_MOVSP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.stack.stack.splice(
    (this.stack.pointer += instruction.offset) / 4, 
    (Math.abs(instruction.offset)/4)
  );
}

/**
 * CALL_STORE_STATEALL
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @deprecated
 */
export const CALL_STORE_STATEALL = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  // Saves a deferred command that resumes `type` bytes on, with no globals and no locals.
  storeDeferredState(this, instruction, instruction.address + instruction.type, 0, 0);
}

/**
 * CALL_JMP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_JMP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.seek = instruction.address + instruction.offset;
}

/**
 * CALL_JSR
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_JSR = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.seek = instruction.address + instruction.offset;
  this.subRoutine = new NWScriptSubroutine(instruction.nextInstr.address);
  this.subRoutines.push( this.subRoutine ); //Where to return to after the subRoutine is done

  if(this.subRoutines.length > 1000)
    throw 'JSR seems to be looping endlessly';
}

/**
 * CALL_JZ
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_JZ = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  const popped = this.stack.pop()?.value;
  if(popped == 0){
    this.seek = instruction.address + instruction.offset;
  }
}

/**
 * CALL_RETN
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_RETN = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  if(!this.subRoutines.length){
    this.subRoutine = undefined;
    this.running = false;
    return;
  }
  
  const subRoutine = this.subRoutines.pop();
  subRoutine.onEnd();

  this.subRoutine = this.subRoutines[this.subRoutines.length - 1];

  if(subRoutine.returnAddress == -1){
    this.seek = null;
  }else{
    this.seek = subRoutine.returnAddress;
  }
}

/**
 * CALL_DESTRUCT
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_DESTRUCT = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  //retrieve the elements to save from the stack by popping them off of the stack
  const elements = this.stack.stack.splice(
    //offset of the first element to retrieve
    ( ( this.stack.pointer - instruction.sizeToDestroy ) + instruction.offsetToSaveElement ) / 4,
    //count of elements to save
    instruction.sizeOfElementToSave / 4
  );
  //push the saved elements back onto the stack
  this.stack.stack.push(
    //the spread operator (...) merges the returned array elements back onto the stack array instead
    //of pushing the array itself back onto the stack
    ...elements
  );
  
  //destroy the remaing elements off the stack
  this.stack.stack.splice(
    //offset of the first element to destroy
    ( this.stack.pointer - instruction.sizeToDestroy ) / 4,
    //count of elements to destroy
    ( instruction.sizeToDestroy - instruction.sizeOfElementToSave ) / 4
  )
  
  //Adjust the stack pointer accoringly
  this.stack.pointer -= (instruction.sizeToDestroy - instruction.sizeOfElementToSave);
}

/**
 * CALL_NOTI
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_NOTI = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  if(!this.stack.pop()?.value)
    this.stack.push(NW_TRUE, NWScriptDataType.INTEGER);//TRUE
  else
    this.stack.push(NW_FALSE, NWScriptDataType.INTEGER)//FALSE
}

/**
 * CALL_DECISP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_DECISP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var1 = (this.stack.getAtPointer( instruction.offset));
  stepInteger(this.var1, instruction, -1);
}

/**
 * CALL_INCISP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_INCISP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var1 = (this.stack.getAtPointer( instruction.offset));
  stepInteger(this.var1, instruction, +1);
}

/**
 * CALL_JNZ
 *
 * I believe this is used in SWITCH statements
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_JNZ = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  const jnzTOS = this.stack.pop()?.value;
  if(jnzTOS != 0){
    this.seek = instruction.address + instruction.offset;
  }
}

/**
 * CALL_CPDOWNBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_CPDOWNBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.stack.copyTopTo( (this.stack.basePointer + instruction.offset) / 4, instruction.size );
}

/**
 * CALL_CPTOPBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_CPTOPBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  const elements = this.stack.copyAtBasePointer( instruction.offset, instruction.size );
  if(elements.length == (instruction.size / 4)){
    this.stack.stack.push( ...elements );
    this.stack.pointer += instruction.size;
  }else{
    throw new Error(`CPTOPBP: copy size miss-match, expected: ${instruction.size} | received: ${elements.length*4}`);
  }
}

/**
 * CALL_DECIBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_DECIBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var1 = (this.stack.getAtBasePointer( instruction.offset));
  stepInteger(this.var1, instruction, -1);
}

/**
 * CALL_INCIBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_INCIBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.var1 = (this.stack.getAtBasePointer( instruction.offset));
  stepInteger(this.var1, instruction, +1);
}

/**
 * CALL_SAVEBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_SAVEBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.stack.saveBP();
}

/**
 * CALL_RESTOREBP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_RESTOREBP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  this.stack.restoreBP();
}

/**
 * CALL_STORE_STATE
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/**
 * Saves the code after a STORE_STATE or STORE_STATEALL as a deferred command for the next
 * action argument (DelayCommand, AssignCommand, ActionDoCommand), with `globalBytes` of
 * globals and `localBytes` of locals.
 */
function storeDeferredState(script: NWScriptInstance, instruction: NWScriptInstruction, resumeAddress: number, globalBytes: number, localBytes: number){
  const state: INWScriptStoreState = {
    offset: resumeAddress,
    base:   [], //script.stack.stack.slice(0, (instr.bpOffset/4)),
    local:  [], //script.stack.stack.slice(script.stack.stack.length-(instr.spOffset/4), script.stack.stack.length)
    instr:  instruction,
    script: script.nwscript.newInstance()
  };

  //console.log('STORE_STATE', script.stack.stack.length, script.stack.basePointer);
  state.script.address = state.offset;
  state.script.offset = state.offset;
  state.script.nwscript = script.nwscript;
  state.script.isStoreState = true;
  state.script.name = script.name;
  state.script.prevByteCode = 0;
  //state.script.Definition = script.Definition;
  state.script.subRoutines = [];

  // The deferred block sees only what the instruction saves: bpOffset bytes of
  // globals under BP and spOffset bytes of locals under SP, rebased so BP sits
  // on top of the globals. Copying the whole stack let a self-requeueing
  // ActionDoCommand / DelayCommand loop inherit every earlier iteration's
  // stack, growing without bound.
  const stack = script.stack;
  if(Number.isFinite(globalBytes) && Number.isFinite(localBytes)){
    const bpIndex = stack.basePointer / 4;
    const spIndex = stack.pointer / 4;
    const globals = stack.stack.slice(Math.max(0, bpIndex - Math.max(0, globalBytes / 4)), bpIndex);
    const locals = stack.stack.slice(Math.max(bpIndex, spIndex - Math.max(0, localBytes / 4)), spIndex);
    state.script.stack.stack = globals.concat(locals).map((cell) => cell.clone());
    state.script.stack.basePointer = globals.length * 4;
    state.script.stack.pointer = (globals.length + locals.length) * 4;
  }else{
    state.script.stack.stack = stack.stack.map((cell) => cell.clone());
    state.script.stack.basePointer = stack.basePointer;
    state.script.stack.pointer = stack.pointer;
  }
  state.script.caller = script.caller;
  state.script.moduleSelf = script.moduleSelf;
  state.script.copyOwnerFrom(script);
  state.script.enteringObject = script.enteringObject;
  state.script.listenPatternNumber = script.listenPatternNumber;
  state.script.listenPatternSpeaker = script.listenPatternSpeaker;
  state.script.scriptVar = script.scriptVar;
  // DelayCommand / ActionDoCommand must keep GetSpellId / talent context
  state.script.talent = script.talent;
  state.script.lastSpell = script.lastSpell;
  state.script.lastSpellCaster = script.lastSpellCaster;
  state.script.lastSpellAttacker = script.lastSpellAttacker;
  state.script.lastSpellHarmful = script.lastSpellHarmful;
  state.script.objectInShapeResults = script.objectInShapeResults;
  script.state.push(state);
  // The deferred block consumes only the states it stores itself.
  state.script.state = [];


}

export const CALL_STORE_STATE = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  storeDeferredState(this, instruction, instruction.nextInstr.nextInstr.address, instruction.bpOffset, instruction.spOffset);
}

/**
 * CALL_NOP
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const CALL_NOP = function( this: NWScriptInstance, instruction: NWScriptInstruction ){
  // Neither game's interpreter handles opcode 0x2D: it stops the script like any unknown opcode.
  throw new NWScriptVMError('UNKNOWN_INSTRUCTION', 'NOP');
}
