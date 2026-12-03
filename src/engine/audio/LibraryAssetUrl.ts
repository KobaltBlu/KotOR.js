/**
 * Resolves a file that ships beside KotOR.js (a worker or worklet emitted by
 * the library build) to an absolute URL.
 *
 * The apps live in subfolders (/game/, /launcher/, /forge/) while the library
 * and its side files sit one level up, and the desktop app loads them over
 * file:// from its install folder. A root path like "/x.js" breaks the
 * desktop app, and a page-relative one breaks if an app moves, so the file is
 * resolved against the library's own public path instead.
 *
 * @param fileName   File name beside KotOR.js, e.g. "eax-reverb-worklet.js".
 * @param publicPath The library's webpack public path: an absolute URL in
 *                   builds ("auto" resolves to the folder KotOR.js loaded
 *                   from), or a root-relative one such as "/" on the dev server.
 * @param baseUrl    The document URL that relative public paths resolve against.
 */
export function resolveLibraryAssetUrl(fileName: string, publicPath: string | undefined, baseUrl: string): string {
  const libraryBase = publicPath && publicPath !== 'auto'
    ? new URL(publicPath, baseUrl)
    : new URL('../', baseUrl);
  return new URL(fileName, libraryBase).href;
}
