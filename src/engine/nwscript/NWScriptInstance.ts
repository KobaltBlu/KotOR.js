import { ScriptHook } from "@core/enums/module/ScriptHook";
import { isMultiplayerGuest, isRemotelyPlayed } from "@engine/multiplayer/multiplayerRole";
import { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { DebuggerState } from "@engine/enums/server/DebuggerState";
import { IPCDataType } from "@engine/enums/server/ipc/IPCDataType";
import { IPCMessageType } from "@engine/enums/server/ipc/IPCMessageType";
import type { EventTimedEvent } from "@engine/events";
import { GameState } from "@engine/runtime/GameState";
import { queueEvent } from "@engine/events/queueEvent";
import type { IPerceptionInfo } from "@engine/interface/engine/IPerceptionInfo";
import type { INWScriptStoreState } from "@engine/interface/nwscript/INWScriptStoreState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { DLGObject } from "@engine/dialog/DLGObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import type { TalentObject, TalentSpell } from "@engine/talents";
import type { NWScript } from "@engine/nwscript/NWScript";
import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import { NWScriptStack } from "@engine/nwscript/NWScriptStack";
import type { NWScriptStackVariable } from "@engine/nwscript/NWScriptStackVariable";
import type { NWScriptSubroutine } from "@engine/nwscript/NWScriptSubroutine";
import { BitWise } from "@core/utility/BitWise";
import { noteScriptRun } from "@engine/controls/scriptInputHold";
import { getInstructionHandler } from "@engine/nwscript/instructionHandlers";
import { NWScriptVMError } from "@engine/nwscript/NWScriptVMError";

const AI_HOOKS: ReadonlySet<string> = new Set([
  ScriptHook.CreatureOnHeartbeat, ScriptHook.CreatureOnNotice, ScriptHook.CreatureOnEndRound,
  ScriptHook.CreatureOnAttacked, ScriptHook.CreatureOnDamaged, ScriptHook.CreatureOnBlocked,
]);

/**
 * NWScriptInstance class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file NWScriptInstance.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class NWScriptInstance {
  /**
   * The retail limit: a script stops (TOO_MANY_INSTRUCTIONS) on its 131072nd instruction. The
   * count is shared with any script it runs through ExecuteScript, and starts again for each
   * outermost script and each deferred command.
   */
  static maxInstructionsPerRun = 0x1ffff;
  static instructionsRan = 0;
  /** How many scripts are running inside one another right now. */
  static runDepth = 0;
  /** A script that would run inside this many others isn't started. */
  static maxNestedScripts = 8;
  /** The call stack is shared by the scripts running inside one another and must stay below this. */
  static maxCallStackSize = 128;
  /** The script running inside all the others. */
  private static innermost: NWScriptInstance | undefined;
  /**
   * TSL: the numbers and text a conversation gives its scripts. There is one set for the whole
   * game, so delayed commands and any other script read the values given last.
   */
  static params: number[] = [0, 0, 0, 0, 0];
  static paramString = '';
  uuid: string = crypto.randomUUID();
  parentUUID: string;
  name: string;
  instructions: Map<number, NWScriptInstruction> = new Map();
  globalCache: any = null;
  _disposed: boolean = false;
  isStoreState: boolean = false;
  nwscript: NWScript;
  caller: GameObject;
  /** Debugger: engine object id of owner / OBJECT_SELF (-1 if unassigned). */
  ownerObjectId: number = -1;
  ownerTag: string = '';
  ownerLabel: string = '';
  /** Debugger: OverviewObjectKind-compatible string. */
  ownerKind: string = '';
  /** GFF event slot key (e.g. ScriptHeartbeat) when known. */
  scriptKey: string = '';
  /**
   * A module event script. The game runs these as the module itself; here the
   * area stands in as the caller, so OBJECT_SELF in such a script means the
   * module.
   */
  moduleSelf: boolean = false;
  scriptVar: number;
  subRoutines: NWScriptSubroutine[] = [];
  private callStackBase = 0;
  subRoutine: NWScriptSubroutine;
  state: INWScriptStoreState[] = [];
  var1: any;
  var2: any;
  var3: any;
  struct1: NWScriptStackVariable[] = [];
  struct2: NWScriptStackVariable[] = [];
  verified: boolean;
  stack: NWScriptStack = new NWScriptStack();
  delayCommands: EventTimedEvent[] = [];
  address: number;
  offset: number;
  
  lastPerceived: IPerceptionInfo;

  lastSpeaker: GameObject;
  object: GameObject;

  running: boolean = false;
  currentInstruction: NWScriptInstruction;
  prevByteCode: number;
  seek: number;

  enteringObject: GameObject;
  exitingObject: GameObject;

  //ListenPattern
  listenPatternNumber: number = -1;
  listenPatternSpeaker: GameObject = undefined;
  conversation: DLGObject;

  talent: TalentObject;

  //Spell
  lastSpellCaster: GameObject;
  lastSpellAttacker: GameObject;
  lastSpell: TalentSpell;
  lastSpellHarmful: boolean;

  lastDisturbed: GameObject;

  //MiniGame
  mgFollower: GameObject;
  mgObstacle: GameObject;
  mgBullet: GameObject;

  //ITERATE POINTERS
  objectInventoryIndex: Map<number, number> = new Map<number, number>();
  creatureAttackerIndex: Map<number, number> = new Map<number, number>();
  objectInSphapeIndex: Map<number, number> = new Map<number, number>();
  objectInShapeResults: GameObject[] = [];

  breakPoints: Map<number, boolean> = new Map<number, boolean>();
  /** True while halted at a debugger breakpoint / step; Cleared when run completes. */
  suspended: boolean = false;
  /** Return addresses for debugger call-stack display (filled on UpdateScriptState). */
  debugCallStack: number[] = [];
  /** Breakpoint map version — bump to force UI remount of gutters. */
  breakPointVersion: number = 0;
  /**
   * When true, dispose after this run completes (re-entrant ExecuteScript clones).
   * Object slot instances and the shared execute runner leave this false.
   */
  disposeAfterRun: boolean = false;

  #eventListener: { [key: string]: Function[] } = {};

  constructor( instructions: Map<number, NWScriptInstruction> ){
    this.instructions = instructions;
    this.talent = undefined;

    this.init();
    this.globalCache = null;
    this._disposed = false;
  }

  newInstance(){
    return this.nwscript.newInstance();
  }

  /**
   * Adds an event listener to the debugger.
   * @param event The event to listen for.
   * @param listener The listener to add.
   */
  addEventListener(event: string, listener: Function) {
    if(!Array.isArray(this.#eventListener[event])) {
      this.#eventListener[event] = [];
    }
    if(typeof listener !== 'function') return;
    const index = this.#eventListener[event].indexOf(listener);
    if(index == -1) {
      this.#eventListener[event].push(listener);
    }
  }

  /**
   * Removes an event listener from the debugger.
   * @param event The event to remove the listener from.
   * @param listener The listener to remove.
   */
  removeEventListener(event: string, listener: Function) {
    if(!Array.isArray(this.#eventListener[event])) {
      this.#eventListener[event] = [];
    }
    const index = this.#eventListener[event].indexOf(listener);
    if(index >= 0) {
      this.#eventListener[event].splice(index, 1);
    }
  }

  /**
   * Dispatches an event to the debugger.
   * @param event The event to dispatch.
   * @param args The arguments to pass to the event.
   */
  dispatchEvent(event: string, ...args: any) {
    if(!Array.isArray(this.#eventListener[event])) {
      return;
    }
    this.#eventListener[event].forEach((listener: Function) => listener(...args));
  }

  toggleBreakpoint(address: number){
    if(!this.breakPoints.has(address)) {
      this.setBreakpoint(address);
    }else{
      this.removeBreakpoint(address);
    }
  }

  setBreakpoint(address: number){
    if(!this.breakPoints.has(address)) {  
      this.breakPoints.set(address, true);
      this.breakPointVersion++;
      this.dispatchEvent('breakpoint', address, true);
    }
  }

  removeBreakpoint(address: number){
    if(this.breakPoints.has(address)) {  
      this.breakPoints.delete(address);
      this.breakPointVersion++;
      this.dispatchEvent('breakpoint', address, false);
    }
  }

  clearBreakpoints(){
    const addresses = [...this.breakPoints.keys()];
    for(const address of addresses){
      this.removeBreakpoint(address);
    }
  }

  packCallStackForDebugger(): Uint8Array {
    const frames = this.subRoutines.map((sub) => sub.returnAddress);
    const data = new Uint8Array(4 + frames.length * 4);
    const view = new DataView(data.buffer);
    view.setInt32(0, frames.length, true);
    for(let i = 0; i < frames.length; i++){
      view.setInt32(4 + i * 4, frames[i], true);
    }
    return data;
  }

  static unpackCallStackFromDebugger(data: Uint8Array): number[] {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const count = view.getInt32(0, true);
    const frames: number[] = [];
    for(let i = 0; i < count; i++){
      frames.push(view.getInt32(4 + i * 4, true));
    }
    return frames;
  }
  
  sendToDebugger(type: IPCMessageType){
    if(!GameState.debugMode) return;
    if(type == IPCMessageType.UpdateScriptOwner){
      const ipcMessage = new GameState.Debugger.IPCMessage(type);
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.uuid));
      this.appendOwnerParams(ipcMessage);
      GameState.Debugger.send(ipcMessage);
      return;
    }
    const ipcMessage = new GameState.Debugger.IPCMessage(type);
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.uuid));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.parentUUID));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.nwscript?.name));
    if(type == IPCMessageType.CreateScript && !!this.nwscript){
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.INTEGER, this.nwscript?.progSize));
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.VOID, this.nwscript?.code));
      this.appendOwnerParams(ipcMessage);
    }
    if(type == IPCMessageType.UpdateScriptState){
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.INTEGER, this.currentInstruction.address));
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.VOID, this.stack.saveForDebugger()));
      ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.VOID, this.packCallStackForDebugger()));
    }
    GameState.Debugger.send(ipcMessage);
  }

  private appendOwnerParams(ipcMessage: { addParam: (param: any) => void }){
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.INTEGER, this.ownerObjectId | 0));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.ownerTag || ''));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.ownerLabel || ''));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.ownerKind || ''));
    ipcMessage.addParam(new GameState.Debugger.IPCMessageParam(IPCDataType.STRING, this.scriptKey || ''));
  }

  /** Copy owner/slot metadata from another instance (e.g. template → child). */
  copyOwnerFrom(source: NWScriptInstance){
    if(!source){ return; }
    this.ownerObjectId = source.ownerObjectId;
    this.ownerTag = source.ownerTag;
    this.ownerLabel = source.ownerLabel;
    this.ownerKind = source.ownerKind;
    this.scriptKey = source.scriptKey;
    if(source.caller){
      this.caller = source.caller;
    }
  }

  /**
   * Bind this instance to an owning GameObject (and optional GFF script slot),
   * then push UpdateScriptOwner to the debugger.
   */
  bindOwner(obj: any, scriptKey?: string){
    this.setCaller(obj, scriptKey, true);
  }

  /** Resolve owner snapshot from live caller + scripts map (late debugger attach). */
  refreshOwnerFromLiveState(){
    if(this.caller){
      this.applyOwnerSnapshot(this.caller, this.scriptKey || undefined);
    }else{
      this.clearOwnerSnapshot();
    }
  }

  private clearOwnerSnapshot(){
    this.ownerObjectId = -1;
    this.ownerTag = '';
    this.ownerLabel = '';
    this.ownerKind = '';
  }

  private lookupScriptKeyOnObject(obj: any): string {
    if(!obj?.scripts || typeof obj.scripts !== 'object'){ return this.scriptKey || ''; }
    for(const key of Object.keys(obj.scripts)){
      const inst = obj.scripts[key];
      if(!inst){ continue; }
      if(inst === this || inst.uuid === this.uuid){ return key; }
      // Template match: this instance was spawned from the slot template.
      if(this.parentUUID && inst.uuid === this.parentUUID){ return key; }
      if(this.name && inst.name === this.name && inst.uuid && !this.scriptKey){
        // Prefer exact uuid/parent match; fall through.
      }
    }
    // Second pass: match by shared nwscript name when this is the stored template.
    for(const key of Object.keys(obj.scripts)){
      const inst = obj.scripts[key];
      if(inst === this){ return key; }
    }
    return this.scriptKey || '';
  }

  private resolveOwnerKind(obj: any): string {
    if(!obj){ return ''; }
    const ot = obj.objectType;
    if(ot == null){ return 'other'; }
    if(BitWise.InstanceOf(ot, GameObjectType.Creature) || BitWise.InstanceOf(ot, GameObjectType.PlayerCharacter)){
      const party = GameState.PartyManager?.party || [];
      if(party.includes(obj)){ return 'party'; }
      return 'creature';
    }
    if(BitWise.InstanceOf(ot, GameObjectType.Door)) return 'door';
    if(BitWise.InstanceOf(ot, GameObjectType.Placeable)) return 'placeable';
    if(BitWise.InstanceOf(ot, GameObjectType.Trigger)) return 'trigger';
    if(BitWise.InstanceOf(ot, GameObjectType.Waypoint)) return 'waypoint';
    if(BitWise.InstanceOf(ot, GameObjectType.Sound)) return 'sound';
    if(BitWise.InstanceOf(ot, GameObjectType.Store)) return 'store';
    if(BitWise.InstanceOf(ot, GameObjectType.Encounter)) return 'encounter';
    if(BitWise.InstanceOf(ot, GameObjectType.Item)) return 'item';
    if(BitWise.InstanceOf(ot, GameObjectType.Area)) return 'area';
    if(BitWise.InstanceOf(ot, GameObjectType.AreaEffect)) return 'other';
    return 'other';
  }

  private resolveOwnerLabel(obj: any): string {
    if(!obj){ return ''; }
    const name = typeof obj.getName === 'function' ? obj.getName() : undefined;
    if(typeof name === 'string' && name.trim()){ return name; }
    const tag = typeof obj.getTag === 'function' ? obj.getTag() : (obj.tag || '');
    if(tag){ return String(tag); }
    return obj.templateResRef || obj.name || 'object';
  }

  applyOwnerSnapshot(obj: any, scriptKey?: string){
    if(!obj){
      this.clearOwnerSnapshot();
      if(scriptKey != null && scriptKey !== ''){ this.scriptKey = scriptKey; }
      return;
    }
    const id = obj.id;
    this.ownerObjectId = (typeof id === 'number' && !Number.isNaN(id)) ? id : -1;
    this.ownerTag = (typeof obj.getTag === 'function' ? obj.getTag() : obj.tag) || '';
    this.ownerLabel = this.resolveOwnerLabel(obj);
    this.ownerKind = this.resolveOwnerKind(obj);
    if(scriptKey != null && scriptKey !== ''){
      this.scriptKey = scriptKey;
    }else if(!this.scriptKey){
      this.scriptKey = this.lookupScriptKeyOnObject(obj);
    }
  }

  //Dispose of this NWScriptInstance and any currently running code so it can hopefully be garbage collected
  dispose(){
    if(this._disposed) return;
    this._disposed = true;

    this.sendToDebugger(IPCMessageType.DestroyScript);

    if(this.nwscript){
      const idx = this.nwscript.instances.indexOf(this);
      if(idx >= 0){
        this.nwscript.instances.splice(idx, 1);
      }
      this.nwscript.instanceUUIDMap.delete(this.uuid);
      if(this.nwscript.executeInstance === this){
        this.nwscript.executeInstance = undefined;
      }
    }

    this.instructions = undefined;
    this.init({ preserveOwner: false });
    this.dispatchEvent('dispose', this.uuid);
  }

  /**
   * Clear transient execution + event context so the next run is not polluted.
   * Preserves identity (uuid/name/nwscript/instructions) and, for long-lived slot
   * / execute-runner instances, owner snapshot + scriptKey.
   */
  init(options: { preserveOwner?: boolean } = {}){
    const preserveOwner = options.preserveOwner ?? (!this.isStoreState && !this.disposeAfterRun);
    const savedScriptKey = preserveOwner ? this.scriptKey : '';
    const savedOwner = preserveOwner ? {
      caller: this.caller,
      ownerObjectId: this.ownerObjectId,
      ownerTag: this.ownerTag,
      ownerLabel: this.ownerLabel,
      ownerKind: this.ownerKind,
    } : undefined;

    this.caller = undefined;
    this.scriptVar = 0;
    this.clearOwnerSnapshot();
    this.scriptKey = '';

    this.subRoutines = [];
    this.subRoutine = undefined;
    this.suspended = false;
    this.debugCallStack = [];
    this.running = false;

    this.enteringObject = undefined;
    this.exitingObject = undefined;
    this.listenPatternNumber = -1;
    this.listenPatternSpeaker = undefined;
    this.conversation = undefined;

    this.state = [];
    this.delayCommands = [];

    this.var1 = undefined;
    this.var2 = undefined;
    this.var3 = undefined;
    this.struct1 = undefined;
    this.struct2 = undefined;

    this.verified = false;

    this.lastPerceived = undefined;
    this.lastSpeaker = undefined;
    this.object = undefined;
    this.talent = undefined;
    this.lastSpellCaster = undefined;
    this.lastSpellAttacker = undefined;
    this.lastSpell = undefined;
    this.lastSpellHarmful = undefined;
    this.lastDisturbed = undefined;

    this.currentInstruction = undefined;
    this.prevByteCode = undefined;
    this.seek = undefined;
    this.address = undefined;
    this.offset = undefined;
    this.parentUUID = undefined;

    if(this.stack instanceof NWScriptStack)
      this.stack.dispose();

    this.objectInventoryIndex.clear()
    this.creatureAttackerIndex.clear()
    this.objectInSphapeIndex.clear()
    this.objectInShapeResults = [];

    this.mgBullet = undefined;
    this.mgFollower = undefined;
    this.mgObstacle = undefined;

    if(savedOwner){
      this.scriptKey = savedScriptKey || '';
      this.caller = savedOwner.caller;
      this.ownerObjectId = savedOwner.ownerObjectId;
      this.ownerTag = savedOwner.ownerTag;
      this.ownerLabel = savedOwner.ownerLabel;
      this.ownerKind = savedOwner.ownerKind;
    }
  }

  /**
   * Reset execution machinery at the start of run(). Does not clear event-context
   * fields callers may have set immediately before run (lastPerceived, lastSpell*, …).
   * Those are cleared by init() at the end of the previous run.
   *
   * Callers must set event fields before run(); resetForRun only rebuilds the stack
   * and iteration indexes so a reused slot cannot keep prior STORE_STATE / stack residue.
   */
  resetForRun(){
    this.subRoutines = [];
    this.subRoutine = undefined;
    this.suspended = false;
    this.debugCallStack = [];
    this.running = false;

    if(this.stack instanceof NWScriptStack){
      this.stack.dispose();
    }
    this.stack = new NWScriptStack();
    this.state = [];
    this.delayCommands = [];

    this.var1 = undefined;
    this.var2 = undefined;
    this.var3 = undefined;
    this.struct1 = undefined;
    this.struct2 = undefined;
    this.verified = false;

    this.objectInventoryIndex = new Map<number, number>();
    this.creatureAttackerIndex = new Map<number, number>();
    this.objectInSphapeIndex = new Map<number, number>();
    this.objectInShapeResults = [];
  }

  setCaller(obj: any, scriptKey?: string, notifyDebugger = true){
    this.caller = obj;
    if(typeof this.caller == 'number'){
      this.caller = GameState.GameObjectManager.GetObjectById(this.caller);
    }
    this.applyOwnerSnapshot(this.caller, scriptKey);
    if(notifyDebugger){
      this.sendToDebugger(IPCMessageType.UpdateScriptOwner);
    }
  }

  getSpellId(){
    if(!this.talent){ return -1; }
    return this.talent.id;
  }

  run(caller: any = null, scriptVar = 0){
    // The AI scripts would take a guest's character over from them.
    if(AI_HOOKS.has(this.scriptKey) && isRemotelyPlayed(caller)) return;
    noteScriptRun(this.name, GameState.GameKey);
    this.resetForRun();
    this.setCaller(caller, this.scriptKey || undefined, true);
    this.scriptVar = scriptVar;

    if(this.globalCache != null){
      //I'm trying to cache instructions from the global scope so they are not processed again when the script is run again.
      //Need to test the performance impact to see if it helps
      //this.caller = this.globalCache.caller;
      this.enteringObject = this.globalCache.enteringObject;
      this.subRoutines = this.globalCache.subRoutines.slice();

      this.stack.basePointer = this.globalCache.stack.basePointer;
      this.stack.pointer = this.globalCache.stack.pointer;
      this.stack.stack = this.globalCache.stack.stack.map((cell: NWScriptStackVariable) => cell.clone());
      
      this.seekTo(this.globalCache.instr.address);
      return this.runScript();
    }else{
      this.seekTo(0);
      return this.runScript();
    }
  }

  getReturnValue(){
    //For some reason this is needed for some conditional scripts because the stack pointer is getting set back too far could be a problem with MOVSP?
    try{
      if(this.stack.stack[-1] ? true : false){
        let _ret = (this.stack.stack[-1]);
        delete this.stack.stack[-1];
        return _ret.value ? 1 : 0;
      }else if(this.stack.stack.length){
        let _ret = (this.stack.pop());
        return _ret.value ? 1 : 0;
      }else{
        return false;
      }
    }catch(e){
      console.error(e, this);
    }
  }

  getInstrAtOffset( offset: number ){
    return this.instructions.get(offset);
  }

  seekTo(address: number){
    this.seek = address;
    this.currentInstruction = this.getInstrAtOffset(address);
  }

  /**
   * Execute bytecode until end, or until a debugger halt.
   *
   * When halted at a breakpoint / step, returns early without flushing DelayCommands or
   * calling init. Sync callers still receive undefined for that early return — a full
   * async invocation rewrite is required to hold the original caller's return value.
   */
  runScript(ignoreBreakPoint: boolean = false){
    // Scripts run on the host only; guests are shown what they did.
    if(isMultiplayerGuest()) return;
    let executionHalted = false;
    let stepOneInstruction = false;
    let stepOverDepth: number | undefined;
    let stepOutDepth: number | undefined;

    const dbgState = GameState.Debugger.state;
    if(GameState.debugMode){
      if(dbgState == DebuggerState.InstructionStepOver){
        stepOneInstruction = true;
      }else if(dbgState == DebuggerState.InstructionStepInto){
        stepOneInstruction = true;
      }else if(dbgState == DebuggerState.InstructionStepOut){
        stepOutDepth = this.subRoutines.length;
      }
    }

    this.running = true;
    
    //If the currentInstruction is empty start at the first instruction
    if(!this.currentInstruction){
      this.currentInstruction = this.getInstrAtOffset( 0 );
    }

    // Preserve DelayCommands when resuming a suspended debug halt.
    if(!this.suspended && !ignoreBreakPoint){
      this.delayCommands = [];
    }

    const resuming = this.suspended || ignoreBreakPoint;
    if(this.isStoreState && !resuming) this.stack.resolveObjects();
    if(NWScriptInstance.runDepth >= NWScriptInstance.maxNestedScripts && !resuming){
      console.warn('[NWScript VM] script not started', { script: this.name, error: new NWScriptVMError('TOO_MANY_SCRIPTS').message });
      this.init();
      if(this.isStoreState || this.disposeAfterRun) this.dispose();
      return 0;
    }
    if(NWScriptInstance.runDepth === 0 && !resuming){
      NWScriptInstance.instructionsRan = 0;
    }
    NWScriptInstance.runDepth++;
    const outerScript = NWScriptInstance.innermost;
    this.callStackBase = outerScript ? outerScript.callStackSize() : 0;
    NWScriptInstance.innermost = this;
    let failed = false;
    // Errors that stop the script as the retail interpreter does; it leaves no return value.
    const stopWithError = (error: NWScriptVMError) => {
      console.warn('[NWScript VM] script stopped', {
        script: this.name,
        address: this.currentInstruction?.address,
        caller: (this.caller as any)?.tag,
        error: error.message,
      });
      failed = true;
      this.running = false;
    };
    try{
    while(this.running && !this._disposed){

      if(++NWScriptInstance.instructionsRan > NWScriptInstance.maxInstructionsPerRun){
        stopWithError(new NWScriptVMError('TOO_MANY_INSTRUCTIONS'));
        break;
      }

      if(this.currentInstruction)
        this.prevByteCode = this.currentInstruction.code;

      if(this.seek != null){
        this.seekTo(this.seek);
        this.seek = null;
      }

      if(!this.currentInstruction) break;

      this.address = this.currentInstruction.address;

      /**
       * If we are in debug mode and the current instruction has a breakpoint, kill the script and send the state to the debugger
       */
      if(GameState.debugMode && (this.breakPoints.get(this.currentInstruction.address) && !ignoreBreakPoint) && !stepOneInstruction){
        this.haltForDebugger();
        executionHalted = true;
        break;
      }

      const depthBefore = this.subRoutines.length;
      const isJsr = this.currentInstruction.code === 0x1E; // OP_JSR
      if(
        GameState.debugMode &&
        dbgState == DebuggerState.InstructionStepOver &&
        isJsr &&
        stepOverDepth === undefined &&
        stepOneInstruction
      ){
        // True step-over: run the callee until we return to this depth.
        stepOverDepth = depthBefore;
        stepOneInstruction = false;
      }

      /**
       * Run the current instruction's logic function
       */
      try{
        getInstructionHandler(this.currentInstruction.code).call(this, this.currentInstruction);
      }catch(error){
        if(error instanceof NWScriptVMError){
          stopWithError(error);
          break;
        }
        console.error('[NWScript VM] instruction failed', {
          script: this.name,
          address: this.currentInstruction.address,
          opcode: this.currentInstruction.codeName || this.currentInstruction.code,
          pointer: this.stack?.pointer,
          stackLength: this.stack?.stack?.length,
          storedStates: this.state?.length,
          error,
        });
        // One faulty script or command must not take down whatever started the script.
        failed = true;
        this.running = false;
        break;
      }

      const depthAfter = this.subRoutines.length;

      /**
       * Debugger step modes
       */
      if(GameState.debugMode){
        let shouldPause = false;
        if(stepOneInstruction){
          shouldPause = true;
          stepOneInstruction = false;
        }else if(stepOverDepth !== undefined && depthAfter <= stepOverDepth){
          shouldPause = true;
          stepOverDepth = undefined;
        }else if(stepOutDepth !== undefined && depthAfter < stepOutDepth){
          shouldPause = true;
          stepOutDepth = undefined;
        }

        if(shouldPause){
          if(this.seek){
            GameState.Debugger.currentInstruction = this.getInstrAtOffset(this.seek);
          }else{
            GameState.Debugger.currentInstruction = this.currentInstruction.nextInstr;
          }
          if(GameState.Debugger.currentInstruction){
            this.haltForDebugger(GameState.Debugger.currentInstruction);
          }else{
            // Fell off end after step — treat as normal completion path below
            this.suspended = false;
            GameState.Debugger.state = DebuggerState.Idle;
            GameState.Debugger.currentScript = undefined as any;
            GameState.Debugger.currentInstruction = undefined as any;
          }
          if(this.suspended){
            executionHalted = true;
            break;
          }
        }
      }

      // The instruction may have disposed this instance (its owner was torn
      // down mid-run); there is nothing left to step to.
      if(this._disposed || !this.currentInstruction) break;
      this.currentInstruction = this.currentInstruction.nextInstr;
      ignoreBreakPoint = false;
    }
    }finally{
      NWScriptInstance.runDepth--;
      NWScriptInstance.innermost = outerScript;
    }

    //Stop early if disposed or execution was halted
    if(this._disposed || executionHalted)
      return;

    this.suspended = false;
    const returnValue = failed ? 0 : this.getReturnValue();

    /**
     * Add DelayCommand actions to the module's EventQueue
     */
    for(let i = 0, len = this.delayCommands.length; i < len; i++){
      queueEvent(GameState.module.eventQueue, this.delayCommands[i]);
    }

    /**
     * Reset the script state by reinitializing it
     */
    this.init();

    /**
     * StoreState clones and re-entrant ExecuteScript instances are one-shot.
     */
    if(this.isStoreState || this.disposeAfterRun){
      this.dispose();
    }

    return returnValue;
  }

  private haltForDebugger(instruction = this.currentInstruction){
    this.suspended = true;
    this.running = false;
    GameState.Debugger.currentScript = this;
    GameState.Debugger.currentInstruction = instruction;
    GameState.Debugger.state = DebuggerState.Paused;
    this.seek = instruction?.address ?? this.address;
    this.sendToDebugger(IPCMessageType.UpdateScriptState);
  }

  executeScript(instance: NWScriptInstance, parentInstance: NWScriptInstance, args: any[] = []){
    //console.log('executeScript', args);
    // instance.name = parentInstance.name;
    instance.parentUUID = parentInstance.uuid;
    // The instance is used again and again, for one event after another.
    instance.scriptKey = parentInstance.scriptKey;
    instance.lastPerceived = parentInstance.lastPerceived;
    instance.listenPatternNumber = parentInstance.listenPatternNumber;
    instance.listenPatternSpeaker = parentInstance.listenPatternSpeaker;
    instance.conversation = parentInstance.conversation;
    instance.lastSpeaker = parentInstance.lastSpeaker;
    instance.lastSpellCaster = parentInstance.lastSpellCaster;
    instance.lastSpellAttacker = parentInstance.lastSpellAttacker;
    instance.lastSpell = parentInstance.lastSpell;
    instance.lastSpellHarmful = parentInstance.lastSpellHarmful;
    instance.lastDisturbed = parentInstance.lastDisturbed;
    instance.mgFollower = parentInstance.mgFollower;
    instance.mgObstacle = parentInstance.mgObstacle;
    instance.mgBullet = parentInstance.mgBullet;
    instance.talent = parentInstance.talent;
    instance.enteringObject = parentInstance.enteringObject;
    instance.exitingObject = parentInstance.exitingObject;
    if(args[2] !== undefined) GameState.runScriptVar = args[2];
    return instance.run( args[1], args[2] );
  }

  /** Call stack entries in use: one for each running script and one for each open function call. */
  callStackSize(){
    return this.callStackBase + 1 + this.subRoutines.length;
  }

  hasCallStackRoom(){
    return this.callStackSize() < NWScriptInstance.maxCallStackSize;
  }

  pushVectorToStack(vector: {x: number, y: number; z: number}){
    //Push Z to the stack
    this.stack.push(vector.z || 0.0, NWScriptDataType.FLOAT);
    //Push Y to the stack
    this.stack.push(vector.y || 0.0, NWScriptDataType.FLOAT);
    //Push X to the stack
    this.stack.push(vector.x || 0.0, NWScriptDataType.FLOAT);
  }

  setScriptParam(idx = 1, value = 0){
    switch(idx){
      case 2:
        NWScriptInstance.params[1] = value;
      break;
      case 3:
        NWScriptInstance.params[2] = value;
      break;
      case 4:
        NWScriptInstance.params[3] = value;
      break;
      case 5:
        NWScriptInstance.params[4] = value;
      break;
      default:
        NWScriptInstance.params[0] = value;
      break;
    }
  }

  setScriptStringParam(value=''){
    NWScriptInstance.paramString = value;
  }

  saveEventSituation(){
    // SaveActionQueue case 5: AddStructToStruct("Value", 2) then SaveScriptSituation
    let scriptSituation = new GFFStruct(2);

    scriptSituation.addField( new GFFField(GFFDataType.DWORD, 'CRC' ) ).setValue(0);
    scriptSituation.addField( new GFFField(GFFDataType.VOID, 'Code' ) ).setData( this.nwscript.code );
    scriptSituation.addField( new GFFField(GFFDataType.INT, 'CodeSize' ) ).setValue( this.nwscript.progSize );
    scriptSituation.addField( new GFFField(GFFDataType.INT, 'InstructionPtr' ) ).setValue(this.address);
    scriptSituation.addField( new GFFField(GFFDataType.CEXOSTRING, 'Name' ) ).setValue( this.name );
    scriptSituation.addField( new GFFField(GFFDataType.INT, 'SecondaryPtr' ) ).setValue(0);
    // SaveScriptSituation writes StackSize before nested Stack STRUCT
    scriptSituation.addField( new GFFField(GFFDataType.INT, 'StackSize' ) ).setValue( this.stack?.stack?.length ?? 0 );

    let stack = scriptSituation.addField( new GFFField(GFFDataType.STRUCT, 'Stack') );
    stack.addChildStruct( this.stack.saveForEventSituation() );

    return scriptSituation;
  }

}
