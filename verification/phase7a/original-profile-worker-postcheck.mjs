// Verification only. Reads the original disposable profile through Chrome UI/runtime.
// It never reads browser databases, cache contents, or application records.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const profile = process.env.PLANORA_OWNER_PROFILE;
const expectedParent = fs.realpathSync(os.tmpdir());
if (
  !profile ||
  !fs.existsSync(profile) ||
  path.dirname(fs.realpathSync(profile)) !== expectedParent ||
  !path.basename(profile).startsWith('Planora-Phase7A1-')
)
  throw new Error('Expected the existing disposable Planora owner profile under system temp');

const origin = 'http://127.0.0.1:47871/';
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const launchedAt = Date.now();
const processChrome = spawn(chromePath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-sync',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  origin,
]);
let stderr = '';
processChrome.stderr.on('data', (chunk) => {
  stderr = (stderr + chunk).slice(-2000);
});
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = Date.now() + 20000;
let port;
let browserEndpoint;
let socket;
let nextId = 0;
const pending = new Map();
let result = { status: 'UNVERIFIED', origin, servedBuild: null, controllingWorker: null };

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 5000);
  });
}

try {
  const response = await fetch(`${origin}sw.js`);
  if (!response.ok) throw new Error(`Local worker request returned ${response.status}`);
  result.servedBuild = (await response.text()).match(/planora-shell-[a-f0-9]+/)?.[0] ?? null;
  while (Date.now() < until) {
    if (processChrome.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
    const portFile = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(portFile) && fs.statSync(portFile).mtimeMs >= launchedAt) {
      [port, browserEndpoint] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (port && browserEndpoint) break;
    }
    await delay(100);
  }
  if (!port) throw new Error('Chrome DevTools port not available');
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const tab = tabs.find((entry) => entry.type === 'page' && entry.url.startsWith(origin));
  if (!tab) throw new Error('Owner-profile Planora tab not found');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  await send('Runtime.enable');
  let observed;
  while (Date.now() < until) {
    const value = await send('Runtime.evaluate', {
      expression:
        '({href:location.href,ready:document.readyState,controller:navigator.serviceWorker?.controller?.scriptURL??null,tabs:document.querySelectorAll("[data-testid^=nav-]").length})',
      returnByValue: true,
    });
    observed = value.result?.value;
    if (observed?.controller && observed.tabs >= 5) break;
    await delay(250);
  }
  result.controllingWorker = observed?.controller ?? null;
  result.status =
    observed?.href === origin && observed.tabs >= 5 && observed.controller?.endsWith('/sw.js')
      ? 'PASS'
      : 'UNVERIFIED';
  result.ui = { href: observed?.href, ready: observed?.ready, navigationTabs: observed?.tabs };
} catch (error) {
  result.error = String(error);
} finally {
  socket?.close();
  if (port && browserEndpoint) {
    try {
      const browserSocket = new WebSocket(`ws://127.0.0.1:${port}${browserEndpoint}`);
      await new Promise((resolve, reject) => {
        browserSocket.once('open', resolve);
        browserSocket.once('error', reject);
      });
      browserSocket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      browserSocket.close();
    } catch {
      processChrome.kill();
    }
  } else processChrome.kill();
  await Promise.race([new Promise((resolve) => processChrome.once('exit', resolve)), delay(3000)]);
  result.profilePreserved = fs.existsSync(profile);
  result.browserStopped = processChrome.exitCode !== null || processChrome.signalCode !== null;
  fs.writeFileSync(
    'verification/phase7a/original-profile-worker-postcheck-2026-12-11.json',
    JSON.stringify(result, null, 2) + '\n',
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
