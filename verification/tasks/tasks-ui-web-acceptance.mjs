// Disposable Chrome exercise of the production Expo Web Notes UI and shared SQLite storage.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-tasks-ui-'));
const webPort = 47200,
  cdpPort = 9266;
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
async function click(page, id) {
  const found = await evaluate(
    page,
    `(() => { const node=document.querySelector('[data-testid="${id}"]'); if (!node) return false; node.click(); return true; })()`,
  );
  if (!found) throw new Error(`Missing ${id}`);
}
async function input(page, id, value) {
  const changed = await evaluate(
    page,
    `(() => {
    const node=document.querySelector('[data-testid="${id}"]'); if (!node) return false;
    const proto=node.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});
    node.dispatchEvent(new Event('input',{bubbles:true})); return true;
  })()`,
  );
  if (!changed) throw new Error(`Missing input ${id}`);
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
    source: `window.__planoraWorkers=0; const OriginalWorker=window.Worker;
     window.Worker=class extends OriginalWorker {constructor(...args) {window.__planoraWorkers++; super(...args);}};`,
  });
  await page.command('Page.navigate', { url: `${base}${path}` });
  return { target, page };
}

async function tasks(page) {
  await until(page, `!!document.querySelector('[data-testid="nav-tasks"]')`, 'app ready');
  await click(page, 'nav-tasks');
  await until(page, `!!document.querySelector('[data-testid="inline-task-entry"]')`, 'Tasks flow');
  await until(page, `!document.querySelector('[data-testid="task-loading"]')`, 'Tasks read');
}
async function createTask(page, title) {
  await input(page, 'inline-task-entry', title);
  await click(page, 'task-create');
  await until(
    page,
    `!!document.querySelector('[data-testid^="task-"][aria-label=${JSON.stringify(title)}]')`,
    `created ${title}`,
  );
  return evaluate(
    page,
    `document.querySelector('[data-testid^="task-"][aria-label=${JSON.stringify(title)}]')?.getAttribute('data-testid').slice(5)`,
  );
}
async function switchDesign(page, design) {
  await click(page, 'nav-settings');
  await click(page, `design-${design}`);
  await until(
    page,
    design === 'elegant-planner'
      ? `document.body.innerText.includes('THE PERSONAL PLANNER')`
      : `document.body.innerText.includes('WORKSPACE / SETTINGS')`,
    `design ${design}`,
  );
  await tasks(page);
}
async function responsive(page, design) {
  for (const width of [360, 390, 768, 1440]) {
    await page.command('Emulation.setDeviceMetricsOverride', {
      width,
      height: 500,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    await pause(180);
    await tasks(page);
    const a = await createTask(page, `Synthetic ${design} ${width} A`);
    const b = await createTask(page, `Synthetic ${design} ${width} B`);
    await click(page, 'task-status-all');
    await click(page, `edit-task-${a}`);
    await input(page, `task-edit-${a}`, `Edited ${design} ${width}`);
    await input(page, `task-description-${a}`, 'Synthetic exact description');
    await click(page, 'save-task-edit');
    await until(
      page,
      `document.body.innerText.includes(${JSON.stringify(`Edited ${design} ${width}`)})`,
      'task edit',
    );
    await click(page, `task-${a}`);
    await until(
      page,
      `document.querySelector('[data-testid="task-${a}"]')?.textContent?.includes('✓')`,
      'completion',
    );
    await click(page, `task-${a}`);
    await until(
      page,
      `!document.querySelector('[data-testid="task-${a}"]')?.textContent?.includes('✓')`,
      'reopen',
    );
    await click(page, `edit-task-${b}`);
    await click(page, `task-move-up-${b}`);
    await until(
      page,
      `(() => { const ids=[...document.querySelectorAll('[data-testid^="task-"][role="checkbox"]')].map(n=>n.getAttribute('data-testid')); return ids.indexOf('task-${b}') < ids.indexOf('task-${a}'); })()`,
      'reorder',
    );
    await click(page, 'task-filter-personal');
    await until(page, `!document.querySelector('[data-testid="task-${a}"]')`, 'Personal filter');
    await until(
      page,
      `document.body.innerText.includes('Synthetic personal task')`,
      'Personal task',
    );
    await click(page, 'task-filter-work');
    await until(page, `!!document.querySelector('[data-testid="task-${a}"]')`, 'Work filter');
    await click(page, 'task-filter-all');
    await until(page, `!!document.querySelector('[data-testid="task-${a}"]')`, 'All filter');
    await click(page, `edit-task-${a}`);
    await click(page, `task-delete-${a}`);
    await click(page, `task-delete-${a}`);
    await until(page, `!document.querySelector('[data-testid="task-${a}"]')`, 'soft delete');
    const layout = await evaluate(
      page,
      `(() => {
      const width=window.innerWidth;
      const overflow=document.documentElement.scrollWidth-width;
      const controls=[...document.querySelectorAll('[data-testid="task-create"], [data-testid^="task-filter-"], [data-testid^="task-status-"]')]
        .map(node=>node.getBoundingClientRect()).filter(rect=>rect.width>0);
      const scroller=[...document.querySelectorAll('*')].find(node=>node.scrollHeight>node.clientHeight+100 && getComputedStyle(node).overflowY==='auto');
      if (scroller) scroller.scrollTop=50;
      return {overflow, minTarget:Math.min(...controls.map(rect=>rect.height)), scrollable:!!scroller};
    })()`,
    );
    if (layout.overflow > 1 || layout.minTarget < 43 || !layout.scrollable)
      throw new Error(`${design} ${width} layout: ${JSON.stringify(layout)}`);
    console.log(`${design} ${width}px interactions and layout: PASS`);
  }
}

try {
  await waitFor(base);
  await startBrowser();
  let owner = await openTab('/tasks');
  await tasks(owner.page);
  const first = await createTask(owner.page, 'Synthetic persistent task');
  await click(owner.page, 'task-create-owner-personal');
  await createTask(owner.page, 'Synthetic personal task');
  await click(owner.page, 'task-create-owner-work');
  await click(owner.page, 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Synthetic persistent task')`,
    'Today preview',
  );
  console.log('Direct /tasks route and Today preview: PASS');
  await click(owner.page, 'nav-calendar');
  await click(owner.page, 'day-14');
  await click(owner.page, 'new-appointment');
  await input(owner.page, 'appointment-title', 'Synthetic Calendar intact');
  await click(owner.page, 'appointment-save');
  await until(
    owner.page,
    `document.body.innerText.includes('Synthetic Calendar intact')`,
    'Calendar fixture',
  );
  await click(owner.page, 'nav-notes');
  await click(owner.page, 'new-notebook');
  await input(owner.page, 'note-create-input', 'Synthetic Notes intact');
  await click(owner.page, 'note-create-save');
  await until(
    owner.page,
    `document.body.innerText.includes('Synthetic Notes intact')`,
    'Notes fixture',
  );
  await tasks(owner.page);
  await responsive(owner.page, 'modern-minimal');
  await switchDesign(owner.page, 'elegant-planner');
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="task-${first}"]')`,
    'persistent Task after design',
  );
  await responsive(owner.page, 'elegant-planner');
  await switchDesign(owner.page, 'digital-workspace');
  await responsive(owner.page, 'digital-workspace');
  console.log('Three designs share persisted Tasks: PASS');
  await owner.page.command('Page.reload', { ignoreCache: true });
  await tasks(owner.page);
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="task-${first}"]')`,
    'reload Task',
  );
  console.log('Browser reload persistence: PASS');
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  const offline = await createTask(owner.page, 'Synthetic offline task');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  console.log('Offline Task write: PASS');
  await stopBrowser();
  await startBrowser();
  owner = await openTab('/tasks');
  await tasks(owner.page);
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="task-${offline}"]')`,
    'restart offline Task',
  );
  console.log('Browser restart persistence: PASS');
  const waiting = await openTab('/tasks');
  await until(
    waiting.page,
    `document.body.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  if ((await evaluate(waiting.page, 'window.__planoraWorkers')) !== 0)
    throw new Error('Waiting tab opened workers');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await tasks(waiting.page);
  await createTask(waiting.page, 'Synthetic handoff task');
  await click(waiting.page, 'nav-calendar');
  await click(waiting.page, 'day-14');
  await until(
    waiting.page,
    `document.body.innerText.includes('Synthetic Calendar intact')`,
    'Calendar preservation',
  );
  await click(waiting.page, 'nav-notes');
  await until(
    waiting.page,
    `document.body.innerText.includes('Synthetic Notes intact')`,
    'Notes preservation',
  );
  await click(waiting.page, 'nav-settings');
  await until(
    waiting.page,
    `document.body.innerText.includes('WORKSPACE / SETTINGS')`,
    'Settings preservation',
  );
  console.log('Two-tab handoff, Today, Calendar, Notes, Settings: PASS');
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile),
    allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Unsafe browser cleanup path ${actual}`);
  rmSync(actual, { recursive: true, force: true, maxRetries: 30, retryDelay: 250 });
}
