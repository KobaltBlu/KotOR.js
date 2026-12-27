const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require("copy-webpack-plugin");
const {
  copyGlobOptions,
  ROOT,
  isProd,
  isDevServe,
  commonStats,
  commonResolve,
  makeCache,
  makeProdOptimization,
  makeDevtool,
  makeDefinePlugin,
  makeWebpackBar,
  makeDevServer,
  makeHmrPlugins,
  makeDevOutput,
  isDesktopBuild,
  outputPath,
} = require('./common');
const multiplayerMods = require('./multiplayerMods');

module.exports = (barName, color) => ({
  name: 'kotor',
  mode: isProd ? 'production' : 'development',
  cache: makeCache('kotor', __filename),
  ...makeProdOptimization(),
  entry: {
    KotOR: [
      './src/KotOR.ts'
    ],
    server: [
      './src/engine/workers/server.ts'
    ],
    'bink-worker': [
      './src/engine/workers/binkWorker.ts'
    ],
    'worker-tex': [
      './src/engine/workers/textureWorker.ts'
    ],
  },
  stats: commonStats,
  devtool: makeDevtool('library'),
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        loader: 'esbuild-loader',
        options: {
          loader: 'tsx',
          target: 'esnext',
          tsconfig: 'tsconfig.json',
        },
        exclude: /node_modules/,
      },
      {
        test: /\.html$/,
        use: 'raw-loader'
      },
      {
        // WGSL shader sources are imported as plain strings.
        test: /\.wgsl$/,
        type: 'asset/source',
      },
      {
        // The texture upscaler uses two of anime4k's networks; drop the rest
        // (3 MB). Keep this list in step with GpuTextureUpscaler.
        test: /anime4k-webgpu[\\/]lib[\\/]index\.js$/,
        loader: path.resolve(__dirname, 'loaders/anime4k-trim.js'),
        options: { keep: ['CNNx2M', 'CNNx2UL'] },
      },
    ],
  },
  plugins: [
    makeWebpackBar(barName, color),
    makeDefinePlugin(),
    ...makeHmrPlugins(false),
    // The site root only redirects to the launcher; the desktop app opens
    // the launcher itself, so its build has no root page.
    ...(isDesktopBuild ? [] : [new HtmlWebpackPlugin({
      filename: 'index.html',
      inject: false,
      templateContent: ({ htmlWebpackPlugin }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="refresh" content="0; url=/launcher/">
  <title>KotOR.js - Redirecting...</title>
  <script>
    window.location.href = '/launcher/';
  </script>
</head>
<body>
  <p>If you are not redirected automatically, <a href="/launcher/">click here</a>.</p>
</body>
</html>`
    })]),
    ...multiplayerMods(),
    new CopyPlugin({
      patterns: [
        // The Electron tray icon. The installer icons (icns, ico, splash) are
        // packaging inputs, not pages' files.
        { from: "src/assets/icons/icon.png", to: "assets/icons/icon.png" },
        { from: "src/assets/icons/icon.ico", to: "favicon.ico" },
        // One manifest at the root, scoped to "/", so the launcher, both
        // games and Forge all run inside the same installed app window.
        ...(isDesktopBuild ? [] : [
          { from: "src/assets/manifest.webmanifest", to: "manifest.webmanifest" },
          // The manifest's install icons.
          ...["128x128", "256x256", "512x512"].map((size) => (
            { from: `src/assets/icons/icons/png/${size}.png`, to: `assets/icons/icons/png/${size}.png` }
          )),
          // Shown in the browser's install dialog.
          { from: "src/assets/screenshots", to: "assets/screenshots" },
          // Offline worker; scripts/generate-manifest.js stamps the release in.
          // Left unminified so its release marker survives for stamping.
          { from: "src/assets/sw.js", to: "sw.js", info: { minimized: true } },
        ]),
        { from: 'node_modules/@fortawesome/fontawesome-free/webfonts', to: 'webfonts' },
      ]
    }),
  ],
  resolve: commonResolve,
  externals: {
    fs: 'window.fs',
  },
  output: {
    library: 'KotOR',
    filename: '[name].js',
    path: outputPath(),
    pathinfo: false,
    ...makeDevOutput('/', 'kotor-lib'),
  },
  ...(isDevServe ? { devServer: makeDevServer() } : {}),
});

// The EAX reverb AudioWorklet, emitted beside KotOR.js where AudioEngine loads
// it from. It is a compiler of its own so the dev server leaves it alone: an
// AudioWorkletGlobalScope has no `self`, WebSocket or timers, so the hot
// reload client the dev server adds to every entry it serves throws there
// before the processor is registered, and the reverb never starts.
module.exports.worklet = () => ({
  name: 'kotor-worklet',
  mode: isProd ? 'production' : 'development',
  cache: makeCache('kotor-worklet', __filename),
  ...makeProdOptimization(),
  entry: {
    'eax-reverb-worklet': './src/engine/audio/EAXReverbProcessor.worklet.ts',
  },
  stats: commonStats,
  // eval() is not available to every worklet scope; keep the source inline.
  devtool: isProd ? false : 'inline-source-map',
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        loader: 'esbuild-loader',
        options: {
          loader: 'ts',
          target: 'esnext',
          tsconfig: 'tsconfig.json',
        },
        exclude: /node_modules/,
      },
    ],
  },
  plugins: [
    makeDefinePlugin(),
  ],
  resolve: commonResolve,
  output: {
    filename: '[name].js',
    path: outputPath(),
    pathinfo: false,
  },
  // Built and written to disk, but never served or hot-patched by the dev
  // server: it serves the file from the output folder instead.
  devServer: false,
});
