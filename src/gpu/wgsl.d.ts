/** WGSL sources are bundled as strings (webpack asset/source, jest-raw-transform). */
declare module '*.wgsl' {
  const source: string;
  export default source;
}
