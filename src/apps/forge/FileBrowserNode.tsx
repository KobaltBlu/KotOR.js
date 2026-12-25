const SEARCH_SLICE_MS = 12;



export class FileBrowserNode {
  static NODE_ID = 0;
  id: number = 0;
  name: string = '';
  canOrphan: boolean = true;
  nodes: FileBrowserNode[] = [];
  type: 'group'|'resource' = 'group';
  data: any = {};
  open: boolean = false;
  parent: FileBrowserNode;

  /**
   * Builds this group's children the first time they are needed (expanding the
   * node, searching or exporting it). Cleared once the children are in place.
   */
  childLoader?: () => Promise<FileBrowserNode[]>;
  #childLoad?: Promise<void>;

  constructor(options: any = {}){
    options = Object.assign({
      name: '',
      canOrphan: true,
      nodes: [],
      type: 'group',
      data: {}
    }, options);
    this.name = options.name;
    this.canOrphan = options.canOrphan;
    this.nodes = options.nodes;
    this.type = options.type;
    this.data = options.data;
    this.childLoader = options.childLoader;
    this.id = FileBrowserNode.NODE_ID++;
  }

  /** True while this group has children that have not been built yet. */
  get hasPendingChildren(): boolean {
    return typeof this.childLoader === 'function';
  }

  /** Build this group's children if they have not been built yet. */
  async ensureChildren(): Promise<void> {
    if(!this.#childLoad){
      const loader = this.childLoader;
      if(!loader) return;
      this.#childLoad = loader().then((nodes) => {
        this.nodes = [];
        for(const node of nodes){
          this.addChildNode(node);
        }
      }, (e) => {
        console.error('FileBrowserNode: failed to load children of', this.name, e);
      }).finally(() => {
        this.childLoader = undefined;
      });
    }
    await this.#childLoad;
  }

  addChildNode(node: FileBrowserNode): number{
    node.parent = this;
    return this.nodes.push(node);
  }

  /**
   * Every file under this node whose name matches. Groups not built yet are
   * built first, so the search covers everything. Pauses after each frame's
   * worth of work to keep the window responsive.
   */
  async searchFor(query: string): Promise<FileBrowserNode[]>{
    const matches = FileBrowserNode.matcher(query);
    const results: FileBrowserNode[] = [];
    const left: FileBrowserNode[] = [this];
    let pauseAt = performance.now() + SEARCH_SLICE_MS;
    while(left.length){
      const node = left.pop()!;
      if(node.type == 'resource'){
        if(matches(node.name)) results.push(node);
      }else{
        if(node.hasPendingChildren) await node.ensureChildren();
        // Last first, so they come off the stack in order.
        for(let i = node.nodes.length - 1; i >= 0; i--) left.push(node.nodes[i]);
      }
      if(performance.now() >= pauseAt){
        await new Promise((resolve) => setTimeout(resolve, 0));
        pauseAt = performance.now() + SEARCH_SLICE_MS;
      }
    }
    return results;
  }

  /** With * or ? the whole name must match the pattern; otherwise it only has to contain the text. */
  private static matcher(query: string): (name: string) => boolean {
    if(/[*?]/.test(query)){
      const pattern = query
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.');
      const regex = new RegExp(`^${pattern}$`, 'i');
      return (name) => regex.test(name);
    }
    const text = query.toLowerCase();
    return (name) => name.toLowerCase().includes(text);
  }

  sort(){
    if(this.nodes.length){
      this.nodes.sort( (a: FileBrowserNode, b :FileBrowserNode) => {
        return (a?.name && b?.name) ? a.name.localeCompare(b.name) : 0;
      });
      this.nodes.map( (node: FileBrowserNode) => node.sort() );
    }
  }

}