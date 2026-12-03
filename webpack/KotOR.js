const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require("copy-webpack-plugin");
const {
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
  isElectronBuild,
  outputPath,
} = require('./common');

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
      './src/engine/workers/bink-worker.ts'
    ],
    'worker-tex': [
      './src/engine/workers/worker-tex.ts'
    ],
    // AudioWorklet module for the EAX reverb; AudioEngine loads it from
    // beside KotOR.js.
    'eax-reverb-worklet': [
      './src/engine/audio/EAXReverbProcessor.worklet.ts'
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
    ],
  },
  plugins: [
    makeWebpackBar(barName, color),
    makeDefinePlugin(),
    ...makeHmrPlugins(false),
    // The site root only redirects to the launcher; the desktop app opens
    // the launcher itself, so its build has no root page.
    ...(isElectronBuild ? [] : [new HtmlWebpackPlugin({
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
    new CopyPlugin({
      patterns: [
        { from: "src/assets/icons", to: "assets/icons" },
        { from: "src/assets/icons/icon.ico", to: "favicon.ico" },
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
