/**
 * Renderer-neutral tree surgery for attaching a head model to a body: which
 * bones win when both MDLs carry the same names, and moving body-only
 * attachments onto the bones that win. Works on any scene graph whose nodes
 * have name / parent / children / add / remove (three's Object3D, @gpu Node).
 */

export interface HeadBoneNode {
  name: string;
  parent: HeadBoneNode | null;
  children: HeadBoneNode[];
  add(...objects: any[]): unknown;
  remove(...objects: any[]): unknown;
  isMesh?: boolean;
  geometry?: unknown;
  odysseyModelNode?: { nodeNumber?: number };
}

export interface IOdysseyBodyBoneTables<T extends HeadBoneNode = HeadBoneNode> {
  nodes: Map<string, T>;
  nodesById: (T | undefined)[];
  dfsNodes: T[];
}

/**
 * Names owned by the body along the path to headhook (inclusive).
 * The prefer-head collision rewrite must not steal these (torsoupr_g, torso_g, …).
 */
export function collectHeadhookAncestorNames(headhook: HeadBoneNode | undefined | null): Set<string> {
  const names = new Set<string>();
  let obj: HeadBoneNode | null | undefined = headhook ?? undefined;
  while (obj) {
    if (obj.name) names.add(obj.name);
    obj = obj.parent;
  }
  return names;
}

/** True if obj or any descendant is a mesh. */
export function odysseyObjectHasMesh(obj: HeadBoneNode): boolean {
  if (obj.isMesh || obj.geometry) return true;
  for (let i = 0; i < obj.children.length; i++) {
    if (odysseyObjectHasMesh(obj.children[i])) return true;
  }
  return false;
}

function retargetNodeTables<T extends HeadBoneNode>(body: IOdysseyBodyBoneTables<T>, from: T, to: T): void {
  if (to.name && body.nodes.get(to.name) === from) body.nodes.set(to.name, to);
  const fromId = from.odysseyModelNode?.nodeNumber;
  if (typeof fromId === 'number' && fromId >= 0 && body.nodesById[fromId] === from) body.nodesById[fromId] = to;
  const toId = to.odysseyModelNode?.nodeNumber;
  if (typeof toId === 'number' && toId >= 0) body.nodesById[toId] = to;
}

/**
 * Move body-only attachments onto the preferred bone. When both sides share a
 * child name, recurse; if the body node carries meshes and the head placeholder
 * does not (eyera/teethu on p_bastilabb), replace the empty head node.
 * Local TRS is preserved.
 */
export function reparentBodyUniqueChildrenOntoHead<T extends HeadBoneNode>(
  bodyObj: T,
  headObj: T,
  body: IOdysseyBodyBoneTables<T>,
): void {
  const headChildByName = new Map<string, T>();
  for (const child of headObj.children as T[]) {
    if (child?.name && !headChildByName.has(child.name)) headChildByName.set(child.name, child);
  }

  const bodyChildren = (bodyObj.children as T[]).slice();
  for (const child of bodyChildren) {
    if (!child?.name) continue;
    const headChild = headChildByName.get(child.name);
    if (!headChild) {
      headObj.add(child);
      headChildByName.set(child.name, child);
      continue;
    }
    // Only swap empty leaf placeholders (eyera/teethu). Structural bones like
    // f_jaw_g may gain mesh via a child (teethl): recurse into that child.
    if (odysseyObjectHasMesh(child) && !odysseyObjectHasMesh(headChild) && headChild.children.length === 0) {
      headObj.remove(headChild);
      headObj.add(child);
      headChildByName.set(child.name, child);
      retargetNodeTables(body, headChild, child);
      continue;
    }
    reparentBodyUniqueChildrenOntoHead(child, headChild, body);
  }
}

/**
 * Model B bodies like p_bastilabb embed the same neck/head bone names and
 * nodeNumbers as the head MDL. Prefer the head's nodes for colliding names
 * (except headhook ancestors) in nodes / nodesById / body dfsNodes so collar
 * and face share one hierarchy. Body-unique children (hair) move onto the
 * head bones, and empty head placeholders the body fills with meshes (eyes,
 * lids, teeth) are replaced. Returns the body nodes that were replaced.
 */
export function preferHeadBonesForNameCollisions<T extends HeadBoneNode>(
  body: IOdysseyBodyBoneTables<T>,
  headDfsNodes: readonly T[],
  bodyOwnedNames: Set<string>,
): Map<T, T> {
  const replaced = new Map<T, T>();
  for (const headObj of headDfsNodes) {
    if (!headObj?.name || bodyOwnedNames.has(headObj.name)) continue;
    const existing = body.nodes.get(headObj.name);
    if (!existing || existing === headObj) continue;

    reparentBodyUniqueChildrenOntoHead(existing, headObj, body);
    replaced.set(existing, headObj);

    body.nodes.set(headObj.name, headObj);
    const nodeNumber = headObj.odysseyModelNode?.nodeNumber;
    if (typeof nodeNumber === 'number' && nodeNumber >= 0) body.nodesById[nodeNumber] = headObj;
    for (let d = 0; d < body.dfsNodes.length; d++) {
      if (body.dfsNodes[d] === existing) body.dfsNodes[d] = headObj;
    }
  }
  return replaced;
}
