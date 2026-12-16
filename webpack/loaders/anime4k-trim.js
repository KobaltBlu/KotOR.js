/**
 * Trims anime4k-webgpu to the networks the texture upscaler uses.
 *
 * The package ships one prebuilt 3.4 MB bundle holding every network and its
 * shaders, which webpack can't tree-shake. This loader keeps only the modules
 * the named network classes reach and makes the bundle export just those
 * classes (about 0.4 MB for CNNx2M and CNNx2UL). The bundle's own UMD wrapper
 * and module runtime are left as they are.
 *
 * If the package's layout changes, the loader fails the build rather than
 * shipping a broken upscaler.
 */

const MAP_START = 'var r={';
const MAP_END = '},e={};function t(n)';
/** A module header in the map: `,123:(r,e,t)=>{` or `,45:function(r,e,t){` and the like. */
const MODULE_HEADER = /[,{](\d{1,6}):(?:\((?:r(?:,e(?:,t)?)?)?\)=>\{|function\((?:r(?:,e(?:,t)?)?)?\)\{)/g;
/** The entry call that ends the runtime: `,t(3607)})()));` */
const ENTRY_CALL = /,t\((\d+)\)\}\)\(\)\)\);?\s*$/;

function fail(message) {
  throw new Error(`anime4k-trim: ${message}. The anime4k-webgpu package layout changed; update webpack/loaders/anime4k-trim.js.`);
}

/**
 * @param {string} source the package's lib/index.js
 * @param {string[]} keep network class names to export
 * @returns {{ code: string, kept: number, total: number }}
 */
function trimAnime4k(source, keep) {
  const mapStart = source.indexOf(MAP_START);
  const mapEnd = source.indexOf(MAP_END);
  if (mapStart < 0 || mapEnd < mapStart) fail('module map not found');
  const entry = ENTRY_CALL.exec(source);
  if (!entry) fail('entry call not found');

  const mapBody = source.slice(mapStart + MAP_START.length - 1, mapEnd + 1); // "{...}"
  const headers = [];
  for (const m of mapBody.matchAll(MODULE_HEADER)) headers.push({ id: m[1], start: m.index });
  if (!headers.length) fail('no modules found');
  const modules = new Map();
  headers.forEach((h, i) => {
    const end = i + 1 < headers.length ? headers[i + 1].start : mapBody.length - 1;
    modules.set(h.id, mapBody.slice(h.start + 1, end)); // "id:function(...){...}"
  });

  const reached = new Set();
  const visit = (id) => {
    if (reached.has(id)) return;
    const body = modules.get(id);
    if (body === undefined) fail(`module ${id} is required but missing`);
    reached.add(id);
    for (const r of body.matchAll(/\bt\((\d+)\)/g)) visit(r[1]);
  };

  const exportsList = keep.map((name) => {
    const owners = [...modules].filter(([, body]) => body.includes(`e.${name}=class`));
    if (owners.length !== 1) fail(`expected one module defining ${name}, found ${owners.length}`);
    visit(owners[0][0]);
    return `${name}:t(${owners[0][0]}).${name}`;
  });

  const kept = [...reached].map((id) => modules.get(id));
  const code =
    source.slice(0, mapStart) +
    'var r={' + kept.join(',') + '}' +
    source.slice(mapEnd + 1, entry.index) +
    `,{${exportsList.join(',')}}})()));`;
  return { code, kept: reached.size, total: modules.size };
}

module.exports = function anime4kTrimLoader(source) {
  const { keep } = this.getOptions();
  return trimAnime4k(source, keep).code;
};
module.exports.trimAnime4k = trimAnime4k;
