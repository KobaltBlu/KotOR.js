/**
 * Door-triggered conversation scripts: a door's OnOpen starts a scene that
 * hands control back to the player, a conversation node sets a room-state
 * global before walking someone to a door and opening it, and a starting
 * conditional checks that global.
 *
 * The scripts are compiled from source with a small action table, so the test
 * needs no game files.
 * @jest-environment node
 */
import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { formatNcsDisassembly, inspectNcs } from '@core/nwscript/inspect/ncsInspection';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { ScriptHook } from '@core/enums/module/ScriptHook';

/** Actions the scripts call, at their K1 action numbers. Every other slot is a placeholder. */
const ACTIONS: Record<number, string> = {
  6: 'void AssignCommand(object oActionSubject, action aActionToAssign);',
  13: 'int SetPartyLeader(int nNPC);',
  43: 'void ActionOpenDoor(object oDoor);',
  200: 'object GetObjectByTag(string sTag, int nNth=0);',
  205: 'void ActionPauseConversation();',
  206: 'void ActionResumeConversation();',
  383: 'void ActionForceMoveToObject(object oMoveTo, int bRun=FALSE, float fRange=1.0f, float fTimeout=30.0f);',
  385: 'void JumpToObject(object oToJumpTo, int nWalkStraightLineToPoint=1);',
  548: 'object GetFirstPC();',
  580: 'int GetGlobalNumber(string sIdentifier);',
  581: 'void SetGlobalNumber(string sIdentifier, int nValue);',
};

function buildActionTable(): string {
  const lines = ['int TRUE = 1;', 'int FALSE = 0;', 'int NPC_PLAYER = -1;'];
  const last = Math.max(...Object.keys(ACTIONS).map(Number));
  for (let i = 0; i <= last; i++) {
    lines.push(ACTIONS[i] ?? `void UnusedAction${i}();`);
  }
  return lines.join('\n');
}

/** OnOpen: put the player back in control and bring them to the speaker, then resume the scene. */
const DOOR_ALERT = `
void main() {
  object oSpeaker = GetObjectByTag("test_speaker");
  object oPC = GetFirstPC();
  SetGlobalNumber("TestRoomState", 1);
  if (GetObjectByTag("test_leader") != oPC) {
    SetPartyLeader(NPC_PLAYER);
    AssignCommand(oPC, JumpToObject(oSpeaker));
  }
  AssignCommand(oSpeaker, ActionResumeConversation());
}
`;

/** Conversation node: mark the room, then walk to the door and open it. */
const OPEN_DOOR = `
void main() {
  object oDoor = GetObjectByTag("test_door");
  SetGlobalNumber("TestRoomState", 2);
  ActionPauseConversation();
  ActionForceMoveToObject(oDoor, TRUE, 2.0, 10.0);
  ActionOpenDoor(oDoor);
  ActionResumeConversation();
}
`;

/** Starting conditional for the alert branch. */
const ROOM_ALERTED = `
int StartingConditional() {
  return GetGlobalNumber("TestRoomState") == 1;
}
`;

let actionTable: NWScriptParser;

function compileToAsm(source: string): string {
  const parser = actionTable.clone();
  parser.parseScript(source);
  expect(parser.errors).toEqual([]);
  const compiler = new NWScriptCompiler(parser.program as any);
  const ncs = compiler.compile();
  expect(compiler.errors).toEqual([]);
  return formatNcsDisassembly(inspectNcs(ncs as Uint8Array));
}

describe('door conversation scripts', () => {
  beforeAll(() => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    actionTable = new NWScriptParser(buildActionTable());
    log.mockRestore();
  });

  test('door OnOpen hands control to the player, jumps them to the speaker and resumes', () => {
    const asm = compileToAsm(DOOR_ALERT);
    expect(asm).toContain('CONSTS "TestRoomState"');
    expect(asm).toContain('CONSTS "test_speaker"');
    expect(asm).toContain('ACTION Action_0181(0181), 02'); // JumpToObject
    // SetPartyLeader(NPC_PLAYER): the -1 constant is pushed as a literal
    expect(asm).toMatch(/CONSTI FFFFFFFF\s*\n\S+ [0-9A-F ]+\s+ACTION Action_000D\(000D\), 01/);
    expect(asm).toContain('ACTION Action_00CE(00CE), 00'); // ActionResumeConversation
  });

  test('door-opening node sets the room global to 2 before pausing, moving and opening', () => {
    const asm = compileToAsm(OPEN_DOOR);
    expect(asm).toContain('CONSTS "test_door"');
    expect(asm).toMatch(/CONSTI 00000002[\s\S]{0,80}CONSTS "TestRoomState"[\s\S]{0,40}ACTION Action_0245/);
    const setIdx = asm.indexOf('ACTION Action_0245');
    const pauseIdx = asm.indexOf('ACTION Action_00CD(00CD), 00'); // ActionPauseConversation
    const moveIdx = asm.indexOf('ACTION Action_017F(017F), 04'); // ActionForceMoveToObject
    const openIdx = asm.indexOf('ACTION Action_002B(002B), 01'); // ActionOpenDoor
    expect(setIdx).toBeGreaterThan(-1);
    expect(pauseIdx).toBeGreaterThan(setIdx);
    expect(moveIdx).toBeGreaterThan(pauseIdx);
    expect(openIdx).toBeGreaterThan(moveIdx);
    expect(asm).not.toContain('ACTION Action_0181'); // no JumpToObject here
  });

  test('starting conditional compares the room global to 1', () => {
    const asm = compileToAsm(ROOM_ALERTED);
    expect(asm).toContain('CONSTS "TestRoomState"');
    const getIdx = asm.indexOf('ACTION Action_0244(0244), 01'); // GetGlobalNumber
    expect(getIdx).toBeGreaterThan(-1);
    const eqIdx = asm.indexOf('EQUAL', getIdx);
    expect(eqIdx).toBeGreaterThan(getIdx);
    expect(asm.slice(getIdx, eqIdx)).toContain('CONSTI 00000001');
  });

  test('a door template keeps its OnOpen script through a save and load', () => {
    const utd = new GFFObject();
    utd.FileType = 'UTD ';
    utd.RootNode.type = -1;
    utd.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag', 'test_door'));
    utd.RootNode.addField(new GFFField(GFFDataType.RESREF, ScriptHook.DoorOnOpen, 'test_dooralert'));

    const loaded = new GFFObject(utd.getExportBuffer());
    expect(loaded.FileType).toBe('UTD ');
    expect(loaded.RootNode.getFieldByLabel('OnOpen')?.getValue()).toBe('test_dooralert');
    expect(loaded.RootNode.getFieldByLabel('Tag')?.getValue()).toBe('test_door');
  });
});
