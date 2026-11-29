// Installed Expo Web export probe. Uses only a disposable Chrome profile and synthetic rows.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6b2-'));
const root = realpathSync('.');
const webPort = 47332;
const cdpPort = 9372;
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
  if (expression.includes('integerBridge') && reply.result?.result?.value === undefined)
    throw new Error(`Integer bridge returned no value: ${JSON.stringify(reply)}`);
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
    source: `window.__phase6b2Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6b2Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6b2-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6b2 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function click(page, id) {
  assert(
    await evaluate(
      page,
      `(() => { const node=document.querySelector('[data-testid="${id}"]'); if(!node) return false; node.click(); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function input(page, id, value) {
  assert(
    await evaluate(
      page,
      `(() => { const node=document.querySelector('[data-testid="${id}"]'); if(!node) return false;
    const proto=node.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});
    node.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
    ),
    `Missing ${id}`,
  );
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

try {
  await waitFor(base);
  await browser();
  let owner = await openTab();
  await ready(owner.page);
  await evaluate(owner.page, 'window.__phase6b2.seed()');
  const bridge = await evaluate(owner.page, 'window.__phase6b2.integerBridge()');
  assert(bridge.exact === '9007199254740993', 'SQLite CAST lost integer precision');
  assert(bridge.numericType === 'number' || bridge.numericType === 'bigint', 'integer bridge type');
  await createNote(owner.page, 'notebook', 'Synthetic notebook');
  await click(owner.page, 'open-notebook');
  await createNote(owner.page, 'section', 'Synthetic section');
  await click(owner.page, 'open-section');
  await createNote(owner.page, 'page', 'Synthetic page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await until(owner.page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  const initial = await evaluate(
    owner.page,
    `(() => { const node=document.querySelector('[data-testid="note-text"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(node,'Pending Unicode 😀');
    node.dispatchEvent(new Event('input',{bubbles:true}));
    return window.__phase6b2.exportSummary(); })()`,
  );
  assert(
    initial.counts.calendarAppointments === 1 && initial.counts.tasksItems === 1,
    'feature counts',
  );
  assert(
    initial.counts.notesNotebooks === 1 &&
      initial.counts.notesSections === 1 &&
      initial.counts.notesPages === 1,
    'Notes counts',
  );
  assert(
    initial.calendar.startUtcMs === bridge.exact && initial.calendar.deletedAtUtcMs === '2',
    'lossless tombstone',
  );
  assert(
    initial.task.sortOrder === '17' && initial.page.contentText === 'Pending Unicode 😀',
    'order or pending Notes',
  );
  assert(initial.design.present === false && initial.design.value === null, 'absent Settings');
  assert(
    (await evaluate(owner.page, 'window.__phase6b2.rawState()')).pages === 1,
    'post-export rows',
  );

  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  const reloaded = await evaluate(owner.page, 'window.__phase6b2.exportSummary()');
  assert(reloaded.page.contentText === initial.page.contentText, 'reload export');
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  const offline = await evaluate(owner.page, 'window.__phase6b2.exportSummary()');
  assert(offline.calendar.startUtcMs === bridge.exact, 'offline export');

  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6b2Workers');
  assert(waitingWorkers === 0, 'waiting tab opened SQLite worker');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  const handoff = await evaluate(waiter.page, 'window.__phase6b2.exportSummary()');
  assert(handoff.calendar.startUtcMs === bridge.exact, 'handoff export');
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  const restarted = await evaluate(owner.page, 'window.__phase6b2.exportSummary()');
  assert(
    restarted.calendar.startUtcMs === bridge.exact &&
      restarted.page.contentText === initial.page.contentText,
    'restart export',
  );
  console.log(
    JSON.stringify({
      result: 'PASS',
      bridge,
      waitingWorkers,
      bytes: initial.length,
      digest: initial.digest,
      counts: initial.counts,
      rawState: await evaluate(owner.page, 'window.__phase6b2.rawState()'),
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
    !basename(absoluteProfile).startsWith('planora-phase6b2-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
