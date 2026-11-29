import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';

const mode = process.argv[2];
if (!mode) throw new Error('Pass an isolation mode');
const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-g1-'));
const webPort = '47187';
const cdpPort = '9253';
const base = `http://127.0.0.1:${webPort}`;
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

async function waitFor(url) {
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* local startup */
    }
    await pause(100);
  }
  throw new Error(`Endpoint unavailable: ${url}`);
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

let page;
try {
  await waitFor(`${base}/`);
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const target = targets.find((item) => item.type === 'page' && item.url === 'about:blank');
  if (!target) throw new Error('Blank tab unavailable');
  page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `
    window.__planoraWorkers=0;
    const OriginalWorker=window.Worker;
    window.Worker=class extends OriginalWorker {
      constructor(...args) { window.__planoraWorkers+=1; super(...args); }
    };`,
  });
  await page.command('Page.navigate', { url: `${base}/g1-isolation?mode=${mode}` });
  let state;
  for (let i = 0; i < 120; i += 1) {
    const reply = await page.command('Runtime.evaluate', {
      expression: `({result:document.querySelector('[data-testid="g1-isolation-result"]')?.textContent??null,
        first:document.querySelector('[data-testid="g1-first-status"]')?.textContent??null,
        workers:window.__planoraWorkers??null,
        waiting:document.body?.innerText?.includes('This tab is waiting to protect your data.')??false})`,
      returnByValue: true,
    });
    state = reply.result?.result?.value;
    if (
      state?.result?.startsWith('PASS') ||
      state?.result?.startsWith('FAIL') ||
      state?.first?.startsWith('FAIL')
    )
      break;
    await pause(100);
  }
  console.log(JSON.stringify({ mode, ...state }));
  if (!state?.result?.startsWith('PASS')) process.exitCode = 1;
} finally {
  page?.socket.close();
  try {
    const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    const control = await connect(version.webSocketDebuggerUrl);
    await control.command('Browser.close');
    control.socket.close();
  } catch {
    chrome.kill();
  }
  server.kill();
  await pause(500);
  if (profile.startsWith(tmpdir() + '\\')) rmSync(profile, { recursive: true, force: true });
}
