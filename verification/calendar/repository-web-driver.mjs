// Disposable-profile probe of real Expo Web SQLite repository operations.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-repository-web-'));
const webPort = 47192;
const cdpPort = 9258;
const url = `http://127.0.0.1:${webPort}/phase2b2b-repository-verification`;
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

async function waitFor(endpoint) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      if ((await fetch(endpoint)).ok) return;
    } catch {
      /* startup */
    }
    await pause(100);
  }
  throw new Error(`Unavailable: ${endpoint}`);
}

async function connect(endpoint) {
  const socket = new WebSocket(endpoint);
  sockets.push(socket);
  await new Promise((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const event = JSON.parse(raw);
    if (pending.has(event.id)) {
      pending.get(event.id)(event);
      pending.delete(event.id);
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
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const target = targets.find((item) => item.type === 'page' && item.url === 'about:blank');
  if (!target) throw new Error('No browser page');
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.navigate', { url });
  return page;
}

async function result(page, expected) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const reply = await page.command('Runtime.evaluate', {
      expression: `document.querySelector('[data-testid="repository-probe-result"]')?.textContent ?? null`,
      returnByValue: true,
    });
    const value = reply.result?.result?.value;
    if (typeof value === 'string' && value.startsWith('FAIL:')) throw new Error(value);
    if (typeof value === 'string' && value.startsWith(`PASS:${expected}:`)) return value;
    await pause(200);
  }
  throw new Error(`Timed out waiting for ${expected}`);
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

try {
  await waitFor(url);
  let page = await startBrowser();
  console.log(`First open: ${await result(page, 'first')}`);
  await page.command('Page.reload', { ignoreCache: true });
  console.log(`Reload: ${await result(page, 'reopen')}`);
  await stopBrowser();
  page = await startBrowser();
  console.log(`Browser restart: ${await result(page, 'reopen')}`);
  await stopBrowser();
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  rmSync(profile, { recursive: true, force: true });
}
