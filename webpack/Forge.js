const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require("copy-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const MonacoWebpackPlugin = require('monaco-editor-webpack-plugin');
const {
  copyGlobOptions,
  ROOT,
  isProd,
  cssRule,
  scssRule,
  assetRules,
  commonStats,
  commonResolve,
  makeCache,
  makeProdOptimization,
  makeDevtool,
  makeDefinePlugin,
  makeTargetHtmlPlugins,
  outputPath,
  makeWebpackBar,
  makeHmrPlugins,
  makeDevOutput,
  makeReactEsbuildOptions,
  isDesktopBuild,
} = require('./common');

module.exports = (barName, color) => ({
  name: 'forge',
  mode: isProd ? 'production' : 'development',
  cache: makeCache('forge', __filename),
  ...makeProdOptimization(),
  entry: {
    forge: [
      './src/apps/forge/index.tsx',
    ]
  },
  stats: commonStats,
  devtool: makeDevtool('app'),
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        loader: 'esbuild-loader',
        options: makeReactEsbuildOptions({
          loader: 'tsx',
          target: 'esnext',
          tsconfig: 'tsconfig.forge.json',
        }),
        exclude: /node_modules/,
      },
      cssRule,
      scssRule,
      ...assetRules
    ],
  },
  plugins: [
    makeWebpackBar(barName, color),
    makeDefinePlugin(),
    ...makeHmrPlugins(true),
    new HtmlWebpackPlugin({
      filename: 'index.html',
      template: 'src/apps/forge/index.html'
    }),
    ...makeTargetHtmlPlugins(),
    new CopyPlugin({
      patterns: [
        // The module editor's marker images are imported (and emitted) by the
        // bundle, so the copy leaves them out.
        {
          from: "src/assets/forge",
          to: "",
          globOptions: { ...copyGlobOptions, ignore: [...copyGlobOptions.ignore, "**/images/module-editor/**"] },
        },
        { from: "src/assets/icons/icon.ico", to: "favicon.ico" },
        // Images for the startup loader (shared with the other app).
        { from: "src/assets/loader", to: "loader" },
        // The desktop builds download the lip-sync model on first use.
        ...(isDesktopBuild ? [] : [{
          from: "node_modules/lip-sync-engine/dist/wasm",
          to: "wasm",
        }]),
        {
          from: "node_modules/lip-sync-engine/dist/worker.js",
          to: "wasm/worker.js",
        },
      ],
    }),
    ...(isProd ? [new MiniCssExtractPlugin({
      filename: 'style.css'
    })] : []),
    // Workers load from the bundle's own public path (/forge/ in dev, beside forge.js when built).
    new MonacoWebpackPlugin({
      globalAPI: true,
      languages: ['json']
    }),
  ],
  resolve: commonResolve,
  externals: [
    {
      fs: 'window.fs',
      '@apps/forge/KotOR': 'KotOR',
      '@/apps/forge/KotOR': 'KotOR',
      '@/KotOR': 'KotOR',
    },
    // Engine modules come from the KotOR library Forge runs on, never a second
    // bundled copy: two copies keep separate state (settings, managers, the
    // game file system) and fail `instanceof` across the boundary. Every name
    // Forge imports from them must be exported by src/KotOR.ts
    // (src/tests/apps/forge/forgeEngineImports.test.ts checks this).
    ({ request }, callback) => {
      if (/^@(core|engine)\//.test(request)) {
        return callback(null, 'KotOR');
      }
      return callback();
    },
  ],
  output: {
    filename: '[name].js',
    path: outputPath('forge'),
    globalObject: 'this',
    ...makeDevOutput('/forge/', 'kotor-forge'),
    assetModuleFilename: (pathData) => {
      const { filename } = pathData;
      if (filename.endsWith('.ts')) {
        return '[name].js';
      } else {
        return '[name][ext]';
      }
    },
  },
});
