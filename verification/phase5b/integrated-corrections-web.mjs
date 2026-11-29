// Disposable Chrome exercise of Phase 5B integrated corrections.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase5b-integrated-'));
const webPort = 47211,
  cdpPort = 9277;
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
  await page.command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers=0; window.__planoraFirstWorkerAt=null; const OriginalWorker=window.Worker;
     window.Worker=class extends OriginalWorker {constructor(...args) {
       if(window.__planoraFirstWorkerAt===null) window.__planoraFirstWorkerAt=performance.now();
       window.__planoraWorkers++; super(...args);}};`,
  });
  await page.command('Page.navigate', { url: `${base}${path}` });
  return { target, page };
}

const measurements = {
  startupMs: null,
  firstWorkerToTaskReadyMs: null,
  calendarQueryMs: [],
  taskRenderMs: [],
  notesAutosaveMs: [],
  navigationMs: [],
};
const uxIssues = [];
const touchTargets = [];
const now = () => performance.now();
async function measured(bucket, run) {
  const start = now();
  const result = await run();
  measurements[bucket].push(Math.round(now() - start));
  return result;
}
async function ready(page, id) {
  await until(page, `!!document.querySelector('[data-testid="${id}"]')`, id);
}
async function nav(page, name, expected) {
  await measured('navigationMs', async () => {
    await click(page, `nav-${name}`);
    if (name === 'dashboard')
      await until(
        page,
        `document.body.innerText.includes('Up next') || document.body.innerText.includes('TODAY’S AGENDA') || document.body.innerText.includes('Today at a glance')`,
        'Dashboard',
      );
    else await ready(page, expected);
  });
}
async function createTask(page, title) {
  return measured('taskRenderMs', async () => {
    await input(page, 'inline-task-entry', title);
    await click(page, 'task-create');
    await until(
      page,
      `!!document.querySelector('[data-testid^="task-"][aria-label=${JSON.stringify(title)}]')`,
      `task ${title}`,
    );
    return evaluate(
      page,
      `document.querySelector('[data-testid^="task-"][aria-label=${JSON.stringify(title)}]')?.getAttribute('data-testid').slice(5)`,
    );
  });
}
async function createNote(page, kind, title) {
  await click(page, `new-${kind}`);
  await ready(page, 'note-create-input');
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `document.body.innerText.includes(${JSON.stringify(title)}) && !document.querySelector('[data-testid="note-create-input"]')`,
    `note ${kind}`,
  );
}
async function saved(page, content) {
  await until(
    page,
    `document.querySelector('[data-testid="note-save-status"]')?.textContent==='Saved' && document.querySelector('[data-testid="note-text"]')?.value===${JSON.stringify(content)}`,
    'Notes autosave',
  );
}
async function switchDesign(page, design) {
  await nav(page, 'settings', `design-${design}`);
  await click(page, `design-${design}`);
  await until(
    page,
    design === 'elegant-planner'
      ? `document.body.innerText.includes('THE PERSONAL PLANNER')`
      : design === 'digital-workspace'
        ? `document.body.innerText.includes('WORKSPACE / SETTINGS')`
        : `document.body.innerText.includes('Settings')`,
    `design ${design}`,
  );
}
async function auditWidths(page, design) {
  const screens = [
    ['dashboard', 'nav-dashboard'],
    ['calendar', 'new-appointment'],
    ['notes', 'new-notebook'],
    ['tasks', 'inline-task-entry'],
    ['settings', `design-${design}`],
  ];
  for (const width of [360, 390, 768, 1440]) {
    await page.command('Emulation.setDeviceMetricsOverride', {
      width,
      height: 500,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    for (const [screen, marker] of screens) {
      await click(page, `nav-${screen}`);
      await ready(page, marker);
      const layout = await evaluate(
        page,
        `(() => {
        const buttons=[...document.querySelectorAll('[role="button"],[role="checkbox"],[role="radio"]')]
          .filter(node=>node.getBoundingClientRect().width>0);
        const small=buttons.filter(node=>node.getBoundingClientRect().height<43)
          .slice(0,3).map(node=>({text:node.textContent?.trim().slice(0,30),height:Math.round(node.getBoundingClientRect().height)}));
        const scrollable=[...document.querySelectorAll('*')].some(node=>node.scrollHeight>node.clientHeight+20 && /auto|scroll/.test(getComputedStyle(node).overflowY));
        return {overflow:document.documentElement.scrollWidth-innerWidth,small,scrollable,
          needsScroll:document.documentElement.scrollHeight>innerHeight+20};
      })()`,
      );
      if (screen === 'dashboard') {
        const targets = await evaluate(
          page,
          `(async () => { const targets=[]; for (const id of ['today-calendar-link','today-tasks-link']) {
          const node=document.querySelector('[data-testid="'+id+'"]');
          const rect=node?.getBoundingClientRect();
          const before=node && getComputedStyle(node).outlineStyle;
          node?.focus();
          await new Promise(done=>setTimeout(done,50));
          targets.push({id,width:rect?.width,height:rect?.height,before,focused:document.activeElement===node,matched:node?.matches(':focus'),
            after:node && getComputedStyle(node).outlineStyle});
        } return targets; })()`,
        );
        touchTargets.push({ design, width, targets });
        if (
          targets.some(
            (target) =>
              target.width < 44 ||
              target.height < 44 ||
              !target.focused ||
              target.before === target.after,
          )
        )
          throw new Error(
            `Today target failed ${design} ${width}: ${JSON.stringify(targets)} ${JSON.stringify(await evaluate(page, `(() => {const n=document.querySelector('[data-testid="today-tasks-link"]'); return {outer:n?.outerHTML.slice(0,700),matched:n?.matches(':focus'),stylesheets:[...document.styleSheets].map(s=>({href:s.href,rules:[...s.cssRules].slice(0,2).map(r=>r.cssText)})),outline:getComputedStyle(n).outline};})()`))}`,
          );
      }
      if (layout.overflow > 1 || layout.small.length || (layout.needsScroll && !layout.scrollable))
        uxIssues.push({ design, width, screen, ...layout });
    }
  }
}

try {
  await waitFor(base);
  await startBrowser();
  const startup = now();
  const owner = await openTab('/tasks');
  await ready(owner.page, 'inline-task-entry');
  await until(
    owner.page,
    `!document.querySelector('[data-testid="task-loading"]')`,
    'initial Tasks read',
  );
  measurements.startupMs = Math.round(now() - startup);
  measurements.firstWorkerToTaskReadyMs = await evaluate(
    owner.page,
    `window.__planoraFirstWorkerAt===null ? null : Math.round(performance.now()-window.__planoraFirstWorkerAt)`,
  );
  const work = await createTask(owner.page, 'Audit work task');
  await click(owner.page, 'task-create-owner-personal');
  const personal = await createTask(owner.page, 'Audit personal task');
  await click(owner.page, 'task-create-owner-work');
  await click(owner.page, 'task-filter-personal');
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="task-${personal}"]') && !document.querySelector('[data-testid="task-${work}"]')`,
    'Personal filter',
  );
  await click(owner.page, 'task-filter-work');
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="task-${work}"]') && !document.querySelector('[data-testid="task-${personal}"]')`,
    'Work filter',
  );
  await click(owner.page, 'task-filter-all');
  await click(owner.page, 'task-status-all');
  await click(owner.page, `task-${work}`);
  await until(
    owner.page,
    `document.querySelector('[data-testid="task-${work}"]')?.textContent?.includes('✓')`,
    'task complete',
  );
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit personal task') && !document.body.innerText.includes('Audit work task')`,
    'completed Task excluded from Today',
  );
  await nav(owner.page, 'tasks', 'inline-task-entry');
  await click(owner.page, 'task-filter-work');
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `!document.body.innerText.includes('Audit personal task') && !document.body.innerText.includes('Audit work task')`,
    'Work Today scope',
  );
  await nav(owner.page, 'tasks', 'inline-task-entry');
  await click(owner.page, 'task-filter-personal');
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit personal task') && !document.body.innerText.includes('Audit work task')`,
    'Personal Today scope',
  );
  await nav(owner.page, 'tasks', 'inline-task-entry');
  await click(owner.page, 'task-filter-all');
  await click(owner.page, `task-${work}`);
  await until(
    owner.page,
    `!document.querySelector('[data-testid="task-${work}"]')?.textContent?.includes('✓')`,
    'task reopen',
  );

  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit work task') && document.body.innerText.includes('Audit personal task')`,
    'Today Tasks',
  );
  await measured('calendarQueryMs', async () => {
    await click(owner.page, 'nav-calendar');
    await ready(owner.page, 'new-appointment');
    await until(
      owner.page,
      `!document.querySelector('[data-testid="calendar-loading"]')`,
      'Calendar query',
    );
  });
  const currentDay = new Date().getDate();
  await click(owner.page, `day-${currentDay}`);
  await click(owner.page, 'new-appointment');
  await input(owner.page, 'appointment-title', 'Audit appointment');
  await click(owner.page, 'appointment-save');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit appointment')`,
    'Calendar create',
  );
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit appointment')`,
    'Today appointment',
  );
  await nav(owner.page, 'calendar', 'new-appointment');
  await click(owner.page, `day-${currentDay}`);
  await click(owner.page, 'new-appointment');
  await input(owner.page, 'appointment-title', 'Personal audit appointment');
  await click(owner.page, 'appointment-profile-personal');
  await click(owner.page, 'appointment-save');
  await until(
    owner.page,
    `document.body.innerText.includes('Personal audit appointment')`,
    'Personal Calendar create',
  );
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Personal audit appointment') && document.body.innerText.includes('Audit work task') && document.body.innerText.includes('Audit personal task')`,
    'All Today scope',
  );
  await nav(owner.page, 'calendar', 'new-appointment');
  await click(owner.page, 'calendar-filter-personal');
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Personal audit appointment') && !document.body.innerText.includes('Audit appointment') && document.body.innerText.includes('Audit personal task') && !document.body.innerText.includes('Audit work task')`,
    'Personal Today Calendar and Tasks',
  );
  await nav(owner.page, 'tasks', 'inline-task-entry');
  await click(owner.page, 'task-filter-work');
  await nav(owner.page, 'dashboard', 'nav-dashboard');
  await until(
    owner.page,
    `document.body.innerText.includes('Audit appointment') && !document.body.innerText.includes('Personal audit appointment') && document.body.innerText.includes('Audit work task') && !document.body.innerText.includes('Audit personal task')`,
    'Work Today Calendar and Tasks',
  );
  await nav(owner.page, 'tasks', 'inline-task-entry');
  await click(owner.page, 'task-filter-all');

  await nav(owner.page, 'notes', 'new-notebook');
  await createNote(owner.page, 'notebook', 'Audit notebook');
  await click(owner.page, 'open-notebook');
  await createNote(owner.page, 'section', 'Audit section');
  await click(owner.page, 'open-section');
  await createNote(owner.page, 'page', 'Audit page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await ready(owner.page, 'note-text');
  for (let i = 0; i < 12; i++) await input(owner.page, 'note-text', `Rapid edit ${i}`);
  await measured('notesAutosaveMs', async () => saved(owner.page, 'Rapid edit 11'));
  await input(owner.page, 'note-text', 'Final audit content');
  await measured('notesAutosaveMs', async () => saved(owner.page, 'Final audit content'));
  for (let i = 0; i < 3; i++) {
    await nav(owner.page, 'tasks', 'inline-task-entry');
    await createTask(owner.page, `Render sample ${i}`);
    await measured('calendarQueryMs', async () => {
      await click(owner.page, 'nav-calendar');
      await ready(owner.page, 'new-appointment');
      await until(
        owner.page,
        `!document.querySelector('[data-testid="calendar-loading"]')`,
        'Calendar query',
      );
    });
  }
  for (const design of ['modern-minimal', 'elegant-planner', 'digital-workspace']) {
    if (design !== 'modern-minimal') await switchDesign(owner.page, design);
    await auditWidths(owner.page, design);
  }
  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page, 'nav-tasks');
  await click(owner.page, 'nav-tasks');
  await until(owner.page, `document.body.innerText.includes('Audit work task')`, 'Task reload');
  await stopBrowser();
  await startBrowser();
  let restarted = await openTab('/notes');
  await ready(restarted.page, 'new-notebook');
  await click(restarted.page, 'nav-settings');
  await until(
    restarted.page,
    `document.body.innerText.includes('WORKSPACE / SETTINGS')`,
    'Settings design after restart',
  );
  await click(restarted.page, 'nav-notes');
  await ready(restarted.page, 'new-notebook');
  await until(
    restarted.page,
    `document.body.innerText.includes('Audit notebook')`,
    'Notes restart',
  );
  await click(restarted.page, 'open-notebook');
  await ready(restarted.page, 'open-section');
  await click(restarted.page, 'open-section');
  await ready(restarted.page, 'open-page');
  await click(restarted.page, 'open-page');
  await ready(restarted.page, 'open-editor');
  await click(restarted.page, 'open-editor');
  await saved(restarted.page, 'Final audit content');
  await restarted.page.command('Network.enable');
  await restarted.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await input(restarted.page, 'note-text', 'Offline audit content');
  await measured('notesAutosaveMs', async () => saved(restarted.page, 'Offline audit content'));
  await restarted.page.command('Page.reload', { ignoreCache: false });
  await ready(restarted.page, 'new-notebook');
  await ready(restarted.page, 'open-notebook');
  await click(restarted.page, 'open-notebook');
  await ready(restarted.page, 'open-section');
  await click(restarted.page, 'open-section');
  await ready(restarted.page, 'open-page');
  await click(restarted.page, 'open-page');
  await ready(restarted.page, 'open-editor');
  await click(restarted.page, 'open-editor');
  await saved(restarted.page, 'Offline audit content');
  await click(restarted.page, 'nav-tasks');
  await ready(restarted.page, 'inline-task-entry');
  await createTask(restarted.page, 'Offline audit task');
  await restarted.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const waiting = await openTab('/tasks');
  await until(
    waiting.page,
    `document.body.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiting.page, 'window.__planoraWorkers');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${restarted.target.id}`);
  await ready(waiting.page, 'inline-task-entry');
  await until(
    waiting.page,
    `document.body.innerText.includes('Offline audit task')`,
    'handoff Task',
  );
  await createTask(waiting.page, 'Handoff audit task');
  await click(waiting.page, 'nav-notes');
  await until(waiting.page, `document.body.innerText.includes('Audit notebook')`, 'handoff Notes');
  await click(waiting.page, 'nav-calendar');
  await click(waiting.page, `day-${currentDay}`);
  await until(
    waiting.page,
    `document.body.innerText.includes('Audit appointment')`,
    'handoff Calendar',
  );
  for (const design of ['digital-workspace', 'elegant-planner', 'modern-minimal']) {
    if (design !== 'digital-workspace') await switchDesign(waiting.page, design);
    await waiting.page.command('Page.navigate', { url: `${base}/calendar` });
    await ready(waiting.page, 'new-appointment');
    await waiting.page.command('Page.reload', { ignoreCache: true });
    await ready(waiting.page, 'new-appointment');
    await waiting.page.command('Page.navigate', { url: `${base}/settings` });
    await ready(waiting.page, `design-${design}`);
    await waiting.page.command('Page.reload', { ignoreCache: true });
    await ready(waiting.page, `design-${design}`);
    await click(waiting.page, 'nav-dashboard');
    await ready(waiting.page, 'today-calendar-link');
    await click(waiting.page, 'today-calendar-link');
    await ready(waiting.page, 'new-appointment');
    await click(waiting.page, 'nav-dashboard');
    await ready(waiting.page, 'today-tasks-link');
    await click(waiting.page, 'today-tasks-link');
    await ready(waiting.page, 'inline-task-entry');
  }
  if (uxIssues.some((issue) => issue.overflow > 1))
    throw new Error(`Horizontal overflow: ${JSON.stringify(uxIssues)}`);
  console.log(
    JSON.stringify({ result: 'PASS', waitingWorkers, measurements, uxIssues, touchTargets }),
  );
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile),
    allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Unsafe browser cleanup path ${actual}`);
  rmSync(actual, { recursive: true, force: true, maxRetries: 30, retryDelay: 250 });
}
