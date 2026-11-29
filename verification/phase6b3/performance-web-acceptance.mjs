// Phase 6B-3: repeatable synthetic installed Expo Web measurements in one disposable profile.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6b3-'));
const root = realpathSync('.');
const webPort = 47333;
const cdpPort = 9373;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;
const sockets = [];
const log = (event, data = {}) => console.log(JSON.stringify({ event, ...data }));
const assert = (value, label) => {
  if (!value) throw new Error(label);
};

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* startup */
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
}
async function browser() {
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--enable-precise-memory-info',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
}
async function stopBrowser() {
  for (const socket of sockets) socket.close();
  const child = chrome;
  chrome = undefined;
  if (child?.exitCode === null) {
    child.kill();
    await Promise.race([new Promise((done) => child.once('exit', done)), pause(3000)]);
  }
  await pause(200);
}
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
  });
  let nextId = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    const request = pending.get(message.id);
    if (request) {
      clearTimeout(request.timer);
      request.resolve(message);
      pending.delete(message.id);
    }
  });
  socket.on('close', () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('CDP socket closed'));
    }
    pending.clear();
  });
  return {
    command(method, params = {}, timeoutMs = 300_000) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function evaluate(page, expression, timeoutMs = 300_000) {
  const reply = await page.command(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    timeoutMs,
  );
  if (reply.error) throw new Error(JSON.stringify(reply.error));
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}
async function until(page, expression, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await evaluate(page, expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function openTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('HeapProfiler.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__phase6b3Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6b3Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6b3-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6b3 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function afterGc(page) {
  const gc = await page.command('HeapProfiler.collectGarbage');
  if (gc.error) throw new Error(JSON.stringify(gc.error));
  const heap = await evaluate(page, 'window.__phase6b3.heap()');
  const usage = await page.command('Runtime.getHeapUsage');
  return { heap, cdp: usage.result };
}

const results = [];
const failures = [];
try {
  await waitFor(base);
  await browser();
  let owner = await openTab();
  await ready(owner.page);
  const chromeVersion = (await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json())
    .Browser;
  const environment = await evaluate(owner.page, 'window.__phase6b3.environment()');
  log('environment', { chromeVersion, os: process.platform, environment });
  await evaluate(owner.page, 'window.__phase6b3.initialize()');
  log('ua-memory-baseline', {
    result: await evaluate(owner.page, 'window.__phase6b3.uaMemory()', 30_000),
  });
  const miB = 1_048_576;
  for (const sizeMiB of [1, 5, 10, 25, 40, 49, 50]) {
    const targetBytes = sizeMiB * miB;
    const prepared = await evaluate(owner.page, `window.__phase6b3.prepare(${targetBytes})`);
    assert(prepared.remaining === 0, `Unfilled workload ${sizeMiB}`);
    const runs = [];
    const count = sizeMiB <= 10 ? 2 : 1;
    for (let index = 0; index < count; index++) {
      await afterGc(owner.page);
      log('measure-start', { sizeMiB, repeat: index + 1 });
      const phases = await evaluate(owner.page, 'window.__phase6b3.measure()');
      assert(phases.outputBytes === targetBytes, `Incorrect phase bytes at ${sizeMiB} MiB`);
      assert(
        phases.digestCalls === 1 && phases.digestBytes === targetBytes - 106,
        'SHA-256 input boundary',
      );
      await afterGc(owner.page);
      const actual = await evaluate(owner.page, 'window.__phase6b3.measureActual()');
      assert(actual.outputBytes === targetBytes, `Incorrect final bytes at ${sizeMiB} MiB`);
      const cleanup = await afterGc(owner.page);
      runs.push({
        ...phases,
        ...actual,
        phaseBaseline: phases.baseline,
        phaseOutputBytes: phases.outputBytes,
        afterGc: cleanup,
      });
      log('measure', { sizeMiB, repeat: index + 1, ...runs.at(-1) });
    }
    results.push({ sizeMiB, targetBytes, prepared, runs });
  }

  await evaluate(owner.page, 'window.__phase6b3.appendLastPage(1)');
  const over = await evaluate(owner.page, 'window.__phase6b3.attempt()');
  assert(
    !over.ok && over.error.includes('50 MiB') && over.phase === 'idle',
    'Above-limit export did not fail cleanly',
  );
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.checkRows()')).pages === 50,
    'Rows changed after over-limit failure',
  );
  await evaluate(owner.page, 'window.__phase6b3.truncateLastPage(1)');
  const exactly = await evaluate(owner.page, 'window.__phase6b3.attempt()');
  assert(exactly.ok && exactly.bytes === 50 * miB, 'Exact 50 MiB boundary did not recover');
  log('size-boundary', { exact: exactly, over });
  log('ua-memory-after-boundary', {
    result: await evaluate(owner.page, 'window.__phase6b3.uaMemory()', 30_000),
  });

  await evaluate(owner.page, `window.__phase6b3.prepare(${miB})`);
  const beforeFaults = await evaluate(owner.page, 'window.__phase6b3.fingerprint()');
  for (const kind of ['serialization', 'digest', 'sqlite', 'notes', 'settings', 'cancel']) {
    const failure = await evaluate(
      owner.page,
      `window.__phase6b3.failure(${JSON.stringify(kind)})`,
    );
    assert(!failure.ok && failure.phase === 'idle', `Fault did not fail/release: ${kind}`);
    const recovery = await evaluate(owner.page, 'window.__phase6b3.attempt()');
    assert(recovery.ok && recovery.bytes === miB, `Fault recovery failed: ${kind}`);
    assert(
      (await evaluate(owner.page, 'window.__phase6b3.fingerprint()')) === beforeFaults,
      `Stored content changed after ${kind}`,
    );
    failures.push({ kind, failure, recoveryBytes: recovery.bytes });
    log('failure', failures.at(-1));
  }
  const midCancel = await evaluate(owner.page, 'window.__phase6b3.cancelDuringExport()');
  assert(!midCancel.ok && midCancel.phase === 'idle', 'Mid-operation cancellation did not release');
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.attempt()')).bytes === miB,
    'Mid-cancel recovery',
  );
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.fingerprint()')) === beforeFaults,
    'Stored content changed after mid-cancel',
  );
  failures.push({ kind: 'cancel-mid', failure: midCancel, recoveryBytes: miB });
  log('failure', failures.at(-1));
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.rawSettings()')) === null,
    'Settings changed',
  );
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.checkRows()')).pages === 1,
    'Rows changed after failures',
  );

  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.attempt()')).bytes === miB,
    'reload export',
  );
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.attempt()')).bytes === miB,
    'offline export',
  );
  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6b3Workers');
  assert(waitingWorkers === 0, 'waiting tab opened SQLite worker');
  await evaluate(owner.page, `window.__phase6b3.prepare(${25 * miB})`);
  const beforeOwnerClose = await evaluate(owner.page, 'window.__phase6b3.fingerprint()');
  const interruptedExport = evaluate(owner.page, 'window.__phase6b3.attempt()').catch((error) =>
    String(error),
  );
  await until(
    owner.page,
    `window.__phase6b3.phase() !== 'idle'`,
    'active export before owner close',
  );
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await interruptedExport;
  await ready(waiter.page);
  assert(
    (await evaluate(waiter.page, 'window.__phase6b3.attempt()')).bytes === 25 * miB,
    'handoff export',
  );
  assert(
    (await evaluate(waiter.page, 'window.__phase6b3.checkRows()')).pages === 25,
    'Interrupted export damaged rows',
  );
  assert(
    (await evaluate(waiter.page, 'window.__phase6b3.fingerprint()')) === beforeOwnerClose,
    'Interrupted export changed stored content',
  );
  await evaluate(waiter.page, `window.__phase6b3.prepare(${miB})`);
  assert(
    (await evaluate(waiter.page, 'window.__phase6b3.attempt()')).bytes === miB,
    'handoff reset',
  );
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  assert(
    (await evaluate(owner.page, 'window.__phase6b3.attempt()')).bytes === miB,
    'restart export',
  );
  log('result', {
    status: 'PASS',
    waitingWorkers,
    interruptedOwnerExport: true,
    results: results.length,
    failures: failures.length,
    finalRows: await evaluate(owner.page, 'window.__phase6b3.checkRows()'),
  });
} finally {
  await stopBrowser().catch(() => undefined);
  if (server.exitCode === null) {
    server.kill();
    await Promise.race([new Promise((done) => server.once('exit', done)), pause(3000)]);
  }
  const absoluteProfile = realpathSync(profile);
  const tempRoot = realpathSync(tmpdir());
  if (
    !absoluteProfile.startsWith(tempRoot + sep) ||
    !basename(absoluteProfile).startsWith('planora-phase6b3-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
