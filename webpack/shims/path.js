/**
 * The `path` module for the app's pages: POSIX paths, plus Windows disk paths.
 *
 * Game paths use `/`, but the desktop apps also get paths like
 * `C:\mods\danm13.rim` from the system's file dialogs. path-browserify sees
 * no folder in those, so taking them apart is handled here. Joining works as
 * it is: Windows takes both separators.
 */
const posix = require('path-browserify');

const isWindowsPath = (p) => typeof p === 'string' && /^(?:[a-z]:[\\/]|\\\\)/i.test(p);

/** The drive (`C:\`) or start of a network path (`\\`), which stays on the folder. */
const rootOf = (p) => (/^[a-z]:/i.test(p) ? p.slice(0, 3) : p.slice(0, 2));

function split(p) {
  const root = rootOf(p);
  const rest = p.slice(root.length).replace(/[\\/]+$/, '');
  const cut = Math.max(rest.lastIndexOf('/'), rest.lastIndexOf('\\'));
  return { root, dir: root + rest.slice(0, Math.max(cut, 0)), base: rest.slice(cut + 1) };
}

module.exports = {
  ...posix,
  basename: (p, ext) => posix.basename(isWindowsPath(p) ? split(p).base : p, ext),
  dirname: (p) => (isWindowsPath(p) ? split(p).dir : posix.dirname(p)),
  parse: (p) => {
    if (!isWindowsPath(p)) return posix.parse(p);
    const { root, dir, base } = split(p);
    return { ...posix.parse(base), root, dir };
  },
  isAbsolute: (p) => isWindowsPath(p) || posix.isAbsolute(p),
};
