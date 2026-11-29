// Disposable Chrome exercise of the production Expo Web Notes UI and shared SQLite storage.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase5a-db-init-'));
const webPort = 47202,
  cdpPort = 9268;
const base = `http://127.0.0.1:${webPort}`;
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
async function evaluate(page, expression) {
  const answer = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (answer.result?.exceptionDetails)
    throw new Error(JSON.stringify(answer.result.exceptionDetails));
  return answer.result?.result?.value;
}
async function until(page, expression, label) {
  let last;
  for (let i = 0; i < 120; i++) {
    last = await evaluate(page, expression);
    if (last) return last;
    await pause(150);
  }
  throw new Error(
    `Timed out ${label}: ${String(await evaluate(page, 'document.body?.innerText')).slice(0, 800)}`,
  );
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
async function openTab(path = '/') {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers=0; window.__planoraFirstWorkerAt=null; const OriginalWorker=window.Worker;
     window.Worker=class extends OriginalWorker {constructor(...args) {
       if(window.__planoraFirstWorkerAt===null) window.__planoraFirstWorkerAt=performance.now();
       window.__planoraWorkers++; super(...args);}};`,
  });
  await page.command('Page.navigate', { url: `${base}${path}` });
  return { target, page };
}

try {
  await waitFor(base);
  await startBrowser();
  const owner = await openTab('/phase5a-db-probe');
  const result = await until(
    owner.page,
    `document.querySelector('[data-testid="phase5a-db-init-result"]')?.textContent?.startsWith('PASS ')
      ? document.querySelector('[data-testid="phase5a-db-init-result"]').textContent : null`,
    'shared database initialization',
  );
  console.log(result);
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile),
    allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Unsafe browser cleanup path ${actual}`);
  rmSync(actual, { recursive: true, force: true, maxRetries: 30, retryDelay: 250 });
}
