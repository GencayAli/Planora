// Actual installed Expo Web SQLite, disposable Chrome profile, fixed feature DB filename.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const webPort = 47197,
  cdpPort = 9263;
const base = `http://127.0.0.1:${webPort}`;
const profile = mkdtempSync(join(tmpdir(), 'planora-notes-repository-'));
const env = { ...process.env, PLANORA_WEB_PORT: String(webPort) };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
let chrome,
  sockets = [];

async function waitFor(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* starting */
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
}
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  return {
    command(method, params = {}) {
      return new Promise((done) => {
        const next = ++id;
        pending.set(next, done);
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}
async function startBrowser() {
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { cwd: root, env, stdio: 'ignore', windowsHide: true },
  );
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
}
async function stopBrowser() {
  sockets.forEach((socket) => socket.close());
  sockets = [];
  const process = chrome;
  chrome = undefined;
  if (process && process.exitCode === null) {
    process.kill();
    await new Promise((done) => process.once('exit', done));
  }
  await pause(250);
}
async function openTab(mode, expect = '') {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers=0; const OriginalWorker=window.Worker;
      window.Worker=class extends OriginalWorker {
        constructor(...args) { window.__planoraWorkers++; super(...args); }
      };`,
  });
  await page.command('Page.navigate', {
    url: `${base}/phase3c-verification?mode=${mode}&expect=${expect}`,
  });
  return { target, page };
}
async function state(page) {
  const response = await page.command('Runtime.evaluate', {
    expression: `({text:document.body?.innerText??'',
      result:document.querySelector('[data-testid="notes-repository-result"]')?.textContent??null,
      workers:window.__planoraWorkers??null})`,
    returnByValue: true,
  });
  if (response.result?.exceptionDetails)
    throw new Error(JSON.stringify(response.result.exceptionDetails));
  return response.result?.result?.value;
}
async function until(page, predicate, label) {
  let last;
  for (let i = 0; i < 150; i++) {
    last = await state(page);
    if (last.result?.startsWith('FAIL')) throw new Error(`${label}: ${last.result}`);
    if (predicate(last)) return last;
    await pause(100);
  }
  throw new Error(`Timed out ${label}: ${JSON.stringify(last)}`);
}
function pass(state, label) {
  if (!state.result?.startsWith('PASS ')) throw new Error(`Missing ${label} result`);
  return JSON.parse(state.result.slice(5));
}
async function navigate(page, mode, expect = '') {
  await page.command('Page.navigate', {
    url: `${base}/phase3c-verification?mode=${mode}&expect=${expect}`,
  });
  return pass(await until(page, (s) => s.result?.startsWith('PASS'), mode), mode);
}
try {
  await waitFor(base);
  await startBrowser();
  let owner = await openTab('seed');
  const seeded = pass(await until(owner.page, (s) => s.result?.startsWith('PASS'), 'seed'), 'seed');
  if (seeded.settings !== 'elegant-planner') throw new Error('Settings seed mismatch');
  console.log(
    'Expo Web create, rename, content, reorder, soft delete, conflicts, Calendar, Settings: PASS',
  );
  await navigate(owner.page, 'verify');
  await owner.page.command('Page.reload', { ignoreCache: true });
  pass(await until(owner.page, (s) => s.result?.startsWith('PASS'), 'reload'), 'reload');
  console.log('Browser reload: PASS');
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await navigate(owner.page, 'offline', 'offline');
  console.log('Offline SQLite write: PASS');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await stopBrowser();
  await startBrowser();
  owner = await openTab('verify', 'offline');
  pass(await until(owner.page, (s) => s.result?.startsWith('PASS'), 'restart'), 'restart');
  console.log('Browser restart: PASS');
  const waiting = await openTab('verify', 'offline');
  const blocked = await until(
    waiting.page,
    (s) => s.text.includes('This tab is waiting to protect your data.'),
    'waiting tab',
  );
  if (blocked.workers !== 0) throw new Error(`Waiting tab created ${blocked.workers} workers`);
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  pass(await until(waiting.page, (s) => s.result?.startsWith('PASS'), 'handoff'), 'handoff');
  console.log('Two-tab ownership handoff and zero waiting-tab workers: PASS');
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile),
    allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Refusing to remove ${actual}`);
  rmSync(actual, { recursive: true, force: true });
}
