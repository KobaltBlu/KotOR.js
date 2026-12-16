const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require("copy-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const {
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
} = require('./common');

module.exports = (barName, color) => ({
  name: 'debugger',
  mode: isProd ? 'production' : 'development',
  cache: makeCache('debugger', __filename),
  ...makeProdOptimization(),
  entry: {
    debugger: [
      './src/apps/debugger/index.tsx'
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
          tsconfig: 'tsconfig.debugger.json',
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
      template: 'src/apps/debugger/index.html'
    }),
    ...makeTargetHtmlPlugins(),
    new CopyPlugin({
      patterns: [
        { from: "src/assets/icons/icon.ico", to: "favicon.ico" },
      ],
    }),
    ...(isProd ? [new MiniCssExtractPlugin({
      filename: 'style.css'
    })] : []),
  ],
  // The inspector pulls in engine modules but never draws, so it leaves out
  // the texture upscaler's networks (3 MB) that the game ships.
  resolve: { ...commonResolve, alias: { ...commonResolve.alias, 'anime4k-webgpu': false } },
  externals: {
    fs: 'window.fs',
    '@apps/debugger/KotOR': 'KotOR',
    '@/apps/debugger/KotOR': 'KotOR',
  },
  output: {
    filename: '[name].js',
    path: outputPath('debugger'),
    globalObject: 'this',
    ...makeDevOutput('/debugger/', 'kotor-debugger'),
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
