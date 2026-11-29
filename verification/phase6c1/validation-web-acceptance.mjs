// Read-only validation probe using one disposable Chrome profile and synthetic app data.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c1-'));
const root = realpathSync('.');
const webPort = 47334;
const cdpPort = 9374;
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
    source: `window.__phase6c1Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6c1Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6c1-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6c1 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function preview(page) {
  const output = await evaluate(page, 'window.__phase6c1.preview()');
  assert(
    output.unchanged && !output.noteContentExposed,
    'Validation changed rows or exposed Notes text',
  );
  assert(output.result.backupBytes === 10_485_760, 'Input was not exactly 10 MiB');
  assert(
    output.result.integrityVerified &&
      output.result.formatVersion === 1 &&
      output.result.sourceSchemaVersion === 3,
    'Format preview',
  );
  assert(
    output.result.counts.calendarAppointments === 1 &&
      output.result.counts.notesNotebooks === 1 &&
      output.result.counts.notesSections === 1 &&
      output.result.counts.notesPages === 10 &&
      output.result.counts.tasksItems === 1,
    'Counts preview',
  );
  assert(
    output.result.deletedCounts.calendarAppointments === 1 &&
      output.result.deletedCounts.notesPages === 3,
    'Tombstone preview',
  );
  assert(output.result.settingsDesignPreference.value === 'digital-workspace', 'Settings preview');
  return output;
}

try {
  await waitFor(base);
  await browser();
  let owner = await openTab();
  await ready(owner.page);
  await evaluate(owner.page, 'window.__phase6c1.seed()');
  await owner.page.command('HeapProfiler.collectGarbage');
  const initial = await preview(owner.page);
  const invalid = await evaluate(owner.page, 'window.__phase6c1.invalidInput()');
  assert(
    invalid.unchanged &&
      !invalid.malformed.includes('unexpected') &&
      invalid.oversized.includes('size limit'),
    'Invalid input behavior',
  );
  assert(
    (await evaluate(owner.page, 'window.__phase6c1.rawSetting()')) === 'digital-workspace',
    'Settings changed',
  );

  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  await preview(owner.page);
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  await preview(owner.page);

  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6c1Workers');
  assert(waitingWorkers === 0, 'Waiting tab opened SQLite worker');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  await preview(waiter.page);
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const restarted = await preview(owner.page);
  console.log(
    JSON.stringify({
      result: 'PASS',
      initialValidationMs: initial.validationMs,
      restartedValidationMs: restarted.validationMs,
      waitingWorkers,
      counts: await evaluate(owner.page, 'window.__phase6c1.counts()'),
      design: await evaluate(owner.page, 'window.__phase6c1.rawSetting()'),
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
    !basename(absoluteProfile).startsWith('planora-phase6c1-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
