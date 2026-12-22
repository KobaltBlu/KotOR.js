import {
  NWScriptAST,
  NWScriptASTNodeType,
  type NWScriptASTNode,
  type NWScriptAssignmentNode,
  type NWScriptBlockNode,
  type NWScriptDoWhileNode,
  type NWScriptFunctionNode,
  type NWScriptSwitchNode,
  type NWScriptVariableDeclarationNode,
} from "@core/nwscript/decompiler/NWScriptAST";
import { OP_JMP, OP_JZ } from "@core/nwscript/nwscriptOpcodes";
import { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";

/**
 * Place each local declaration where its storage is reserved.
 *
 * The compiler reserves a local (RSADD) exactly where it is declared, so a declaration printed at
 * the top of the function moves every later stack offset when the source is compiled again. Each
 * declaration located at its RSADD is moved into the body just before the first statement that
 * follows that address, inside the nested block that holds it. A plain assignment that directly
 * follows the declaration becomes its initializer (`int n; n = F();` and `int n = F();` compile
 * to the same code).
 */
export function placeLocalDeclarations(func: NWScriptFunctionNode): boolean {
  wrapNestedScopes(func);
  const remaining: NWScriptVariableDeclarationNode[] = [];
  const placed: NWScriptVariableDeclarationNode[] = [];
  for (const declaration of func.locals) {
    const address = declaration.location?.startAddress;
    if (address === undefined || !insertDeclaration(func.body, declaration, address)) {
      remaining.push(declaration);
    } else {
      placed.push(declaration);
    }
  }
  if (placed.length === 0) return false;
  func.locals = remaining;
  foldAdjacentInitializers(func.body, new Set(placed));
  return true;
}

/**
 * Rebuild each nested `{ ... }` scope. A release of locals with more code after it in the same
 * body frees the locals declared last at that level; the statements from the first of them up to
 * the release become a block of their own, so the declarations land inside it and the compiler
 * releases them at the same point again.
 */
function wrapNestedScopes(func: NWScriptFunctionNode): void {
  const releases = func.scopeReleases;
  if (!releases?.length) return;
  const released = new Set<NWScriptVariableDeclarationNode>();
  for (const release of releases) {
    const spot = locateRelease(func.body, release.address, -Infinity);
    const following = spot.block.statements[spot.index];
    if (
      // A scope closing a body is told apart by the body's own release coming straight after.
      (!following && !release.beforeRelease) ||
      following?.type === NWScriptASTNodeType.BREAK ||
      following?.type === NWScriptASTNodeType.CONTINUE
    ) {
      continue;
    }
    // Bodies of compound statements at this level hold locals of their own.
    const nestedBodies: Array<{ start: number; max: number }> = [];
    for (const statement of spot.block.statements) {
      const range = addressRange(statement);
      if (!range || !childBlocks(statement).length) continue;
      // Without a known body start, everything from the statement's own first address on.
      const start = bodyStartAddress(statement) ?? range.min - 1;
      nestedBodies.push({ start, max: range.max });
    }
    const candidates = func.locals
      .filter(declaration => {
        const address = declaration.location?.startAddress;
        return (
          address !== undefined &&
          address > spot.lower &&
          address < release.address &&
          !released.has(declaration) &&
          !nestedBodies.some(body => address > body.start && address <= body.max)
        );
      })
      .sort((a, b) => (a.location!.startAddress as number) - (b.location!.startAddress as number));
    const picked: NWScriptVariableDeclarationNode[] = [];
    let slots = 0;
    while (slots < release.slots && candidates.length) {
      const declaration = candidates.pop() as NWScriptVariableDeclarationNode;
      if (declaration.structName) break;
      slots += declaration.dataType === NWScriptDataType.VECTOR ? 3 : 1;
      picked.push(declaration);
    }
    if (slots !== release.slots || picked.length === 0 || picked.some(d => d.structName)) continue;
    const first = Math.min(...picked.map(d => d.location!.startAddress as number));
    let start = spot.index;
    while (start > 0) {
      const statement = spot.block.statements[start - 1];
      const range = addressRange(statement);
      // A compound statement's header block can also hold the code before it; its body start
      // tells where it begins.
      const bodyStart = childBlocks(statement).length ? bodyStartAddress(statement) : undefined;
      if (range && range.min < first && !(bodyStart !== undefined && bodyStart > first)) break;
      start -= 1;
    }
    const inner = NWScriptAST.createBlock(spot.block.statements.splice(start, spot.index - start));
    inner.explicitScope = true;
    inner.location = { startAddress: first, endAddress: release.address };
    spot.block.statements.splice(start, 0, inner);
    spot.block.children = [...spot.block.statements];
    for (const declaration of picked) released.add(declaration);
  }
}

/**
 * The body a release at {@code address} sits in, the index of the first statement after it, and
 * the address that body's own code starts after.
 */
function locateRelease(
  block: NWScriptBlockNode,
  address: number,
  lower: number
): { block: NWScriptBlockNode; index: number; lower: number } {
  for (let index = 0; index < block.statements.length; index += 1) {
    const statement = block.statements[index];
    const range = addressRange(statement);
    if (!range) continue;
    const blocks = childBlocks(statement);
    const bodyStart = blocks.length ? bodyStartAddress(statement) : undefined;
    if (blocks.length && bodyStart !== undefined && address > bodyStart && address <= range.max) {
      return locateRelease(childForAddress(statement, blocks, address), address, bodyStart);
    }
    if (range.min > address) return { block, index, lower };
  }
  return { block, index: block.statements.length, lower };
}

/** Child blocks of a compound statement, in source order. */
function childBlocks(node: NWScriptASTNode): NWScriptBlockNode[] {
  const anyNode = node as NWScriptASTNode & {
    thenBody?: NWScriptBlockNode;
    elseBody?: NWScriptBlockNode;
    body?: NWScriptBlockNode;
  };
  switch (node.type) {
    case NWScriptASTNodeType.IF:
    case NWScriptASTNodeType.IF_ELSE:
      return [anyNode.thenBody, anyNode.elseBody].filter((b): b is NWScriptBlockNode => !!b);
    case NWScriptASTNodeType.WHILE:
    case NWScriptASTNodeType.DO_WHILE:
    case NWScriptASTNodeType.FOR:
      return anyNode.body ? [anyNode.body] : [];
    case NWScriptASTNodeType.SWITCH: {
      const switchNode = node as NWScriptSwitchNode;
      return [
        ...switchNode.cases.map(c => c.body),
        ...(switchNode.defaultCase ? [switchNode.defaultCase.body] : []),
      ].filter((b): b is NWScriptBlockNode => !!b);
    }
    case NWScriptASTNodeType.BLOCK:
      return [node as NWScriptBlockNode];
    default:
      return [];
  }
}

/** Lowest and highest bytecode address of any located node under {@code node}. */
function addressRange(node: NWScriptASTNode): { min: number; max: number } | undefined {
  let min = Infinity;
  let max = -Infinity;
  const visit = (current: NWScriptASTNode) => {
    const location = current.location;
    if (location?.startAddress !== undefined) {
      min = Math.min(min, location.startAddress);
      max = Math.max(max, location.endAddress ?? location.startAddress);
    }
    if (current.type === NWScriptASTNodeType.BLOCK) {
      // Nothing after a return runs; a stray epilogue return there would stretch the range.
      for (const statement of (current as NWScriptBlockNode).statements) {
        visit(statement);
        if (statement.type === NWScriptASTNodeType.RETURN) break;
      }
    } else {
      for (const block of childBlocks(current)) visit(block);
    }
  };
  visit(node);
  // A compound statement also covers the code after the last statement of its bodies (a loop's
  // increment and back edge, the release of a branch's locals).
  const end = structuralEndAddress(node);
  if (Number.isFinite(min) && end !== undefined) max = Math.max(max, end);
  return Number.isFinite(min) ? { min, max } : undefined;
}

/** The last address a loop or an if covers, read from its jumps. */
function structuralEndAddress(node: NWScriptASTNode): number | undefined {
  if (
    node.type === NWScriptASTNodeType.WHILE ||
    node.type === NWScriptASTNodeType.DO_WHILE ||
    node.type === NWScriptASTNodeType.FOR
  ) {
    return (node as NWScriptASTNode & { loopEndAddress?: number }).loopEndAddress;
  }
  if (node.type !== NWScriptASTNodeType.IF && node.type !== NWScriptASTNodeType.IF_ELSE) return undefined;
  const branch = node.location?.startBlock?.endInstruction;
  if (branch?.code !== OP_JZ || branch.offset === undefined || (branch.offset | 0) <= 0) return undefined;
  const target = branch.address + (branch.offset | 0);
  if (node.type === NWScriptASTNodeType.IF) return target - 1;
  // The then body ends with the jump over the else; the else ends where that jump lands.
  let instruction = branch.nextInstr;
  for (let steps = 0; instruction && instruction.address < target && steps < 100000; steps += 1) {
    if (instruction.nextInstr?.address === target) break;
    instruction = instruction.nextInstr;
  }
  if (instruction?.code !== OP_JMP || instruction.offset === undefined || (instruction.offset | 0) <= 0) {
    return undefined;
  }
  return instruction.address + (instruction.offset | 0) - 1;
}

/**
 * Where a compound statement's own code ends and its bodies begin: the conditional jump at the
 * end of its header. A reservation before it belongs before the statement.
 */
function bodyStartAddress(node: NWScriptASTNode): number | undefined {
  if (node.type === NWScriptASTNodeType.BLOCK) {
    // A nested scope starts with its first reservation.
    const start = node.location?.startAddress;
    return start === undefined ? undefined : start - 1;
  }
  if (node.type === NWScriptASTNodeType.DO_WHILE) {
    // The body starts at the loop's first instruction, which may be one of its own reservations.
    const loopStart = (node as NWScriptDoWhileNode).loopStartAddress;
    if (loopStart !== undefined) return loopStart - 1;
    return childBlocks(node).map(addressRange).find(range => range)?.min;
  }
  return node.location?.startBlock?.endInstruction?.address;
}

/**
 * The child block of a compound statement that holds {@code address}. An else begins at the
 * target of the header's conditional jump; other bodies are picked by the addresses they cover.
 */
function childForAddress(node: NWScriptASTNode, blocks: NWScriptBlockNode[], address: number): NWScriptBlockNode {
  const anyNode = node as NWScriptASTNode & { thenBody?: NWScriptBlockNode; elseBody?: NWScriptBlockNode };
  const branch = node.location?.startBlock?.endInstruction;
  if (node.type === NWScriptASTNodeType.IF_ELSE && anyNode.thenBody && anyNode.elseBody && branch?.code === OP_JZ && branch.offset !== undefined) {
    const elseStart = branch.address + (branch.offset | 0);
    if (elseStart > branch.address) return address >= elseStart ? anyNode.elseBody : anyNode.thenBody;
  }
  if (node.type === NWScriptASTNodeType.SWITCH) {
    // Each case starts at its own entry address; the case holding the address is the one that
    // starts last at or before it.
    const switchNode = node as NWScriptSwitchNode;
    const arms = [...switchNode.cases, ...(switchNode.defaultCase ? [switchNode.defaultCase] : [])];
    let best: { start: number; body: NWScriptBlockNode } | undefined;
    for (const arm of arms) {
      const start = arm.location?.startAddress;
      if (start === undefined || !arm.body || start > address) continue;
      if (!best || start > best.start) best = { start, body: arm.body };
    }
    if (best) return best.body;
  }
  return blocks.find(child => (addressRange(child)?.max ?? -Infinity) >= address) ?? blocks[blocks.length - 1];
}

function insertDeclaration(
  block: NWScriptBlockNode,
  declaration: NWScriptVariableDeclarationNode,
  address: number
): boolean {
  for (let index = 0; index < block.statements.length; index += 1) {
    const statement = block.statements[index];
    const range = addressRange(statement);
    if (!range) continue;
    const blocks = childBlocks(statement);
    const bodyStart = blocks.length ? bodyStartAddress(statement) : undefined;
    if (blocks.length && bodyStart !== undefined && address > bodyStart && address <= range.max) {
      const target = childForAddress(statement, blocks, address);
      return insertDeclaration(target, declaration, address);
    }
    if (range.min > address || (bodyStart !== undefined && address <= bodyStart)) {
      // Declared in code written after a return: it is dead like the code it opens.
      if (statement.unreachable) declaration.unreachable = true;
      block.statements.splice(index, 0, declaration);
      block.children = [...block.statements];
      return true;
    }
  }
  block.statements.push(declaration);
  block.children = [...block.statements];
  return true;
}

function foldAdjacentInitializers(
  block: NWScriptBlockNode,
  placed: Set<NWScriptVariableDeclarationNode>
): void {
  const kept: NWScriptASTNode[] = [];
  for (let index = 0; index < block.statements.length; index += 1) {
    const statement = block.statements[index];
    for (const child of childBlocks(statement)) {
      foldAdjacentInitializers(child, placed);
    }
    kept.push(statement);
    const declaration = statement as NWScriptVariableDeclarationNode;
    if (
      statement.type !== NWScriptASTNodeType.VARIABLE_DECLARATION ||
      !placed.has(declaration) ||
      declaration.initializer
    ) {
      continue;
    }
    const next = block.statements[index + 1] as NWScriptAssignmentNode | undefined;
    if (
      next?.type === NWScriptASTNodeType.ASSIGNMENT &&
      next.variable === declaration.name &&
      !next.isGlobal
    ) {
      declaration.initializer = next.value;
      index += 1;
    }
  }
  block.statements = kept;
  block.children = [...kept];
}
