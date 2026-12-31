/**
 * Fights a combat simulator scenario many times over in a Chrome without a
 * window, and prints what came of it.
 *
 *   npm run combat-report -- fights/malak.combat --project ../my-mod --game "C:/Games/swkotor"
 *
 * Reads the game and the project, and writes to neither.
 * Ends with 0 when every check passed, 1 when one failed, and 2 when it could not be run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { findChrome, startChrome } from './lib/headlessChrome.mjs';
import { placeIn, serveFolders } from './lib/serveFolders.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const READY_MS = 120000;
const DRIVERS = ['fight', 'careful', 'clumsy'];

const HELP = `npm run combat-report -- <scenario> --game <folder> [options]

  <scenario>            The .combat file, from the project's folder
  --game <folder>       Where the game is installed. KOTOR_PATH or TSL_PATH when left out
  --project <folder>    The Forge project. The folder you are in when left out
  --runs <number>       Fights of each kind. 20 when left out
  --seed <number>       Seed of the first fight. 1 when left out
  --heroes <which>      one, two or both. Both when left out. Two need multiplayer
  --drivers <list>      Of fight, careful and clumsy, with commas. fight,careful when left out
  --json <file>         Also write everything that was counted to this file
  --app <address>       A running Forge to use, such as http://localhost:8080/forge/. The built one when left out
  --chrome <file>       The Chrome to use, when it is not found by itself`;

function readOptions() {
  const text = { type: 'string' };
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      game: text, project: { ...text, default: '.' }, runs: { ...text, default: '20' }, seed: { ...text, default: '1' },
      heroes: { ...text, default: 'both' }, drivers: { ...text, default: 'fight,careful' },
      json: text, app: text, chrome: text, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    process.exit(0);
  }
  const [scenario] = positionals;
  if (!scenario || positionals.length > 1) throw new Error(`Give one scenario.\n\n${HELP}`);
  const project = path.resolve(values.project);
  const file = placeIn(project, scenario);
  if (!file || !fs.existsSync(file)) throw new Error(`There is no ${scenario} in ${project}.`);
  const isTSL = /"game"\s*:\s*"k2"/.test(fs.readFileSync(file, 'utf8'));
  const game = values.game ?? process.env[isTSL ? 'TSL_PATH' : 'KOTOR_PATH'];
  if (!game) throw new Error(`Say where the game is with --game.\n\n${HELP}`);
  if (!fs.existsSync(path.join(game, 'chitin.key'))) throw new Error(`There is no game in ${game}.`);
  const [runs, seed] = ['runs', 'seed'].map((name) => {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < (name === 'runs' ? 1 : 0) || (name === 'runs' && value > 500)) throw new Error(`--${name} ${values[name]} can't be used.`);
    return value;
  });
  if (!['one', 'two', 'both'].includes(values.heroes)) throw new Error('--heroes is one, two or both.');
  const drivers = values.drivers.split(',').map((name) => name.trim());
  if (!drivers.length || drivers.some((name) => !DRIVERS.includes(name))) throw new Error(`--drivers takes ${DRIVERS.join(', ')}.`);
  const chrome = values.chrome ?? findChrome();
  if (!chrome || !fs.existsSync(chrome)) throw new Error('Chrome was not found. Say where it is with --chrome.');
  const site = values.app ? undefined : path.join(HERE, '../dist');
  if (site && !fs.existsSync(path.join(site, 'forge/index.html'))) throw new Error('Build Forge first with npm run webpack:dev, or give a running one with --app.');
  return {
    chrome, site, game, project, app: values.app, json: values.json, key: isTSL ? 'tsl' : 'kotor',
    form: { scenario: path.relative(project, file).replaceAll('\\', '/'), runs, seed, drivers, heroes: values.heroes },
  };
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Shows how far it is, on one line when there is someone to see it. */
function showProgress(done, of, started) {
  const seconds = (Date.now() - started) / 1000;
  const left = done ? `, about ${Math.ceil(seconds / done * (of - done) / 60)} min left` : '';
  const line = `${done} of ${of} fights${done < of ? left : ''}`;
  if (process.stderr.isTTY) process.stderr.write(`\r${line.padEnd(50)}${done === of ? '\n' : ''}`);
  else if (done === of || done % 10 === 0) console.error(line);
}

async function main() {
  const { chrome, site, game, project, app, json, key, form } = readOptions();
  const server = await serveFolders({ folders: { game, project }, site, origin: app && new URL(app).origin });
  const browser = await startChrome(chrome).catch(async (e) => {
    await server.close();
    throw e;
  });
  const close = async () => {
    await browser.close();
    await server.close();
  };
  process.once('SIGINT', () => { void close().then(() => process.exit(2)); });
  try {
    const { page } = browser;
    const address = new URL(app ?? `${server.url}/forge/`);
    address.searchParams.set('key', key);
    await page.send('Page.enable');
    // The built Forge's offline worker would sit between the page and every read of the game's files. The
    // console keeps all it is given, and with it the areas of fights long over.
    const source = `delete Navigator.prototype.serviceWorker;
for (const kind of ['log', 'info', 'debug', 'warn', 'error']) console[kind] = () => {};
${fs.readFileSync(path.join(HERE, 'lib/readOnlyFolders.page.js'), 'utf8')}`;
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await page.send('Page.navigate', { url: address.href });
    console.error('Starting Forge');
    for (const until = Date.now() + READY_MS; !(await page.evaluate('typeof window.runCombatReport').catch(() => '')).startsWith('function');) {
      if (Date.now() > until) throw new Error(`Forge did not start at ${address.href}`);
      await sleep(250);
    }
    console.error('Loading the fight');
    await page.evaluate(`void (window.combatReport = { progress: null }, runCombatReport({
      ...${JSON.stringify(form)},
      game: readOnlyFolder(${JSON.stringify(`${server.url}/folders/game`)}, 'game'),
      project: readOnlyFolder(${JSON.stringify(`${server.url}/folders/project`)}, 'project'),
      onProgress: (done, of) => { combatReport.progress = [done, of]; },
    }).then((result) => { combatReport.result = result; }, (e) => { combatReport.problem = e?.message ?? String(e); }))`);
    let shown = -1;
    let started = 0;
    for (;;) {
      const { progress, problem, isDone } = await page.evaluate('({ progress: combatReport.progress, problem: combatReport.problem, isDone: !!combatReport.result })');
      if (problem) throw new Error(problem);
      if (progress && progress[0] !== shown) {
        started ||= Date.now();
        [shown] = progress;
        showProgress(...progress, started);
      }
      if (isDone) break;
      await sleep(500);
    }
    const { report, text } = await page.evaluate('combatReport.result');
    console.log(`\n${text}`);
    if (json) fs.writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
    return report.checks.every(({ passed }) => passed) ? 0 : 1;
  } finally {
    await close();
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}
