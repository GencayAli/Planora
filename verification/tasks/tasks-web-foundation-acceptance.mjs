// Actual Expo Web SQLite verification in disposable Chrome profiles.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const webPort = 47199;
const cdpPort = 9265;
const base = `http://127.0.0.1:${webPort}`;
const profileFresh = mkdtempSync(join(tmpdir(), 'planora-tasks-fresh-'));
const profileUpgrade = mkdtempSync(join(tmpdir(), 'planora-tasks-upgrade-'));
const env = { ...process.env, PLANORA_WEB_PORT: String(webPort) };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;
let sockets = [];

async function waitFor(url) {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* startup */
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

async function startBrowser(profile) {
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

async function openTab(mode = 'verify') {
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
  await page.command('Page.navigate', { url: `${base}/phase4b-verification?mode=${mode}` });
  return { target, page };
}

async function closeTab(target) {
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${target.id}`);
}

async function state(page) {
  const response = await page.command('Runtime.evaluate', {
    expression: `({text:document.body?.innerText??'',
      result:document.querySelector('[data-testid="tasks-web-foundation-result"]')?.textContent??null,
      workers:window.__planoraWorkers??null})`,
    returnByValue: true,
  });
  if (response.result?.exceptionDetails)
    throw new Error(JSON.stringify(response.result.exceptionDetails));
  return response.result?.result?.value;
}

async function until(page, predicate, label) {
  let last;
  for (let i = 0; i < 120; i += 1) {
    last = await state(page);
    if (last.result?.startsWith('FAIL')) throw new Error(`${label}: ${last.result}`);
    if (predicate(last)) return last;
    await pause(100);
  }
  throw new Error(`Timed out ${label}: ${JSON.stringify(last)}`);
}

function passResult(value, label) {
  if (!value.result?.startsWith('PASS ')) throw new Error(`Missing ${label} result`);
  return JSON.parse(value.result.slice(5));
}

function removeProfile(profile) {
  const actual = realpathSync(profile);
  const allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Refusing to remove ${actual}`);
  rmSync(actual, { recursive: true, force: true, maxRetries: 30, retryDelay: 250 });
}

try {
  await waitFor(base);
  await startBrowser(profileFresh);
  const fresh = await openTab('fresh');
  const first = passResult(
    await until(fresh.page, (s) => s.result?.startsWith('PASS'), 'fresh'),
    'fresh',
  );
  if (first.version !== 3 || first.objects !== 16 || !first.repeated)
    throw new Error('Fresh schema mismatch');
  console.log('Fresh initialization: PASS');
  await stopBrowser();

  await startBrowser(profileUpgrade);
  let owner = await openTab('upgrade');
  const upgraded = passResult(
    await until(owner.page, (s) => s.result?.startsWith('PASS'), 'upgrade'),
    'upgrade',
  );
  if (
    upgraded.version !== 3 ||
    upgraded.objects !== 16 ||
    upgraded.task !== 'Synthetic Task' ||
    upgraded.calendar !== 'Synthetic Calendar' ||
    upgraded.note !== 'Synthetic Notes β' ||
    !upgraded.repeated ||
    upgraded.settings !== 'elegant-planner'
  )
    throw new Error(`Upgrade verification missing: ${JSON.stringify(upgraded)}`);
  console.log('Version-2 upgrade, Tasks constraints, Calendar, Notes, and Settings: PASS');

  await owner.page.command('Page.navigate', { url: `${base}/phase4b-verification?mode=verify` });
  passResult(
    await until(owner.page, (s) => s.result?.startsWith('PASS'), 'navigation'),
    'navigation',
  );
  console.log('Navigation and repeated initialization: PASS');
  await owner.page.command('Page.reload', { ignoreCache: true });
  passResult(await until(owner.page, (s) => s.result?.startsWith('PASS'), 'reload'), 'reload');
  console.log('Browser reload: PASS');

  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  passResult(
    await until(owner.page, (s) => s.result?.startsWith('PASS'), 'offline reopening'),
    'offline',
  );
  console.log('Offline reopening: PASS');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  await stopBrowser();
  await startBrowser(profileUpgrade);
  owner = await openTab('verify');
  passResult(await until(owner.page, (s) => s.result?.startsWith('PASS'), 'restart'), 'restart');
  console.log('Browser restart: PASS');

  const waiting = await openTab('verify');
  const waitState = await until(
    waiting.page,
    (s) => s.text.includes('This tab is waiting to protect your data.'),
    'waiting tab',
  );
  if (waitState.workers !== 0) throw new Error(`Waiting tab created ${waitState.workers} workers`);
  await closeTab(owner.target);
  passResult(await until(waiting.page, (s) => s.result?.startsWith('PASS'), 'handoff'), 'handoff');
  console.log('Two-tab handoff, zero waiting-tab workers: PASS');
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  removeProfile(profileFresh);
  removeProfile(profileUpgrade);
}
