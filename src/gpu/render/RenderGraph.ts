/**
 * Frame passes ordered by dependencies. A pass runs after the passes named in
 * `after` and after every earlier-added pass that writes a resource it reads.
 * Execution is synchronous: passes record into the frame's encoder and the
 * caller submits once.
 */
export interface RenderPassNode<C> {
  readonly name: string;
  enabled: boolean;
  /** Named resources this pass reads (e.g. 'depth', 'sceneColor'). */
  readonly reads?: readonly string[];
  /** Named resources this pass writes. */
  readonly writes?: readonly string[];
  execute(context: C): void;
  resize?(width: number, height: number): void;
  dispose?(): void;
}

interface Node<C> { pass: RenderPassNode<C>; after: Set<string>; order: number }

export class RenderGraph<C> {
  private readonly nodes = new Map<string, Node<C>>();
  private compiled: RenderPassNode<C>[] | null = null;
  private added = 0;

  addPass(pass: RenderPassNode<C>, after: readonly string[] = []): this {
    if (this.nodes.has(pass.name)) throw new Error(`Render pass already exists: ${pass.name}`);
    this.nodes.set(pass.name, { pass, after: new Set(after), order: this.added++ });
    this.compiled = null;
    return this;
  }

  removePass(name: string): boolean {
    const node = this.nodes.get(name);
    if (!node) return false;
    node.pass.dispose?.();
    this.nodes.delete(name);
    this.compiled = null;
    return true;
  }

  getPass<P extends RenderPassNode<C>>(name: string): P | undefined {
    return this.nodes.get(name)?.pass as P | undefined;
  }

  /** Topologically ordered passes (cached until the graph changes). */
  compile(): readonly RenderPassNode<C>[] {
    if (this.compiled) return this.compiled;
    const nodes = [...this.nodes.values()].sort((a, b) => a.order - b.order);
    // Writers of each resource, in add order, for read-after-write edges.
    const deps = new Map<string, Set<string>>();
    for (const node of nodes) {
      const set = new Set(node.after);
      for (const resource of node.pass.reads ?? []) {
        for (const other of nodes) {
          if (other.order >= node.order) break;
          if (other.pass.writes?.includes(resource)) set.add(other.pass.name);
        }
      }
      deps.set(node.pass.name, set);
    }

    const result: RenderPassNode<C>[] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (name: string) => {
      if (visited.has(name)) return;
      if (visiting.has(name)) throw new Error(`Render graph cycle at ${name}`);
      const node = this.nodes.get(name);
      if (!node) throw new Error(`Render graph dependency does not exist: ${name}`);
      visiting.add(name);
      for (const dep of deps.get(name)!) visit(dep);
      visiting.delete(name);
      visited.add(name);
      result.push(node.pass);
    };
    for (const node of nodes) visit(node.pass.name);
    this.compiled = result;
    return result;
  }

  execute(context: C): void {
    for (const pass of this.compile()) if (pass.enabled) pass.execute(context);
  }

  resize(width: number, height: number): void {
    for (const { pass } of this.nodes.values()) pass.resize?.(width, height);
  }

  dispose(): void {
    for (const { pass } of this.nodes.values()) pass.dispose?.();
    this.nodes.clear();
    this.compiled = null;
  }
}
