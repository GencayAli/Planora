// Temporary-route isolation of Settings and Calendar handoff in disposable Chrome.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';

const mode = process.argv[2];
const transfer = process.argv[3] ?? 'close';
if (!['settings', 'calendar', 'both'].includes(mode) || !['close', 'reload'].includes(transfer)) {
  throw new Error('Usage: g2-handoff-driver.mjs settings|calendar|both close|reload');
}
const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-g2-'));
const webPort = '47188';
const cdpPort = '9254';
const base = `http://127.0.0.1:${webPort}`;
const url =
  mode === 'settings'
    ? `${base}/`
    : `${base}/g2-isolation${mode === 'calendar' ? '?mode=calendar-only' : ''}`;
const env = { ...process.env, PLANORA_WEB_PORT: webPort };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
const chrome = spawn(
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

async function waitFor(endpoint) {
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(endpoint)).ok) return;
    } catch {
      /* local startup */
    }
    await pause(100);
  }
  throw new Error(`Endpoint unavailable: ${endpoint}`);
}

async function connect(endpoint) {
  const socket = new WebSocket(endpoint);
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
  await client.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__g2Workers=0; window.__g2WorkerEvents=[];
      const OriginalWorker=window.Worker;
      window.Worker=class extends OriginalWorker {
        constructor(...args) { window.__g2Workers+=1;
          window.__g2WorkerEvents.push({at:Date.now(),kind:'create',url:String(args[0])});
          super(...args); }
      };`,
  });
  return client;
}

async function newPage() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const client = await page(target);
  await client.command('Page.navigate', { url });
  return { target, client };
}

async function state(client) {
  const reply = await client.command('Runtime.evaluate', {
    expression: `({
      ownership:window[Symbol.for('planora.webSqliteStorageOwnership.v1')]?.getSnapshot()??null,
      workers:window.__g2Workers??null, workerEvents:window.__g2WorkerEvents??[],
      waiting:document.body?.innerText?.includes('This tab is waiting to protect your data.')??false,
      probe:document.querySelector('[data-testid="g2-simple-result"]')?.textContent??null,
      app:!!document.querySelector('[data-testid="nav-settings"]'),
      settingsOptions:!!document.querySelector('[data-testid="design-digital-workspace"]'),
      selected:document.body?.innerText?.includes('WORKSPACE / SETTINGS')??false,
      storageFailure:document.body?.innerText?.includes('Planora storage could not be opened.')??false
    })`,
    returnByValue: true,
  });
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}

async function until(client, predicate, label) {
  let last;
  for (let i = 0; i < 120; i += 1) {
    last = await state(client);
    if (last?.probe?.startsWith('FAIL') || last?.storageFailure)
      throw new Error(`${label}: ${JSON.stringify(last)}`);
    if (predicate(last)) return last;
    await pause(100);
  }
  throw new Error(`${label}: ${JSON.stringify(last)}`);
}

async function ready(client, label) {
  return until(
    client,
    (value) =>
      value.ownership === 'owned' &&
      (mode === 'settings' ? value.app : value.probe?.startsWith('PASS')),
    label,
  );
}

let control;
let owner;
let waiter;
try {
  await waitFor(`${base}/`);
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  control = await browser();
  const targetEvents = [];
  control.socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.method?.startsWith('Target.target'))
      targetEvents.push({
        at: Date.now(),
        method: message.method,
        id: message.params?.targetId ?? message.params?.targetInfo?.targetId,
        type: message.params?.targetInfo?.type,
      });
  });
  await control.command('Target.setDiscoverTargets', { discover: true });
  const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const initial = list.find((item) => item.type === 'page' && item.url === 'about:blank');
  if (!initial) throw new Error('Initial page unavailable');
  owner = { target: initial, client: await page(initial) };
  await owner.client.command('Page.navigate', { url });
  const first = await ready(owner.client, 'first owner');
  await owner.client.command('Page.reload', { ignoreCache: true });
  const oneTabReopen = await ready(owner.client, 'one-tab reopen');

  if (mode === 'settings') {
    await owner.client.command('Runtime.evaluate', {
      expression: `document.querySelector('[data-testid="nav-settings"]').click()`,
    });
    await until(owner.client, (value) => value.settingsOptions, 'Settings route');
    await owner.client.command('Runtime.evaluate', {
      expression: `document.querySelector('[data-testid="design-digital-workspace"]').click()`,
    });
    await until(owner.client, (value) => value.selected, 'Settings selection');
  }

  waiter = await newPage();
  const waiting = await until(waiter.client, (value) => value.waiting, 'waiting tab');
  if (waiting.workers !== 0 || waiting.probe || waiting.app)
    throw new Error('Waiting tab opened SQLite');
  const beforeTransfer = Date.now();
  if (transfer === 'close') {
    await control.command('Target.closeTarget', { targetId: owner.target.id });
    owner.client.socket.close();
    owner = null;
  } else {
    await owner.client.command('Page.reload', { ignoreCache: true });
  }
  const handoff = await ready(waiter.client, 'handoff');
  const afterTransfer = Date.now();
  let settingsPreserved = null;
  if (mode === 'settings') {
    await waiter.client.command('Runtime.evaluate', {
      expression: `document.querySelector('[data-testid="nav-settings"]').click()`,
    });
    settingsPreserved = (
      await until(waiter.client, (value) => value.selected, 'Settings preserved after handoff')
    ).selected;
  }
  const oldOwnerAfterReload =
    transfer === 'reload'
      ? await until(owner.client, (value) => value.waiting, 'reloaded former owner waits')
      : null;

  let repeated = 0;
  if (mode === 'both' && transfer === 'close') {
    for (let i = 0; i < 5; i += 1) {
      const next = await newPage();
      const nextWaiting = await until(next.client, (value) => value.waiting, `cycle ${i + 1} wait`);
      if (nextWaiting.workers !== 0) throw new Error(`Cycle ${i + 1} opened worker before lock`);
      await control.command('Target.closeTarget', { targetId: waiter.target.id });
      waiter.client.socket.close();
      waiter = next;
      await ready(waiter.client, `cycle ${i + 1} handoff`);
      repeated += 1;
    }
  }

  const targetTypes = new Map(
    targetEvents.filter((event) => event.type).map((event) => [event.id, event.type]),
  );
  const destroyed = targetEvents
    .filter((event) => event.method === 'Target.targetDestroyed')
    .map((event) => ({ at: event.at, type: targetTypes.get(event.id) ?? 'unknown' }));
  const summary = (value) => ({
    ownership: value?.ownership,
    workers: value?.workers,
    waiting: value?.waiting,
    probe: value?.probe,
    app: value?.app,
    selected: value?.selected,
    workerEvents: value?.workerEvents,
  });
  console.log(
    JSON.stringify({
      result: 'PASS',
      mode,
      transfer,
      first: summary(first),
      oneTabReopen: summary(oneTabReopen),
      waiting: summary(waiting),
      beforeTransfer,
      afterTransfer,
      handoff: summary(handoff),
      settingsPreserved,
      oldOwnerAfterReload: summary(oldOwnerAfterReload),
      repeated,
      destroyed,
      workerCreated: targetEvents.filter(
        (event) => event.method === 'Target.targetCreated' && event.type === 'worker',
      ).length,
    }),
  );
} finally {
  owner?.client.socket.close();
  waiter?.client.socket.close();
  try {
    await control?.command('Browser.close');
  } catch {
    chrome.kill();
  }
  control?.socket.close();
  server.kill();
  await pause(500);
  if (profile.startsWith(tmpdir() + '\\')) rmSync(profile, { recursive: true, force: true });
}
