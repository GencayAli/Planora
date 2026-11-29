// Synthetic installed Expo Web consistency probe. Uses a disposable Chrome profile only.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6b1-'));
const root = realpathSync('.');
const webPort = 47331;
const cdpPort = 9371;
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
const stage = (label) => console.log(`phase6b1: ${label}`);

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Startup is still in progress.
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
    if (pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  return {
    command(method, params = {}) {
      return new Promise((done) => {
        const id = ++nextId;
        pending.set(id, done);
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
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__phase6b1Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6b1Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6b1-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6b1 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function click(page, id) {
  const found = await evaluate(
    page,
    `(() => { const node=document.querySelector('[data-testid="${id}"]'); if(!node) return false; node.click(); return true; })()`,
  );
  if (!found) throw new Error(`Missing ${id}`);
}
async function input(page, id, value) {
  const changed = await evaluate(
    page,
    `(() => { const node=document.querySelector('[data-testid="${id}"]'); if(!node) return false;
      const proto=node.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});
      node.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
  );
  if (!changed) throw new Error(`Missing ${id}`);
}
async function createNote(page, kind, title) {
  await click(page, `new-${kind}`);
  await until(
    page,
    `!!document.querySelector('[data-testid="note-create-input"]')`,
    'create input',
  );
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `document.body.innerText.includes(${JSON.stringify(title)}) && !document.querySelector('[data-testid="note-create-input"]')`,
    `create ${kind}`,
  );
}
function assert(value, label) {
  if (!value) throw new Error(label);
}

try {
  stage('waiting for server');
  await waitFor(base);
  stage('starting browser');
  await browser();
  stage('opening owner');
  let owner = await openTab();
  await ready(owner.page);
  stage('seeding rows');
  await evaluate(owner.page, 'window.__phase6b1.seedFeatureRows()');
  const initial = await evaluate(owner.page, 'window.__phase6b1.snapshot()');
  assert(initial.version === 3 && initial.calendar === 1 && initial.tasks === 1, 'initial rows');

  await createNote(owner.page, 'notebook', 'Synthetic notebook');
  await click(owner.page, 'open-notebook');
  await createNote(owner.page, 'section', 'Synthetic section');
  await click(owner.page, 'open-section');
  await createNote(owner.page, 'page', 'Synthetic page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await until(owner.page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  const pending = await evaluate(
    owner.page,
    `(() => { const node=document.querySelector('[data-testid="note-text"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(node,'Pending synthetic edit');
      node.dispatchEvent(new Event('input',{bubbles:true}));
      return window.__phase6b1.snapshot(); })()`,
  );
  assert(pending.pageContent === 'Pending synthetic edit', 'pending Notes flush');
  stage('pending Notes flushed');
  assert(pending.calendar === 1 && pending.tasks === 1, 'Calendar and Tasks preserved');

  await evaluate(owner.page, 'window.__phase6b1.startHeld()');
  await until(owner.page, `window.__phase6b1.heldStatus()==='held'`, 'held snapshot');
  const settingAttempt = await evaluate(owner.page, 'window.__phase6b1.settingDuringHeld()');
  const featureAttempt = await evaluate(owner.page, 'window.__phase6b1.featureWriteDuringHeld()');
  assert(settingAttempt.includes('Backup consistency'), 'Settings barrier');
  assert(featureAttempt.includes('Backup consistency'), 'feature barrier');
  await evaluate(owner.page, 'window.__phase6b1.releaseHeld()');
  await until(owner.page, `window.__phase6b1.heldStatus()==='done'`, 'held snapshot released');
  assert(
    (await evaluate(owner.page, 'window.__phase6b1.rawSetting()')) === null,
    'Settings unchanged',
  );

  await evaluate(owner.page, 'window.__phase6b1Unregister=window.__phase6b1.failingParticipant()');
  const failed = await evaluate(
    owner.page,
    'window.__phase6b1.snapshot().then(()=>"unexpected success",error=>String(error))',
  );
  await evaluate(owner.page, 'window.__phase6b1Unregister()');
  assert(failed.includes('synthetic autosave failure'), 'injected flush failure');
  assert(
    (await evaluate(owner.page, 'window.__phase6b1.snapshot()')).pageContent ===
      'Pending synthetic edit',
    'post-failure release',
  );

  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  assert(
    (await evaluate(owner.page, 'window.__phase6b1.snapshot()')).pageContent ===
      'Pending synthetic edit',
    'reload',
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
    (await evaluate(owner.page, 'window.__phase6b1.snapshot()')).pageContent ===
      'Pending synthetic edit',
    'offline',
  );

  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6b1Workers');
  assert(waitingWorkers === 0, 'waiting tab opened SQLite worker');
  await evaluate(owner.page, 'window.__phase6b1.startHeld()');
  await until(owner.page, `window.__phase6b1.heldStatus()==='held'`, 'held before owner close');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  assert(
    (await evaluate(waiter.page, 'window.__phase6b1.snapshot()')).pageContent ===
      'Pending synthetic edit',
    'handoff',
  );
  await stopBrowser();

  stage('restarting browser');
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const restarted = await evaluate(owner.page, 'window.__phase6b1.snapshot()');
  assert(restarted.pageContent === 'Pending synthetic edit', 'browser restart');
  assert(restarted.tasks === 1 && restarted.calendar === 1, 'restart feature rows');
  console.log(JSON.stringify({ result: 'PASS', waitingWorkers, initial, pending, restarted }));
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
    !basename(absoluteProfile).startsWith('planora-phase6b1-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
