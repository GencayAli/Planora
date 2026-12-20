// Targeted Phase 7A-2.2 Web probe. Uses a disposable Chrome profile and page-scoped clock.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const scratch = path.join(root, 'verification', 'phase7a', '.scratch');
const profile = fs.mkdtempSync(path.join(scratch, 'date-consumer-profile-'));
const output = path.join(scratch, 'date-consumer-browser-result.json');
const webPort = 47611;
const cdpPort = 49783;
const base = `http://127.0.0.1:${webPort}`;
const cdp = `http://127.0.0.1:${cdpPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = { phase: '7A-2.2', profile: 'disposable', status: 'FAIL', checks: [], errors: [] };
let server;
let chrome;
let socket;
let page;

function assert(value, message) {
  if (!value) throw new Error(message);
}
async function waitHttp(url) {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return response;
    } catch {
      /* startup */
    }
    await pause(150);
  }
  throw new Error(`Unavailable ${url}`);
}
async function connect(url) {
  socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let nextId = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    const item = pending.get(message.id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.delete(message.id);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }, 12000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function evaluate(expression) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (reply.exceptionDetails)
    throw new Error(`Browser expression failed: ${expression.slice(0, 100)}`);
  return reply.result.value;
}
async function until(expression, label) {
  for (let i = 0; i < 120; i++) {
    if (await evaluate(expression)) return;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function click(id) {
  assert(
    await evaluate(
      `(() => { const n=document.querySelector('[data-testid=${JSON.stringify(id)}]'); if(!n) return false; n.click(); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function input(id, value) {
  assert(
    await evaluate(
      `(() => { const n=document.querySelector('[data-testid=${JSON.stringify(id)}]'); if(!n) return false; const p=n.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p,'value').set.call(n,${JSON.stringify(value)}); n.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
    ),
    `Missing input ${id}`,
  );
}
async function setClock(iso) {
  await evaluate(
    `(() => { window.__planoraNow=Date.parse(${JSON.stringify(iso)}); window.dispatchEvent(new Event('focus')); return true; })()`,
  );
}
async function selectSetting(id) {
  await click('nav-settings');
  await until(`!!document.querySelector('[data-testid=${JSON.stringify(id)}]')`, id);
  await click(id);
  if (id.startsWith('language-')) {
    await until(`document.documentElement.lang===${JSON.stringify(id.slice(9))}`, `selected ${id}`);
  } else {
    const other =
      id === 'design-modern-minimal' ? 'design-elegant-planner' : 'design-modern-minimal';
    await until(
      `(() => { const n=document.querySelector('[data-testid=${JSON.stringify(id)}]'); const o=document.querySelector('[data-testid=${JSON.stringify(other)}]'); return !!n && !!o && n.className!==o.className; })()`,
      `selected ${id}`,
    );
  }
}
async function textIncludes(value) {
  return evaluate(`document.body.innerText.includes(${JSON.stringify(value)})`);
}

try {
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
    windowsHide: true,
    stdio: 'ignore',
  });
  await waitHttp(base);
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { cwd: root, windowsHide: true, stdio: 'ignore' },
  );
  await waitHttp(`${cdp}/json/version`);
  const target = await (await fetch(`${cdp}/json/new?about:blank`, { method: 'PUT' })).json();
  page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const NativeDate = Date;
      window.__planoraNow = NativeDate.parse('2026-12-31T23:59:00Z');
      window.Date = class extends NativeDate {
        constructor(...args) { if (args.length) super(...args); else super(window.__planoraNow); }
        static now() { return window.__planoraNow; }
      };
    })();`,
  });
  await page.command('Page.navigate', { url: base });
  await until(`!!document.querySelector('[data-testid="nav-dashboard"]')`, 'active app');
  await click('nav-tasks');
  await until(`!!document.querySelector('[data-testid="inline-task-entry"]')`, 'task input');
  await input('inline-task-entry', 'Rollover browser task');
  await click('task-create');
  await until(`document.body.innerText.includes('Rollover browser task')`, 'synthetic task');
  result.checks.push('synthetic task created in disposable profile');

  await click('nav-calendar');
  await until(`!!document.querySelector('[data-testid="new-appointment"]')`, 'appointment action');
  await click('new-appointment');
  await until(`!!document.querySelector('[data-testid="appointment-title"]')`, 'appointment form');
  await input('appointment-title', 'December browser agenda');
  await click('appointment-save');
  await until(
    `document.body.innerText.includes('December browser agenda')`,
    'synthetic appointment',
  );
  await click('month-today');
  result.checks.push('synthetic appointment created in disposable profile');

  for (const [theme, language, december, january] of [
    ['modern-minimal', 'en', 'December 2026', 'January 2027'],
    ['elegant-planner', 'de', 'Dezember', 'Januar'],
    ['digital-workspace', 'tr', 'Aralık 2026', 'Ocak 2027'],
  ]) {
    await setClock('2026-12-31T23:59:00Z');
    await selectSetting(`design-${theme}`);
    await selectSetting(`language-${language}`);
    await click('nav-dashboard');
    await until(
      `document.body.innerText.includes('December browser agenda')`,
      `${theme}/${language} December Today`,
    );
    await click('nav-calendar');
    await until(
      `document.body.innerText.includes(${JSON.stringify(december)})`,
      `${theme}/${language} December`,
    );
    const before = await evaluate(
      `document.querySelector('[data-testid="day-31"]')?.getAttribute('aria-label')`,
    );
    assert(before?.includes('2026'), `${theme}/${language} December current day`);
    await setClock('2027-01-01T00:01:00Z');
    await until(
      `document.body.innerText.includes(${JSON.stringify(january)})`,
      `${theme}/${language} January`,
    );
    const after = await evaluate(
      `document.querySelector('[data-testid="day-1"]')?.getAttribute('aria-label')`,
    );
    assert(after?.includes('2027'), `${theme}/${language} January current day`);
    await click('nav-tasks');
    await until(
      `document.body.innerText.includes('Rollover browser task')`,
      `${theme}/${language} task`,
    );
    if (theme !== 'modern-minimal') {
      const overdue = language === 'de' ? 'Überfällig' : language === 'tr' ? 'Gecikmiş' : 'Overdue';
      await until(
        `document.body.innerText.includes(${JSON.stringify(overdue)})`,
        `${theme}/${language} overdue task`,
      );
    }
    await click('nav-dashboard');
    await until(
      `!document.body.innerText.includes('December browser agenda')`,
      `${theme}/${language} Today appointment rollover`,
    );
    result.checks.push(`${theme}/${language}: Today/calendar/current-day/task rollover`);
  }
  assert(await textIncludes('Rollover browser task'), 'Synthetic task disappeared');

  await page.command('Page.reload', { ignoreCache: true });
  await until(
    `performance.getEntriesByType('navigation')[0]?.type==='reload' && !!document.querySelector('[data-testid="nav-dashboard"]')`,
    'reloaded app',
  );
  await setClock('2027-01-01T00:01:00Z');
  await until(
    `!document.body.innerText.includes('December browser agenda')`,
    'reloaded January Today',
  );
  await click('nav-tasks');
  await until(`document.body.innerText.includes('Rollover browser task')`, 'reloaded task');
  await click('nav-calendar');
  await until(`document.body.innerText.includes('Ocak 2027')`, 'reloaded January Calendar');
  await click('month-prev');
  await until(`!!document.querySelector('[data-testid="day-31"]')`, 'reloaded December Calendar');
  await click('day-31');
  await until(
    `document.body.innerText.includes('December browser agenda')`,
    'reloaded appointment',
  );
  await click('month-today');
  await until(`document.body.innerText.includes('Ocak 2027')`, 'reloaded return to January');
  result.checks.push('reload retained synthetic records and January date projection');

  socket.close();
  const priorChrome = chrome;
  const chromeExited = new Promise((resolve) => priorChrome.once('exit', resolve));
  priorChrome.kill();
  await chromeExited;
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { cwd: root, windowsHide: true, stdio: 'ignore' },
  );
  await waitHttp(`${cdp}/json/version`);
  const restartedTarget = await (
    await fetch(`${cdp}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  page = await connect(restartedTarget.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const NativeDate = Date;
      window.__planoraNow = NativeDate.parse('2027-01-01T00:01:00Z');
      window.Date = class extends NativeDate {
        constructor(...args) { if (args.length) super(...args); else super(window.__planoraNow); }
        static now() { return window.__planoraNow; }
      };
    })();`,
  });
  await page.command('Page.navigate', { url: base });
  await until(`!!document.querySelector('[data-testid="nav-dashboard"]')`, 'restarted app');
  await until(
    `!document.body.innerText.includes('December browser agenda')`,
    'restarted January Today',
  );
  await click('nav-tasks');
  await until(`document.body.innerText.includes('Rollover browser task')`, 'restarted task');
  await click('nav-calendar');
  await until(`document.body.innerText.includes('Ocak 2027')`, 'restarted January Calendar');
  await click('month-prev');
  await until(`!!document.querySelector('[data-testid="day-31"]')`, 'restarted December Calendar');
  await click('day-31');
  await until(
    `document.body.innerText.includes('December browser agenda')`,
    'restarted appointment',
  );
  await click('month-today');
  await until(`document.body.innerText.includes('Ocak 2027')`, 'restarted return to January');
  result.checks.push('browser restart retained synthetic records and January date projection');
  result.status = 'PASS';
} catch (error) {
  result.errors.push(String(error?.stack ?? error));
} finally {
  socket?.close();
  if (chrome?.exitCode === null) chrome.kill();
  if (server?.exitCode === null) server.kill();
  await pause(500);
  const resolved = path.resolve(profile);
  assert(
    resolved.startsWith(path.resolve(scratch) + path.sep) &&
      path.basename(resolved).startsWith('date-consumer-profile-'),
    'Unsafe disposable profile path',
  );
  fs.rmSync(resolved, { recursive: true, force: true });
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
if (result.status !== 'PASS') process.exitCode = 1;
