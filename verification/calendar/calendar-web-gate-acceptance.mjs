// Exercises the temporary Expo route in a disposable Chrome profile.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-2b2b-'));
const webPort = '47186';
const cdpPort = '9252';
const base = `http://127.0.0.1:${webPort}`;
const probeUrl = `${base}/phase2b2b-verification`;
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const env = { ...process.env, PLANORA_WEB_PORT: webPort };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Wait for the local server or browser to bind.
    }
    await pause(100);
  }
  throw new Error(`Local endpoint did not start: ${url}`);
}

function startChrome(url) {
  chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      url,
    ],
    { cwd: root, env, stdio: 'ignore', windowsHide: true },
  );
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  return {
    socket,
    command(method, params = {}) {
      return new Promise((resolve) => {
        const next = ++id;
        pending.set(next, resolve);
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}

async function browser() {
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  return connect(version.webSocketDebuggerUrl);
}

async function page(target) {
  const client = await connect(target.webSocketDebuggerUrl);
  await client.command('Runtime.enable');
  await client.command('Page.enable');
  return client;
}

async function initialPage(url = `${base}/`) {
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const target = targets.find((item) => item.type === 'page' && item.url === 'about:blank');
  if (!target) throw new Error('Initial app tab unavailable');
  const client = await page(target);
  await client.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers = 0;
      const OriginalWorker = window.Worker;
      window.Worker = class extends OriginalWorker {
        constructor(...args) { window.__planoraWorkers += 1; super(...args); }
      };`,
  });
  await client.command('Page.navigate', { url });
  return { target, client };
}

async function newPage() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const client = await page(target);
  await client.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers = 0;
      const OriginalWorker = window.Worker;
      window.Worker = class extends OriginalWorker {
        constructor(...args) { window.__planoraWorkers += 1; super(...args); }
      };`,
  });
  await client.command('Page.navigate', { url: probeUrl });
  return { target, client };
}

async function evaluate(client, expression) {
  const reply = await client.command('Runtime.evaluate', { expression, returnByValue: true });
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}

async function state(client) {
  return evaluate(
    client,
    `({text:document.body?.innerText??'', workers:window.__planoraWorkers??null,
      ownership:window[Symbol.for('planora.webSqliteStorageOwnership.v1')]?.getSnapshot()??null,
      probe:document.querySelector('[data-testid="calendar-web-gate-result"]')?.textContent??null,
      app:!!document.querySelector('[data-testid="nav-settings"]'),
      settingsOptions:!!document.querySelector('[data-testid="design-digital-workspace"]')})`,
  );
}

async function until(client, predicate, label) {
  let last;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    last = await state(client);
    if (last.probe?.startsWith('FAIL')) throw new Error(`${label}: ${JSON.stringify(last)}`);
    if (predicate(last)) return last;
    await pause(100);
  }
  throw new Error(`${label}: ${JSON.stringify(last)}`);
}

async function expectProbe(client, label) {
  const result = await until(client, (value) => value.probe?.startsWith('PASS'), label);
  const payload = JSON.parse(result.probe.slice(5));
  if (
    payload.version !== 1 ||
    payload.rowCount !== 1 ||
    payload.rollback !== true ||
    payload.unknownVersion !== true
  ) {
    throw new Error(`${label}: unexpected payload ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function closeTab(target) {
  const control = await browser();
  await control.command('Target.closeTarget', { targetId: target.id });
  control.socket.close();
}

async function closeBrowser() {
  try {
    const control = await browser();
    await control.command('Browser.close');
    control.socket.close();
  } catch {
    chrome?.kill();
  }
  await pause(500);
}

try {
  await waitFor(`${base}/`);
  startChrome('about:blank');
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  let owner = await initialPage();
  await until(owner.client, (value) => value.app, 'initial Settings startup');
  await evaluate(owner.client, `document.querySelector('[data-testid="nav-settings"]').click()`);
  await until(owner.client, (value) => value.settingsOptions, 'Settings route');
  await evaluate(
    owner.client,
    `document.querySelector('[data-testid="design-digital-workspace"]').click()`,
  );
  await until(
    owner.client,
    (value) => value.text.includes('WORKSPACE / SETTINGS'),
    'Settings selection',
  );
  await owner.client.command('Page.navigate', { url: probeUrl });
  const first = await expectProbe(owner.client, 'first Calendar initialization');
  console.log(JSON.stringify({ checkpoint: 'first', first, state: await state(owner.client) }));

  const waiter = await newPage();
  const waiting = await until(
    waiter.client,
    (value) => value.text.includes('This tab is waiting to protect your data.'),
    'waiting tab',
  );
  if (waiting.workers !== 0 || waiting.probe)
    throw new Error('waiter opened SQLite before ownership');
  console.log(JSON.stringify({ checkpoint: 'waiting', waiting, atUtcMs: Date.now() }));
  await closeTab(owner.target);
  console.log(JSON.stringify({ checkpoint: 'owner-close-ack', atUtcMs: Date.now() }));
  owner.client.socket.close();
  owner = waiter;
  const handoff = await expectProbe(owner.client, 'two-tab handoff');
  await owner.client.command('Page.navigate', { url: base });
  await until(owner.client, (value) => value.app, 'handoff Settings startup');
  await evaluate(owner.client, `document.querySelector('[data-testid="nav-settings"]').click()`);
  await until(owner.client, (value) => value.settingsOptions, 'handoff Settings route');
  const handoffSettings = await until(
    owner.client,
    (value) => value.text.includes('WORKSPACE / SETTINGS'),
    'handoff Settings preference',
  );
  await owner.client.command('Page.navigate', { url: probeUrl });
  await expectProbe(owner.client, 'handoff return to Calendar');
  await owner.client.command('Page.reload', { ignoreCache: true });
  const reload = await expectProbe(owner.client, 'reload persistence');

  await closeBrowser();
  startChrome('about:blank');
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  owner = await initialPage(probeUrl);
  const restart = await expectProbe(owner.client, 'browser restart persistence');
  await owner.client.command('Page.navigate', { url: base });
  await until(owner.client, (value) => value.app, 'restart Settings startup');
  await evaluate(owner.client, `document.querySelector('[data-testid="nav-settings"]').click()`);
  await until(owner.client, (value) => value.settingsOptions, 'restart Settings route');
  const restartSettings = await until(
    owner.client,
    (value) => value.text.includes('WORKSPACE / SETTINGS'),
    'restart Settings preference',
  );
  await owner.client.command('Page.navigate', { url: probeUrl });
  await expectProbe(owner.client, 'restart return to Calendar');
  await owner.client.command('Network.enable');
  await owner.client.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.client.command('Page.reload', { ignoreCache: false });
  const offline = await expectProbe(owner.client, 'offline reopening');

  console.log(
    JSON.stringify({
      result: 'PASS',
      first,
      waitingWorkers: waiting.workers,
      handoff,
      handoffSettings: handoffSettings.text.includes('WORKSPACE / SETTINGS'),
      reload,
      restart,
      restartSettings: restartSettings.text.includes('WORKSPACE / SETTINGS'),
      offline,
    }),
  );
  owner.client.socket.close();
} finally {
  await closeBrowser();
  server.kill();
  if (profile.startsWith(tmpdir() + '\\')) rmSync(profile, { recursive: true, force: true });
}
