/**
 * Runs in a page before its own scripts. `readOnlyFolder(url, name)` gives a
 * stand-in for a FileSystemDirectoryHandle over a folder that serveFolders.mjs
 * serves. What the page writes stays in the page's memory.
 */
(() => {
  const notFound = (name) => new DOMException(`Not found: ${name}`, 'NotFoundError');

  // Archives are read in thousands of small pieces, so those are cut from blocks that are kept for a while.
  const BLOCK = 256 * 1024;
  const MOST_BLOCKS = 400;
  const blocks = new Map();

  async function load(url, start, end){
    // The browser's cache makes a read wait, up to 20 seconds, while it is busy with another of the same place.
    const response = await fetch(`${url}&start=${start}&end=${end}`, { cache: 'no-store' });
    if (!response.ok) throw notFound(url);
    return response.arrayBuffer();
  }

  function block(url, index){
    const key = `${index} ${url}`;
    const found = blocks.get(key) ?? load(url, index * BLOCK, (index + 1) * BLOCK);
    // The ones used last stay the longest.
    blocks.delete(key);
    blocks.set(key, found);
    if (blocks.size > MOST_BLOCKS) blocks.delete(blocks.keys().next().value);
    found.catch(() => blocks.delete(key));
    return found;
  }

  async function read(url, start, end){
    const first = Math.floor(start / BLOCK);
    if (Math.floor((end - 1) / BLOCK) !== first) return load(url, start, end);
    return (await block(url, first)).slice(start - first * BLOCK, end - first * BLOCK);
  }

  // Read piece by piece: a game's archives are too large to fetch whole.
  class RemoteFile {
    constructor(url, name, start, end, lastModified){
      Object.assign(this, { url, name, start, end, lastModified, type: '' });
    }
    get size(){ return this.end - this.start; }
    slice(from = 0, to = this.size){
      const clamp = (at) => Math.max(0, Math.min(at < 0 ? this.size + at : at, this.size));
      const start = this.start + clamp(from);
      return new RemoteFile(this.url, this.name, start, Math.max(start, this.start + clamp(to)), this.lastModified);
    }
    async arrayBuffer(){
      if (!this.size) return new ArrayBuffer(0);
      return read(this.url, this.start, this.end);
    }
    async text(){ return new TextDecoder().decode(await this.arrayBuffer()); }
    stream(){
      const body = this.arrayBuffer();
      return new ReadableStream({
        async start(controller){
          controller.enqueue(new Uint8Array(await body));
          controller.close();
        },
      });
    }
  }

  class Handle {
    constructor(kind, name){
      this.kind = kind;
      this.name = name;
    }
    async isSameEntry(other){ return other === this; }
    async queryPermission(){ return 'granted'; }
    async requestPermission(){ return 'granted'; }
  }

  class FileHandle extends Handle {
    #file;
    constructor(name, file = new File([], name)){
      super('file', name);
      this.#file = file;
    }
    async getFile(){ return this.#file; }
    async createWritable(){
      const parts = [];
      const close = async () => { this.#file = new File(parts, this.name); };
      return {
        async write(data){ parts.push(data?.data ?? data); },
        async seek(){},
        async truncate(){},
        close,
        async abort(){},
      };
    }
  }

  class DirectoryHandle extends Handle {
    #url;
    #path;
    #entries;
    /** Without a url it is a new folder of the page's own. */
    constructor(name, url, path = ''){
      super('directory', name);
      this.#url = url;
      this.#path = path;
    }
    #list(){
      this.#entries ??= (async () => {
        if (!this.#url) return new Map();
        const response = await fetch(`${this.#url}/list?path=${encodeURIComponent(this.#path)}`);
        if (!response.ok) throw notFound(this.name);
        return new Map((await response.json()).map(({ name, isFolder, size, modified }) => {
          const path = this.#path ? `${this.#path}/${name}` : name;
          const file = () => new RemoteFile(`${this.#url}/read?path=${encodeURIComponent(path)}`, name, 0, size, modified);
          return [name, isFolder ? new DirectoryHandle(name, this.#url, path) : new FileHandle(name, file())];
        }));
      })();
      return this.#entries;
    }
    async #find(name, kind, create){
      const entries = await this.#list();
      const found = entries.get(name) ?? [...entries.values()].find((each) => each.name.toLowerCase() === name.toLowerCase());
      if (found) {
        if (found.kind !== kind) throw new DOMException(`${name} is a ${found.kind}`, 'TypeMismatchError');
        return found;
      }
      if (!create) throw notFound(name);
      const made = kind === 'file' ? new FileHandle(name) : new DirectoryHandle(name);
      entries.set(name, made);
      return made;
    }
    getFileHandle(name, options){ return this.#find(name, 'file', options?.create); }
    getDirectoryHandle(name, options){ return this.#find(name, 'directory', options?.create); }
    async removeEntry(name){
      if (!(await this.#list()).delete(name)) throw notFound(name);
    }
    async resolve(){ return null; }
    async *entries(){ yield* [...await this.#list()]; }
    async *keys(){ yield* [...(await this.#list()).keys()]; }
    async *values(){ yield* [...(await this.#list()).values()]; }
    [Symbol.asyncIterator](){ return this.entries(); }
  }

  window.readOnlyFolder = (url, name) => new DirectoryHandle(name, url);
})();
