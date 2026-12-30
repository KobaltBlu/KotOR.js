import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const START_MS = 30000;
const CLOSE_MS = 5000;

const PLACES = {
  win32: ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].filter((name) => process.env[name]).flatMap((name) => [
    path.join(process.env[name], 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env[name], 'Microsoft/Edge/Application/msedge.exe'),
  ]),
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
};

export const findChrome = () => (PLACES[process.platform] ?? []).find((place) => fs.existsSync(place));

/** Starts a Chrome of its own without a window, on an empty profile that goes when it closes. */
export async function startChrome(program) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kotor-combat-report-'));
  const chrome = spawn(program, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu', '--mute-audio', '--window-size=1280,720', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ended = new Promise((resolve) => { chrome.once('exit', resolve).once('error', resolve); });
  let page;
  const close = async () => {
    // Asked to close it takes its own processes along, and they let go of the folder.
    page?.send('Browser.close').catch(() => {});
    const timer = setTimeout(() => chrome.kill(), page ? CLOSE_MS : 0);
    await ended;
    clearTimeout(timer);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
    } catch {
      console.error(`The temporary folder ${profile} could not be removed.`);
    }
  };
  try {
    const browser = await new Promise((resolve, reject) => {
      let said = '';
      const timer = setTimeout(() => reject(new Error('Chrome did not start.')), START_MS);
      chrome.once('error', reject);
      chrome.once('exit', () => reject(new Error(`Chrome closed again. ${said.slice(-400)}`)));
      chrome.stderr.on('data', (data) => {
        said += data;
        const [, url] = /DevTools listening on (\S+)/.exec(said) ?? [];
        if (!url) return;
        clearTimeout(timer);
        resolve(url);
      });
    });
    const pages = await (await fetch(`http://${new URL(browser).host}/json`)).json();
    page = await connect(pages.find(({ type }) => type === 'page').webSocketDebuggerUrl);
    return { page, close };
  } catch (e) {
    await close();
    throw e;
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Chrome can’t be reached.'));
  });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, error, result } = JSON.parse(data);
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(new Error(error.message));
    else call?.resolve(result);
  };
  socket.onclose = () => {
    for (const { reject } of waiting.values()) reject(new Error('Chrome closed.'));
    waiting.clear();
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  return {
    send,
    /** Runs script in the page and waits for what it returns. */
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split('\n    at ')[0] ?? exceptionDetails.text);
      return result.value;
    },
  };
}
