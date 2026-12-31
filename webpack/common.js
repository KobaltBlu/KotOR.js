const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const WebpackBar = require('webpackbar');
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const ReactRefreshWebpackPlugin = require('@pmmmwh/react-refresh-webpack-plugin');
const { EsbuildPlugin } = require('esbuild-loader');

const ROOT = path.resolve(__dirname, '..');

const packageJson = require('../package.json');
const version = packageJson.version;

const isProd = (process.env.NODE_ENV?.trim() === 'production');
const isServe = process.argv.includes('serve');
const isDevServe = !isProd && isServe;
const isVerbose = process.env.WEBPACK_VERBOSE === '1';

/**
 * Which release the build is for. `web` is the hosted site (and the dev
 * server); `electron` and `tauri` are the two desktop shells. Each is built
 * into its own folder so none ships another's files.
 */
const BUILD_TARGETS = { web: 'dist', electron: 'dist-electron', tauri: 'dist-tauri' };
const requestedTarget = process.env.BUILD_TARGET?.trim();
const buildTarget = Object.hasOwn(BUILD_TARGETS, requestedTarget ?? '') ? requestedTarget : 'web';
const isDesktopBuild = buildTarget !== 'web';
const OUTPUT_ROOT = path.resolve(ROOT, BUILD_TARGETS[buildTarget]);

/** An app's output folder under the target's root. */
function outputPath(subdir = '') {
  return path.resolve(OUTPUT_ROOT, subdir);
}

const srcPath = path.resolve(ROOT, 'src');

const scssRule = {
  test: /\.scss$/i,
  use: [
    isProd ? MiniCssExtractPlugin.loader : 'style-loader',
    {
      loader: 'css-loader',
      options: {
        url: false,
        sourceMap: !isProd,
        modules: {
          auto: /\.module\.(scss|sass|css)$/i,
        },
      }
    },
    {
      loader: 'sass-loader',
      options: {
        sourceMap: !isProd,
        sassOptions: {
          loadPaths: [path.join(srcPath, 'apps/forge/styles')],
          // Compressed output otherwise starts with a byte-order mark when a
          // stylesheet holds non-ASCII text. Production joins every
          // stylesheet into one file, which leaves that mark in front of the
          // next rule and breaks it (Forge's :root theme variables).
          charset: false,
        },
      }
    }
  ]
};

const cssRule = {
  test: /\.css$/i,
  use: [
    isProd ? MiniCssExtractPlugin.loader : 'style-loader',
    {
      loader: 'css-loader',
      options: {
        sourceMap: !isProd
      }
    }
  ]
};

const assetRules = [
  {
    test: /\.(png|svg|jpg|jpeg|gif)$/i,
    type: 'asset/resource',
  },
  {
    test: /\.(woff|woff2|eot|ttf|otf)$/i,
    type: 'asset/resource',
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
    // Models written as text are too.
    test: /\.mdl\.ascii$/,
    type: 'asset/source',
  }
];

const commonStats = isVerbose
  ? {
      colors: true,
      hash: true,
      version: true,
      timings: true,
      assets: true,
      chunks: true,
      modules: false,
      reasons: false,
      children: false,
      source: false,
      errors: true,
      errorDetails: true,
      warnings: true,
      publicPath: true,
    }
  : {
      colors: true,
      hash: false,
      version: false,
      timings: false,
      assets: false,
      chunks: false,
      modules: false,
      reasons: false,
      children: false,
      source: false,
      errors: true,
      errorDetails: false,
      warnings: false,
      publicPath: false,
    };

const commonResolve = {
  alias: {
    '@core': path.resolve(srcPath, 'core'),
    '@math': path.resolve(srcPath, 'math'),
    '@gpu': path.resolve(srcPath, 'gpu'),
    '@engine': path.resolve(srcPath, 'engine'),
    '@apps': path.resolve(srcPath, 'apps'),
    '@assets': path.resolve(srcPath, 'assets'),
    '@': srcPath,
  },
  extensions: ['.tsx', '.ts', '.js'],
  fallback: {
    "path": path.resolve(ROOT, 'webpack/shims/path.js'),
  }
};

/** Webpack filesystem cache keyed per compiler + mode. */
function makeCache(name, configPath) {
  const mode = isProd ? 'prod' : (isDevServe ? 'serve' : 'dev');
  return {
    type: 'filesystem',
    name: `kotor-${name}-${mode}-${buildTarget}`,
    buildDependencies: {
      config: [
        __filename,
        path.resolve(ROOT, 'webpack.config.js'),
        configPath,
      ].filter(Boolean),
    },
  };
}

/** Prod minify via esbuild (matches esbuild-loader transpile). */
function makeProdOptimization() {
  if (!isProd) return {};
  return {
    optimization: {
      minimizer: [
        new EsbuildPlugin({
          target: 'esnext',
          css: true,
          // Forge picks editors and inspector fields by class name; keep them.
          keepNames: true,
        }),
      ],
    },
  };
}

/** Dev source maps: richer for library, cheaper for apps. Prod: none. */
function makeDevtool(kind = 'app') {
  if (isProd) return false;
  if (process.env.WEBPACK_DEVTOOL) return process.env.WEBPACK_DEVTOOL;
  return kind === 'library' ? 'eval-source-map' : 'eval-cheap-module-source-map';
}

/**
 * The lip-sync model files Forge needs for LIP generation (about 40 MB). The
 * desktop builds leave them out and Forge downloads them the first time it
 * generates a LIP; the hashes pin the download to the installed release.
 */
const LIP_SYNC_FILES = ['lip-sync-engine.js', 'lip-sync-engine.wasm', 'lip-sync-engine.data'];
let lipSyncAssets;
function lipSyncModelAssets() {
  if (lipSyncAssets) return lipSyncAssets;
  const pkgDir = path.resolve(ROOT, 'node_modules/lip-sync-engine');
  const { version: libVersion } = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const files = {};
  for (const name of LIP_SYNC_FILES) {
    const bytes = fs.readFileSync(path.join(pkgDir, 'dist/wasm', name));
    files[name] = { sha256: require('crypto').createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  }
  lipSyncAssets = { remote: isDesktopBuild, version: libVersion, files };
  return lipSyncAssets;
}

function makeDefinePlugin() {
  return new webpack.DefinePlugin({
    'process.env.LIP_SYNC_MODEL': JSON.stringify(lipSyncModelAssets()),
    'process.env.VERSION': JSON.stringify(version),
    'VERSION': JSON.stringify(version),
    'process.env.BUILD_TARGET': JSON.stringify(buildTarget),
    // The hosted web build ships the offline worker; the dev server and the
    // desktop app don't.
    'process.env.OFFLINE_WORKER': JSON.stringify(String(!isDevServe && !isDesktopBuild)),
  });
}

/**
 * Content security policy for the desktop app's pages. Scripts may only come
 * from the app itself, so a remote page or injected markup can't run code
 * with the app's file-system access. Remote images, media, frames (store and
 * video embeds) and API requests stay allowed, and so are plain sockets: a game
 * hosted on the local network has no certificate.
 */
function desktopCsp(target) {
  // Electron serves the pages from file: URLs. Tauri serves them from its
  // own origin ('self') and carries its IPC over the ipc: scheme
  // (http://ipc.localhost on Windows).
  const app = target === 'electron' ? "'self' file:" : "'self'";
  const ipc = target === 'tauri' ? ' ipc: http://ipc.localhost' : '';
  return [
    `default-src ${app}`,
    `script-src ${app} blob: 'wasm-unsafe-eval'`,
    `worker-src ${app} blob:`,
    `style-src ${app} 'unsafe-inline'`,
    `img-src ${app} data: blob: https:`,
    `media-src ${app} data: blob: https:`,
    `font-src ${app} data:`,
    `connect-src ${app} data: blob: https: wss: ws:${ipc}`,
    "frame-src https:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

const ELECTRON_CSP = desktopCsp('electron');

const WEB_ONLY_BLOCK = /[ \t]*<!--\s*web-only:start\s*-->[\s\S]*?<!--\s*web-only:end\s*-->[ \t]*\r?\n?/g;

/**
 * Shapes an app's HTML for the build target. The hosted site keeps its
 * search and social markup (wrapped in `<!-- web-only:start/end -->`); the
 * desktop app drops it and gets a content security policy instead.
 */
class TargetHtmlPlugin {
  apply(compiler) {
    const HtmlWebpackPlugin = require('html-webpack-plugin');
    compiler.hooks.compilation.tap('TargetHtmlPlugin', (compilation) => {
      HtmlWebpackPlugin.getHooks(compilation).afterTemplateExecution.tap('TargetHtmlPlugin', (data) => {
        data.html = transformHtmlForTarget(data.html, buildTarget);
        return data;
      });
    });
  }
}

function transformHtmlForTarget(html, target) {
  if (target !== 'electron' && target !== 'tauri') return html;
  const stripped = html.replace(WEB_ONLY_BLOCK, '');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${desktopCsp(target)}">`;
  return stripped.replace(/<head([^>]*)>/i, (m) => `${m}
    ${meta}`);
}

function makeTargetHtmlPlugins() {
  return [new TargetHtmlPlugin()];
}

function makeWebpackBar(name, color) {
  return new WebpackBar({
    color,
    name,
    reporters: ['fancy'],
  });
}

function makeDevServer() {
  return {
    // PORT lets a second checkout (a worktree) serve beside the main one.
    port: Number(process.env.PORT) || 8080,
    hot: true,
    liveReload: false,
    compress: true,
    static: {
      directory: OUTPUT_ROOT,
      watch: false,
    },
    devMiddleware: {
      // Keep dist/ in sync for F5 debugging, but never write HMR payloads —
      // each update uses a unique hash and would otherwise accumulate forever.
      writeToDisk: (filePath) => !/\.hot-update\./.test(filePath),
    },
    historyApiFallback: {
      rewrites: [
        {
          // App routes without a trailing slash (exclude paths with file extensions)
          from: /^\/[^.]*[^/]$/,
          to: (context) => `${context.parsedUrl.pathname}/`,
        },
      ],
    },
    headers: {
      'Cache-Control': 'no-store',
    },
    client: {
      overlay: {
        errors: true,
        warnings: false,
        // Keep runtime/console errors in the browser console only;
        // the fullscreen overlay blocks the game client in dev.
        runtimeErrors: false,
      },
    },
    watchFiles: [
      outputPath('KotOR.js'),
      outputPath('bink-worker.js'),
      outputPath('worker-tex.js'),
      outputPath('server.js'),
    ],
  };
}

function makeHmrPlugins(isReactApp = false) {
  if (!isDevServe) {
    return [];
  }

  const plugins = [new webpack.HotModuleReplacementPlugin()];

  if (isReactApp) {
    plugins.push(new ReactRefreshWebpackPlugin({ overlay: false }));
  }

  return plugins;
}

function makeDevOutput(publicPath, uniqueName) {
  if (!isDevServe) {
    return {};
  }

  return {
    publicPath,
    uniqueName,
  };
}

function makeReactEsbuildOptions(baseOptions) {
  if (!isDevServe) {
    return baseOptions;
  }

  return {
    ...baseOptions,
    jsx: 'automatic',
    jsxDev: true,
  };
}

/**
 * Ignore rules for copying src/assets folders into a build: Photoshop source
 * files sit beside the images they produce but no page loads them.
 */
const copyGlobOptions = { ignore: ['**/*.psd'] };

module.exports = {
  ROOT,
  copyGlobOptions,
  OUTPUT_ROOT,
  buildTarget,
  isDesktopBuild,
  outputPath,
  ELECTRON_CSP,
  desktopCsp,
  transformHtmlForTarget,
  makeTargetHtmlPlugins,
  version,
  isProd,
  isServe,
  isDevServe,
  isVerbose,
  srcPath,
  scssRule,
  cssRule,
  assetRules,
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
  makeReactEsbuildOptions,
};
