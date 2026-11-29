// Disposable installed-Web schema-4 and recovery probe; synthetic records only.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2b2-'));
const root = realpathSync('.');
const webPort = 47335;
const cdpPort = 9375;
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
const assert = (condition, label) => {
  if (!condition) throw new Error(label);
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
    command(method, params = {}, timeoutMs = 180_000) {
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
async function evaluate(page, expression) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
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
    source: `window.__phase6c2b2Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6c2b2Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6c2b2-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6c2b2 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function state(page) {
  return evaluate(page, 'window.__phase6c2b2.state()');
}
async function exported(page) {
  const output = await evaluate(page, 'window.__phase6c2b2.exportSummary()');
  assert(output.preview.formatVersion === 1, 'Backup format changed');
  assert(output.preview.sourceSchemaVersion === 4, 'Physical source version not exported');
  assert(output.preview.integrityVerified && output.exactInteger, 'Export integrity or integer');
  assert(!output.recoveryMetadataInFile, 'Recovery metadata entered backup');
  assert(
    Object.values(output.preview.counts).every((count) => count === 1),
    'Five datasets',
  );
  return output;
}

try {
  await waitFor(base);
  await browser();
  let owner = await openTab();
  await ready(owner.page);
  assert((await state(owner.page)).version === 4, 'Migration did not run before UI');
  await evaluate(owner.page, 'window.__phase6c2b2.seed()');
  const initial = await exported(owner.page);
  assert(
    (await evaluate(owner.page, 'window.__phase6c2b2.validateSyntheticV3()')) === 3,
    'Existing source-3 backup validation',
  );
  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  await exported(owner.page);
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  await exported(owner.page);
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });

  const prepared = await evaluate(owner.page, 'window.__phase6c2b2.prepare(true)');
  assert(
    prepared.phase === 'PREPARED' &&
      prepared.design === 'elegant-planner' &&
      prepared.task === 'Original',
    'Prepared mixed state',
  );
  const terminatedBrowserPid = chrome.pid;
  await stopBrowser(); // Windows child.kill terminates the tracked disposable Chrome process.
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const aborted = await state(owner.page);
  assert(
    aborted.phase === 'ABORTED' &&
      aborted.design === 'digital-workspace' &&
      aborted.task === 'Original',
    'PREPARED startup rollback',
  );

  assert(
    (await evaluate(owner.page, 'window.__phase6c2b2.setSyntheticDesign(null)')) === null,
    'Synthetic Settings absence',
  );
  const absentPrepared = await evaluate(owner.page, 'window.__phase6c2b2.prepare(true)');
  assert(
    absentPrepared.phase === 'PREPARED' && absentPrepared.design === 'elegant-planner',
    'Absent Settings preparation',
  );
  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  const absentRecovered = await state(owner.page);
  assert(
    absentRecovered.phase === 'ABORTED' &&
      absentRecovered.design === null &&
      absentRecovered.task === 'Original',
    'Absent Settings rollback/readback',
  );
  await evaluate(owner.page, "window.__phase6c2b2.setSyntheticDesign('digital-workspace')");

  const preparedCommit = await evaluate(owner.page, 'window.__phase6c2b2.prepare(false)');
  assert(preparedCommit.phase === 'PREPARED', 'Second preparation');
  const committed = await evaluate(owner.page, 'window.__phase6c2b2.commit()');
  assert(
    committed.phase === 'COMMITTED' &&
      committed.task === 'Target' &&
      committed.design === 'digital-workspace',
    'Committed receipt state',
  );

  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6c2b2Workers');
  assert(waitingWorkers === 0, 'Waiting tab opened SQLite worker');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  const finalized = await state(waiter.page);
  assert(
    finalized.phase === 'FINALIZED' &&
      finalized.design === 'elegant-planner' &&
      finalized.task === 'Target',
    'COMMITTED handoff recovery',
  );
  await exported(waiter.page);
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const restarted = await state(owner.page);
  assert(
    restarted.phase === 'FINALIZED' &&
      restarted.design === 'elegant-planner' &&
      restarted.task === 'Target',
    'Terminal restart',
  );
  await exported(owner.page);
  const inFlight = await evaluate(
    owner.page,
    "window.__phase6c2b2.prepare(false, 'TransactionTarget')",
  );
  assert(inFlight.phase === 'PREPARED', 'In-flight preparation');
  await evaluate(owner.page, 'window.__phase6c2b2.interruptTransaction()');
  await until(
    owner.page,
    'window.__phase6c2b2TxReady === true',
    'receipt update inside open transaction',
  );
  const interruptedBrowserPid = chrome.pid;
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const interruptedOutcome = await state(owner.page);
  assert(
    (interruptedOutcome.phase === 'ABORTED' && interruptedOutcome.task === 'Target') ||
      (interruptedOutcome.phase === 'FINALIZED' && interruptedOutcome.task === 'TransactionTarget'),
    'In-flight transaction recovered to a mixed pair',
  );
  assert(interruptedOutcome.design === 'elegant-planner', 'In-flight transaction changed Settings');
  await exported(owner.page);
  await evaluate(owner.page, 'window.__phase6c2b2.corrupt()');
  await owner.page.command('Page.reload', { ignoreCache: true });
  await until(
    owner.page,
    `document.body?.innerText.includes('recovery could not be completed')`,
    'invalid recovery metadata blocks UI',
  );
  const probeExposed = await evaluate(owner.page, '!!window.__phase6c2b2');
  assert(!probeExposed, 'Invalid metadata exposed normal application');
  console.log(
    JSON.stringify({
      result: 'PASS',
      initialBackupBytes: initial.preview.backupBytes,
      terminatedBrowserPid,
      interruptedBrowserPid,
      interruptedOutcome,
      preparedRecoveredAs: aborted.phase,
      absentRecoveredAs: absentRecovered.phase,
      committedRecoveredAs: finalized.phase,
      waitingWorkers,
      restarted,
      invalidMetadataBlocked: !probeExposed,
    }),
  );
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
    !basename(absoluteProfile).startsWith('planora-phase6c2b2-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
