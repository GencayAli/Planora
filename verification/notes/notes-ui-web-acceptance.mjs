// Disposable Chrome exercise of the production Expo Web Notes UI and shared SQLite storage.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-notes-ui-'));
const webPort = 47198,
  cdpPort = 9264;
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
async function notes(page) {
  await until(page, `!!document.querySelector('[data-testid="nav-notes"]')`, 'app ready');
  await click(page, 'nav-notes');
  await until(page, `!!document.querySelector('[data-testid="new-notebook"]')`, 'Notes library');
}
async function create(page, kind, title) {
  await click(page, `new-${kind}`);
  await until(page, `!!document.querySelector('[data-testid="note-create-input"]')`, `new ${kind}`);
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `!document.querySelector('[data-testid="note-create-input"]') && document.body.innerText.includes(${JSON.stringify(title.trim())})`,
    `created ${kind}`,
  );
}
async function openEditor(page) {
  await notes(page);
  await until(page, `!!document.querySelector('[data-testid="open-notebook"]')`, 'notebook');
  await click(page, 'open-notebook');
  await until(page, `!!document.querySelector('[data-testid="open-section"]')`, 'section');
  await click(page, 'open-section');
  await until(page, `!!document.querySelector('[data-testid="open-page"]')`, 'page');
  await click(page, 'open-page');
  await click(page, 'open-editor');
  await until(page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
}
async function saved(page, expected) {
  await until(
    page,
    `document.querySelector('[data-testid="note-save-status"]')?.textContent==='Saved' && document.querySelector('[data-testid="note-text"]')?.value===${JSON.stringify(expected)}`,
    'saved note',
  );
}
async function switchDesign(page, design) {
  await click(page, 'nav-settings');
  await until(page, `!!document.querySelector('[data-testid="design-${design}"]')`, 'Settings');
  await click(page, `design-${design}`);
  await openEditor(page);
}
async function responsive(page, design) {
  const overlaps = (rects) =>
    rects.some((a, index) =>
      rects
        .slice(index + 1)
        .some(
          (b) =>
            a.left < b.right - 1 &&
            a.right > b.left + 1 &&
            a.top < b.bottom - 1 &&
            a.bottom > b.top + 1,
        ),
    );
  for (const width of [360, 390, 768, 1440]) {
    await page.command('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await pause(120);
    const geometry = await evaluate(
      page,
      `(() => {
      const input=document.querySelector('[data-testid="note-text"]');
      const status=document.querySelector('[data-testid="note-save-status"]');
      const nav=document.querySelector('[data-testid="nav-notes"]');
      const rect=input?.getBoundingClientRect();
      return { width:innerWidth, scrollWidth:document.documentElement.scrollWidth,
        inputLabel:input?.getAttribute('aria-label'), inputWidth:rect?.width,
        inputLeft:rect?.left, inputRight:rect?.right,
        statusLive:status?.getAttribute('aria-live'), navRole:nav?.getAttribute('role'),
        navHeight:nav?.getBoundingClientRect().height,
        tools:Array.from(document.querySelectorAll('[data-testid^="tool-"]')).map(x=>{
          const r=x.getBoundingClientRect();
          return {height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom};
        }) };
    })()`,
    );
    if (
      geometry.scrollWidth > width + 2 ||
      geometry.inputLabel !== 'Note text' ||
      geometry.inputLeft < -1 ||
      geometry.inputRight > width + 1 ||
      geometry.inputWidth < 180 ||
      !geometry.statusLive ||
      geometry.navRole !== 'tab' ||
      geometry.navHeight < 40 ||
      geometry.tools.some((tool) => tool.height < 40) ||
      overlaps(geometry.tools)
    )
      throw new Error(`Responsive ${design} ${width}: ${JSON.stringify(geometry)}`);
    if (width === 360) {
      const longText = Array.from({ length: 250 }, (_, index) => `Line ${index}`).join('\n');
      await input(page, 'note-text', longText);
      await saved(page, longText);
      const scrolled = await evaluate(
        page,
        `(() => { const input=document.querySelector('[data-testid="note-text"]');
          input.scrollTop=input.scrollHeight;
          return input.scrollHeight>input.clientHeight && input.scrollTop>0; })()`,
      );
      if (!scrolled) throw new Error(`Editor did not scroll at ${design} ${width}`);
      await input(page, 'note-text', 'First β\n\nSecond');
      await saved(page, 'First β\n\nSecond');
    }
    await notes(page);
    for (const [open, expected] of [
      ['open-notebook', 'new-section'],
      ['open-section', 'new-page'],
      ['open-page', 'open-editor'],
    ]) {
      await until(page, `!!document.querySelector('[data-testid="${open}"]')`, open);
      await click(page, open);
      await until(page, `!!document.querySelector('[data-testid="${expected}"]')`, expected);
      const layout = await evaluate(
        page,
        `(() => { const action=document.querySelector('[data-testid="${expected}"]');
          const rect=action?.getBoundingClientRect();
          return {scrollWidth:document.documentElement.scrollWidth,
            left:rect?.left,right:rect?.right,height:rect?.height}; })()`,
      );
      if (
        layout.scrollWidth > width + 2 ||
        layout.left < -1 ||
        layout.right > width + 1 ||
        layout.height < 40
      )
        throw new Error(`Navigation ${design} ${width} ${expected}: ${JSON.stringify(layout)}`);
    }
    await click(page, 'open-editor');
    await until(page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
    console.log(`Responsive ${design} ${width}: PASS`);
  }
}

try {
  await waitFor(base);
  await startBrowser();
  let owner = await openTab();
  await until(owner.page, `!!document.querySelector('[data-testid="nav-calendar"]')`, 'app');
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
  await notes(owner.page);
  await create(owner.page, 'notebook', '  Synthetic notebook  ');
  await click(owner.page, 'open-notebook');
  await create(owner.page, 'section', 'Synthetic section');
  await click(owner.page, 'open-section');
  await create(owner.page, 'page', 'Synthetic page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await until(owner.page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  await input(owner.page, 'note-text', 'First β\n\nSecond');
  await saved(owner.page, 'First β\n\nSecond');
  console.log('Notes hierarchy and typed autosave: PASS');
  await input(owner.page, 'note-text', 'Pending navigation draft');
  await click(owner.page, 'nav-calendar');
  await until(
    owner.page,
    `!!document.querySelector('[data-testid="day-14"]')`,
    'navigation after pending save',
  );
  await openEditor(owner.page);
  await saved(owner.page, 'Pending navigation draft');
  await input(owner.page, 'note-text', 'First β\n\nSecond');
  await saved(owner.page, 'First β\n\nSecond');
  console.log('Navigation during pending autosave: PASS');
  await responsive(owner.page, 'modern-minimal');
  await switchDesign(owner.page, 'elegant-planner');
  await saved(owner.page, 'First β\n\nSecond');
  await responsive(owner.page, 'elegant-planner');
  await switchDesign(owner.page, 'digital-workspace');
  await saved(owner.page, 'First β\n\nSecond');
  await responsive(owner.page, 'digital-workspace');
  console.log('Three designs and persistent Page ID: PASS');
  await owner.page.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await input(owner.page, 'note-text', 'Offline β\nthird');
  await saved(owner.page, 'Offline β\nthird');
  console.log('Offline Notes write with reduced motion: PASS');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await owner.page.command('Page.reload', { ignoreCache: true });
  await openEditor(owner.page);
  await saved(owner.page, 'Offline β\nthird');
  console.log('Reload persistence: PASS');
  await click(owner.page, 'nav-dashboard');
  await until(owner.page, `document.body.innerText.includes('Notes in progress')`, 'Dashboard');
  const expanded = await evaluate(
    owner.page,
    `(() => {
    const label=Array.from(document.querySelectorAll('*')).find(node=>node.textContent?.trim()==='▸ Notes in progress');
    const button=label?.closest('[role="button"]');
    if (!button) return false; button.click(); return true;
  })()`,
  );
  if (!expanded) throw new Error('Missing persistent Notes dashboard preview');
  await until(
    owner.page,
    `document.body.innerText.includes('Recently edited') && document.body.innerText.includes('Synthetic page')`,
    'recent Page preview',
  );
  console.log('Digital Workspace recent Page preview: PASS');
  await click(owner.page, 'nav-calendar');
  await until(owner.page, `!!document.querySelector('[data-testid="day-14"]')`, 'Calendar grid');
  await click(owner.page, 'day-14');
  await until(
    owner.page,
    `document.body.innerText.includes('Synthetic Calendar intact')`,
    'Calendar unchanged',
  );
  await click(owner.page, 'nav-settings');
  await until(
    owner.page,
    `document.querySelector('[data-testid="design-digital-workspace"]')?.getAttribute('aria-selected')==='true' || document.body.innerText.includes('Digital Workspace')`,
    'Settings unchanged',
  );
  console.log('Synthetic Calendar and Settings preservation: PASS');
  await stopBrowser();
  await startBrowser();
  owner = await openTab('/notes');
  await openEditor(owner.page);
  await saved(owner.page, 'Offline β\nthird');
  console.log('Direct /notes route and browser restart persistence: PASS');
  const waiting = await openTab();
  await until(
    waiting.page,
    `document.body.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  if ((await evaluate(waiting.page, 'window.__planoraWorkers')) !== 0)
    throw new Error('Waiting tab opened workers');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await openEditor(waiting.page);
  await saved(waiting.page, 'Offline β\nthird');
  await input(waiting.page, 'note-text', 'Written after handoff');
  await saved(waiting.page, 'Written after handoff');
  console.log('Two-tab ownership handoff: PASS');
  await click(waiting.page, 'nav-notes');
  await until(
    waiting.page,
    `!!document.querySelector('[data-testid="new-notebook"]')`,
    'Notes library',
  );
  const focused = await evaluate(
    waiting.page,
    `(() => {
    const node=document.querySelector('[data-testid="new-notebook"]');
    node.focus(); return document.activeElement===node && node.getAttribute('role')==='button';
  })()`,
  );
  if (!focused) throw new Error('New notebook action was not keyboard focusable');
  await waiting.page.command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
  });
  await waiting.page.command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
  });
  await pause(150);
  if (
    !(await evaluate(waiting.page, `!!document.querySelector('[data-testid="note-create-input"]')`))
  ) {
    await waiting.page.command('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: ' ',
      code: 'Space',
      windowsVirtualKeyCode: 32,
    });
    await waiting.page.command('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: ' ',
      code: 'Space',
      windowsVirtualKeyCode: 32,
    });
  }
  await until(
    waiting.page,
    `!!document.querySelector('[data-testid="note-create-input"]')`,
    'keyboard create action',
  );
  console.log('Keyboard focus and activation: PASS');
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile),
    allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error(`Unsafe browser cleanup path ${actual}`);
  rmSync(actual, { recursive: true, force: true, maxRetries: 30, retryDelay: 250 });
}
