// Verification only. Runs at most one Phase 7A cell in a fresh disposable profile.
import { spawn, spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import WebSocket from 'ws';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.join(root, `verification/phase7a/one-cell-7a13-result-${runId}.json`);
const screenshot = path.join(root, `verification/phase7a/one-cell-7a13-today-${runId}.png`);
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'planora-phase7a13-'));
const portFile = path.join(profile, 'DevToolsActivePort');
const startedAt = Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = {
  phase: '7A-1.3',
  startedAt: new Date(startedAt).toISOString(),
  status: 'BLOCKED',
  failingStage: null,
  chrome: {
    executable: chromePath,
    fileVersion: null,
    cdpVersion: null,
    launchArgs: [],
    profilePath: `<system-temp>/${path.basename(profile)}`,
    rootPid: null,
    exitCode: null,
    exitSignal: null,
    exitAt: null,
    stderr: '',
    stdout: '',
  },
  cdp: { port: null, endpoint: null, connected: false, disconnections: [], owned: false },
  stages: [],
  browserErrors: { exceptions: [], console: [], loading: [], crashes: [] },
  cell: null,
  navigationSmoke: { status: 'NOT_RUN', checks: [], failures: [] },
  favicon: {},
  documentLanguage: { checks: [] },
  content: {},
  offline: {},
  restart: {},
  focused: { status: 'NOT_RUN' },
  cleanup: { chromeStopped: false, serverStopped: false, profileRemoved: false },
};
let chrome;
let server;
let browser;
let page;
let stage = 'preflight';

function sanitize(value) {
  return String(value)
    .replaceAll(profile, '<DISPOSABLE_PROFILE>')
    .replaceAll(os.homedir(), '<USER_HOME>')
    .replace(/(Software\\Google\\Chrome\\Extensions\\)[a-z]{32}/gi, '$1<EXTERNAL_EXTENSION_ID>')
    .slice(-12000);
}
function appendOutput(key, chunk) {
  result.chrome[key] = sanitize(result.chrome[key] + String(chunk)).slice(-12000);
}
function record(name, details = {}) {
  result.stages.push({ stage: name, atMs: Date.now() - startedAt, ...details });
  process.stdout.write(`${name}: ${JSON.stringify(details)}\n`);
}
function assert(value, message) {
  if (!value) throw new Error(message);
}
async function waitFor(predicate, label, timeoutMs = 12000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const value = await predicate();
    if (value) return value;
    if (chrome && chrome.exitCode !== null)
      throw new Error(`${label}: Chrome exited with ${chrome.exitCode}`);
    await sleep(100);
  }
  throw new Error(`${label}: timed out after ${timeoutMs} ms`);
}
async function fetchBounded(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(2000) });
}

class CdpConnection {
  constructor(url, label) {
    this.url = url;
    this.label = label;
    this.pending = new Map();
    this.nextId = 0;
    this.closed = false;
    this.ws = null;
  }
  async open() {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.label} WebSocket open timed out`)),
        5000,
      );
      ws.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    ws.on('message', (raw) => {
      let message;
      try {
        message = JSON.parse(String(raw));
      } catch (error) {
        result.browserErrors.console.push(`Invalid CDP message: ${sanitize(error)}`);
        return;
      }
      if (message.id !== undefined) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result ?? {});
        return;
      }
      const params = message.params ?? {};
      if (message.method === 'Runtime.exceptionThrown') {
        result.browserErrors.exceptions.push(
          sanitize(
            params.exceptionDetails?.text ?? params.exceptionDetails?.exception?.description,
          ),
        );
      } else if (message.method === 'Runtime.consoleAPICalled' && params.type === 'error') {
        result.browserErrors.console.push(
          sanitize(params.args?.map((arg) => arg.value ?? arg.description).join(' ')),
        );
      } else if (message.method === 'Log.entryAdded' && params.entry?.level === 'error') {
        result.browserErrors.console.push(
          sanitize(`${params.entry.url ?? ''} ${params.entry.text}`),
        );
      } else if (message.method === 'Network.loadingFailed') {
        result.browserErrors.loading.push(sanitize(params.errorText));
      } else if (message.method === 'Network.responseReceived' && params.response?.status >= 400) {
        result.browserErrors.loading.push(
          sanitize(`${params.response.status} ${params.response.url}`),
        );
      } else if (message.method === 'Inspector.targetCrashed') {
        result.browserErrors.crashes.push('Inspector.targetCrashed');
      }
    });
    const disconnect = (reason) => {
      if (this.closed) return;
      this.closed = true;
      result.cdp.disconnections.push({
        connection: this.label,
        reason: sanitize(reason),
        atMs: Date.now() - startedAt,
      });
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error(`${pending.method}: CDP ${this.label} disconnected: ${reason}`));
      }
      this.pending.clear();
    };
    ws.on('close', (code, reason) => disconnect(`${code} ${String(reason)}`));
    ws.on('error', (error) => disconnect(error.message));
  }
  command(method, params = {}, timeoutMs = 5000) {
    if (this.closed || this.ws?.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error(`${method}: CDP ${this.label} is closed`));
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }), (error) => {
        if (!error) return;
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }
  close() {
    this.ws?.close();
  }
}

async function evaluate(expression) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.exceptionDetails)
    throw new Error(`JavaScript evaluation failed: ${sanitize(expression)}`);
  return reply.result?.value;
}
async function waitForExpression(expression, label, timeoutMs = 15000) {
  return waitFor(() => evaluate(expression), label, timeoutMs);
}
async function clickTestId(id) {
  assert(
    await evaluate(`(() => { const node = document.querySelector('[data-testid=${JSON.stringify(id)}]');
      if (!node) return false; node.click(); return true; })()`),
    `Missing ${id}`,
  );
}
async function inputTestId(id, value) {
  assert(
    await evaluate(`(() => { const node = document.querySelector('[data-testid=${JSON.stringify(id)}]');
      if (!node) return false;
      const prototype = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, ${JSON.stringify(value)});
      node.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`),
    `Missing input ${id}`,
  );
}
async function navSnapshot() {
  return evaluate(`(() => {
    const tabs = [...document.querySelectorAll('[data-testid^="nav-"]')];
    const panel = document.getElementById('planora-navigation-panel');
    return {
      url: location.pathname,
      language: document.documentElement.lang,
      listRole: tabs[0]?.parentElement?.getAttribute('role'),
      panel: panel ? { role: panel.getAttribute('role'), labelledBy: panel.getAttribute('aria-labelledby') } : null,
      tabs: tabs.map((node) => ({
        id: node.getAttribute('data-testid').slice(4),
        role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'),
        selected: node.getAttribute('aria-selected'),
        controls: node.getAttribute('aria-controls'),
        tabIndex: node.getAttribute('tabindex'),
        focused: document.activeElement === node,
      })),
    };
  })()`);
}
async function checkNavigation(theme, language, destination, context) {
  await waitForExpression(
    `document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected') === 'true'`,
    `${context} selected ${destination}`,
    5000,
  );
  const actual = await navSnapshot();
  const labels = {
    en: ['Today', 'Calendar', 'Notes', 'Tasks', 'Settings'],
    de: ['Heute', 'Kalender', 'Notizen', 'Aufgaben', 'Einstellungen'],
    tr: ['Bugün', 'Takvim', 'Notlar', 'Görevler', 'Ayarlar'],
  };
  const ids = ['dashboard', 'calendar', 'notes', 'tasks', 'settings'];
  const expectedSelected = actual.tabs.filter((tab) => tab.selected === 'true');
  const passing =
    actual.language === language &&
    actual.listRole === 'tablist' &&
    actual.panel?.role === 'tabpanel' &&
    actual.panel.labelledBy === `planora-navigation-tab-${destination}` &&
    actual.tabs.length === 5 &&
    expectedSelected.length === 1 &&
    expectedSelected[0].id === destination &&
    actual.tabs.every(
      (tab, index) =>
        tab.id === ids[index] &&
        tab.role === 'tab' &&
        tab.label === labels[language][index] &&
        tab.selected === String(tab.id === destination) &&
        tab.controls === 'planora-navigation-panel' &&
        tab.tabIndex === (tab.id === destination ? '0' : '-1'),
    );
  const row = { theme, language, destination, context, pass: passing, actual };
  result.navigationSmoke.checks.push(row);
  if (!passing) result.navigationSmoke.failures.push(row);
  return row;
}
async function checkContent(context, language) {
  const fixture = result.content.fixture;
  await clickTestId('nav-tasks');
  await waitForExpression(
    `!!document.querySelector('[data-testid="inline-task-entry"]')`,
    `${context} Tasks`,
    5000,
  );
  await waitForExpression(
    `document.body.innerText.includes(${JSON.stringify(fixture.task)})`,
    `${context} task loaded`,
    5000,
  );
  const taskVisible = await evaluate(
    `document.body.innerText.includes(${JSON.stringify(fixture.task)})`,
  );
  await clickTestId('nav-notes');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-notebook"]')`,
    `${context} notebook loaded`,
    5000,
  );
  const notebookVisible = await evaluate(
    `document.body.innerText.includes(${JSON.stringify(fixture.notebook)})`,
  );
  await clickTestId('open-notebook');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-section"]')`,
    `${context} section loaded`,
    5000,
  );
  const sectionVisible = await evaluate(
    `document.body.innerText.includes(${JSON.stringify(fixture.section)})`,
  );
  await clickTestId('open-section');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-page"]')`,
    `${context} page loaded`,
    5000,
  );
  const pageVisible = await evaluate(
    `document.body.innerText.includes(${JSON.stringify(fixture.page)})`,
  );
  await clickTestId('open-page');
  await clickTestId('open-editor');
  await waitForExpression(
    `!!document.querySelector('[data-testid="note-text"]')`,
    `${context} editor`,
    5000,
  );
  const note =
    await evaluate(`(() => ({ value: document.querySelector('[data-testid="note-text"]')?.value,
    status: document.querySelector('[data-testid="note-save-status"]')?.innerText,
    lang: document.documentElement.lang }))()`);
  const expectedSaved = { en: 'Saved', de: 'Gespeichert', tr: 'Kaydedildi' }[language];
  const row = {
    context,
    language,
    taskVisible,
    notebookVisible,
    sectionVisible,
    pageVisible,
    noteMatches: note.value === fixture.body,
    saved: note.status === expectedSaved,
    documentLanguage: note.lang,
    pass:
      taskVisible &&
      notebookVisible &&
      sectionVisible &&
      pageVisible &&
      note.value === fixture.body &&
      note.status === expectedSaved &&
      note.lang === language,
  };
  result.content.checks ??= [];
  result.content.checks.push(row);
  assert(row.pass, `Synthetic content changed: ${JSON.stringify(row)}`);
  return row;
}

try {
  stage = 'A.chrome-process';
  assert(fs.existsSync(chromePath), 'Chrome executable not found');
  const version = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `(Get-Item -LiteralPath '${chromePath}').VersionInfo.ProductVersion`,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 5000 },
  );
  result.chrome.fileVersion = version.status === 0 ? version.stdout.trim() : null;
  const args = [
    '--headless=new',
    '--enable-automation',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    'about:blank',
  ];
  result.chrome.launchArgs = args.map((arg) => sanitize(arg));
  chrome = spawn(chromePath, args, {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  result.chrome.rootPid = chrome.pid ?? null;
  chrome.stdout.on('data', (chunk) => appendOutput('stdout', chunk));
  chrome.stderr.on('data', (chunk) => appendOutput('stderr', chunk));
  chrome.on('exit', (code, signal) => {
    result.chrome.exitCode = code;
    result.chrome.exitSignal = signal;
    result.chrome.exitAt = Date.now() - startedAt;
  });
  chrome.on('error', (error) => appendOutput('stderr', ` spawn: ${error.message}`));
  assert(result.chrome.rootPid, 'Chrome process did not receive a PID');
  record(stage, { pid: result.chrome.rootPid, fileVersion: result.chrome.fileVersion });

  stage = 'B.cdp-endpoint';
  await waitFor(() => fs.existsSync(portFile), 'DevToolsActivePort', 12000);
  const [portString, endpointPath] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  const port = Number(portString);
  assert(
    Number.isInteger(port) && port > 0 && endpointPath?.startsWith('/devtools/browser/'),
    'Invalid DevToolsActivePort',
  );
  result.cdp.port = port;
  result.cdp.endpoint = endpointPath;
  const cdpBase = `http://127.0.0.1:${port}`;
  const versionResponse = await waitFor(
    async () => {
      try {
        const response = await fetchBounded(`${cdpBase}/json/version`);
        return response.ok ? response : false;
      } catch {
        return false;
      }
    },
    'CDP HTTP endpoint',
    5000,
  );
  const endpointVersion = await versionResponse.json();
  assert(
    new URL(endpointVersion.webSocketDebuggerUrl).pathname === endpointPath,
    'CDP endpoint does not match this disposable profile port file',
  );
  record(stage, { port, endpointFromProfile: true });

  stage = 'C.cdp-connect';
  browser = new CdpConnection(endpointVersion.webSocketDebuggerUrl, 'browser');
  await browser.open();
  result.cdp.connected = true;
  const browserVersion = await browser.command('Browser.getVersion');
  result.chrome.cdpVersion = browserVersion.product;
  const commandLine = await browser.command('Browser.getBrowserCommandLine');
  result.cdp.owned = commandLine.arguments.some(
    (arg) => arg.toLowerCase() === `--user-data-dir=${profile}`.toLowerCase(),
  );
  assert(result.cdp.owned, 'Connected CDP browser does not report the disposable profile');
  record(stage, { product: result.chrome.cdpVersion, profileVerified: true });

  stage = 'D.blank-navigation';
  const targetResponse = await fetchBounded(`${cdpBase}/json/new?about:blank`, {
    method: 'PUT',
  });
  assert(targetResponse.ok, `Blank target creation returned HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  page = new CdpConnection(target.webSocketDebuggerUrl, 'page');
  await page.open();
  await page.command('Page.enable');
  await page.command('Runtime.enable');
  await page.command('Log.enable');
  await page.command('Network.enable');
  await page.command('Inspector.enable');
  const blankNavigation = await page.command('Page.navigate', { url: 'about:blank' });
  assert(!blankNavigation.errorText, `Blank navigation: ${blankNavigation.errorText}`);
  await waitForExpression(`location.href === 'about:blank'`, 'blank document', 5000);
  record(stage, { url: 'about:blank' });

  stage = 'E.local-origin';
  const serverPort = 47473;
  const base = `http://127.0.0.1:${serverPort}/`;
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, PLANORA_WEB_PORT: String(serverPort) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverStderr = '';
  server.stderr.on('data', (chunk) => {
    serverStderr = sanitize(serverStderr + String(chunk));
  });
  const localResponse = await waitFor(
    async () => {
      if (server.exitCode !== null) throw new Error(`Local server exited: ${serverStderr}`);
      try {
        const response = await fetchBounded(base);
        return response.ok ? response : false;
      } catch {
        return false;
      }
    },
    'local production export',
    5000,
  );
  const localHtml = await localResponse.text();
  assert(localHtml.includes('id="root"'), 'Local export response lacks app root');
  record(stage, { url: base, httpStatus: localResponse.status });

  stage = 'favicon-export';
  const iconResponse = await fetchBounded(`${base}favicon.ico`);
  const icon = Buffer.from(await iconResponse.arrayBuffer());
  const planoraIcon = fs.readFileSync(path.join(root, 'public/icon-192.png'));
  result.favicon = {
    status: iconResponse.status,
    contentType: iconResponse.headers.get('content-type'),
    bytes: icon.length,
    icoHeader: icon.length > 22 && icon.readUInt16LE(0) === 0 && icon.readUInt16LE(2) === 1,
    imageCount: icon.length > 22 ? icon.readUInt16LE(4) : null,
    embeddedPngMatchesPlanoraIcon: icon.subarray(22).equals(planoraIcon),
    offlineShellContainsIcon: fs
      .readFileSync(path.join(root, 'dist/sw.js'), 'utf8')
      .includes('"/favicon.ico"'),
  };
  assert(
    result.favicon.status === 200 &&
      result.favicon.contentType?.startsWith('image/x-icon') &&
      result.favicon.icoHeader &&
      result.favicon.imageCount === 1 &&
      result.favicon.embeddedPngMatchesPlanoraIcon &&
      result.favicon.offlineShellContainsIcon,
    `Invalid exported favicon: ${JSON.stringify(result.favicon)}`,
  );
  record(stage, result.favicon);

  stage = 'F.planora-navigation';
  await page.command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const navigation = await page.command('Page.navigate', { url: base });
  assert(!navigation.errorText, `Planora navigation: ${navigation.errorText}`);
  await waitForExpression(
    `location.origin === '${base.slice(0, -1)}' && document.readyState === 'complete'`,
    'Planora document completion',
    10000,
  );
  record(stage, { url: base, frameId: navigation.frameId });

  stage = 'G.app-initialization';
  await waitForExpression(
    `!!document.querySelector('[data-testid="nav-dashboard"]')`,
    'active app nav',
    15000,
  );
  record(stage, { navMounted: true });

  stage = 'H.today-interactive';
  await waitForExpression(
    `(() => {
      const nav = document.querySelector('[data-testid="nav-dashboard"]');
      const calendar = document.querySelector('[data-testid="today-calendar-link"]');
      const tasks = document.querySelector('[data-testid="today-tasks-link"]');
      return nav?.getAttribute('aria-label') === 'Today' &&
        calendar?.getAttribute('role') === 'button' && tasks?.getAttribute('role') === 'button';
    })()`,
    'Today controls interactive',
    10000,
  );
  const interactive = await evaluate(`(() => {
    const nav = document.querySelector('[data-testid="nav-dashboard"]');
    const calendar = document.querySelector('[data-testid="today-calendar-link"]');
    const tasks = document.querySelector('[data-testid="today-tasks-link"]');
    return { navLabel: nav?.getAttribute('aria-label'), navSelected: nav?.getAttribute('aria-selected'),
      navAttributes: nav ? [...nav.attributes].map((attr) => [attr.name, attr.value]) : [],
      calendarLabel: calendar?.getAttribute('aria-label'), tasksLabel: tasks?.getAttribute('aria-label'),
      calendarRole: calendar?.getAttribute('role'), tasksRole: tasks?.getAttribute('role') };
  })()`);
  assert(
    interactive.navLabel === 'Today' &&
      interactive.calendarLabel === 'Calendar' &&
      interactive.tasksLabel === 'All tasks' &&
      interactive.calendarRole === 'button' &&
      interactive.tasksRole === 'button',
    `Today controls not interactive: ${JSON.stringify(interactive)}`,
  );
  record(stage, interactive);

  stage = 'favicon-browser';
  result.favicon.browser = await evaluate(`(async () => {
    const link = document.querySelector('link[rel="icon"]');
    const image = new Image();
    image.src = '/favicon.ico';
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Browser could not decode favicon'));
    });
    return { href: link?.getAttribute('href'), type: link?.getAttribute('type'),
      width: image.naturalWidth, height: image.naturalHeight, complete: image.complete };
  })()`);
  assert(
    result.favicon.browser.href === '/favicon.ico' &&
      result.favicon.browser.type === 'image/x-icon' &&
      result.favicon.browser.width === 192 &&
      result.favicon.browser.height === 192 &&
      result.favicon.browser.complete,
    `Browser favicon decode failed: ${JSON.stringify(result.favicon.browser)}`,
  );
  record(stage, result.favicon.browser);

  stage = 'single-matrix-cell';
  await evaluate(`document.querySelector('[data-testid="nav-settings"]').focus()`);
  await page.command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
  });
  await page.command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
  });
  const cellFocus = await evaluate(`(() => {
    const node = document.querySelector('[data-testid="nav-dashboard"]');
    return { focused: document.activeElement === node, visible: node.matches(':focus-visible'),
      outlineWidth: getComputedStyle(node).outlineWidth };
  })()`);
  const measurement = await evaluate(`(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector); if (!node) return null;
      const r = node.getBoundingClientRect();
      return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom };
    };
    const text = document.body.innerText;
    return {
      innerWidth: window.innerWidth, innerHeight: window.innerHeight,
      rootWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth,
      rootHeight: document.documentElement.scrollHeight, bodyHeight: document.body.scrollHeight,
      scrollContainers: [...document.querySelectorAll('*')].filter((node) => {
        const overflow = getComputedStyle(node).overflowY;
        return (overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight + 1;
      }).length,
      nav: rect('[data-testid="nav-dashboard"]'),
      calendarAction: rect('[data-testid="today-calendar-link"]'),
      tasksAction: rect('[data-testid="today-tasks-link"]'),
      hasToday: text.includes('Today'), hasUpNext: text.includes('Up next'), hasToDo: text.includes('To do'),
      activeLanguage: document.documentElement.lang || null,
    };
  })()`);
  const expected = {
    theme: 'modern-minimal (fresh-profile default)',
    language: 'en (fresh-profile default)',
    viewport: '1280x800',
    destination: 'Today',
    assertions: [
      'Today navigation selected and named in English',
      'Today heading, Up next and To do visible',
      'Calendar and Tasks primary actions named and at least 44x44 CSS px',
      'No horizontal document overflow at 1280 CSS px',
      'Vertical content remains scrollable',
      'No browser JavaScript exception or console error',
      'English document language and valid Planora favicon',
      'Keyboard navigation retains a visible focus indicator',
      'Viewport screenshot reviewed for clipping/readability',
    ],
  };
  const actions = [measurement.calendarAction, measurement.tasksAction];
  const assertions = {
    selectedEnglishToday: interactive.navLabel === 'Today' && interactive.navSelected === 'true',
    headings: measurement.hasToday && measurement.hasUpNext && measurement.hasToDo,
    actionsNamed:
      interactive.calendarLabel === 'Calendar' && interactive.tasksLabel === 'All tasks',
    targets44: actions.every((r) => r && r.width >= 44 && r.height >= 44),
    noHorizontalOverflow: measurement.rootWidth <= 1281 && measurement.bodyWidth <= 1281,
    scrollable:
      measurement.rootHeight >= measurement.innerHeight ||
      measurement.bodyHeight >= measurement.innerHeight ||
      measurement.scrollContainers > 0,
    noJsErrors: result.browserErrors.exceptions.length === 0,
    noConsoleErrors: result.browserErrors.console.length === 0,
    documentLanguage: measurement.activeLanguage === 'en',
    favicon: result.favicon.status === 200 && result.favicon.browser.complete,
    keyboardFocus:
      cellFocus.focused && cellFocus.visible && parseFloat(cellFocus.outlineWidth) >= 2,
  };
  const captured = await page.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  fs.writeFileSync(screenshot, Buffer.from(captured.data, 'base64'));
  const automaticPass = Object.values(assertions).every(Boolean);
  result.cell = {
    ...expected,
    measurement,
    focus: cellFocus,
    assertions,
    screenshot: path.basename(screenshot),
    status: automaticPass ? 'PENDING_VISUAL_REVIEW' : 'FAIL',
  };
  record(stage, { assertions, screenshot: path.basename(screenshot) });
  result.status = result.cell.status;

  stage = 'navigation-semantic-smoke';
  const themes = ['modern-minimal', 'elegant-planner', 'digital-workspace'];
  const languages = ['en', 'de', 'tr'];
  const destinations = ['dashboard', 'calendar', 'notes', 'tasks', 'settings'];
  await checkNavigation(themes[0], languages[0], destinations[0], 'original cell');
  for (const theme of themes) {
    if (theme !== themes[0]) {
      await clickTestId('nav-settings');
      await clickTestId(`design-${theme}`);
      await waitForExpression(
        theme === 'elegant-planner'
          ? `document.body.innerText.includes('THE PERSONAL PLANNER')`
          : `document.body.innerText.includes('YOUR SPACE')`,
        `${theme} render`,
        5000,
      );
    }
    for (const language of languages) {
      await clickTestId('nav-settings');
      await clickTestId(`language-${language}`);
      await waitForExpression(
        `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label') === ${JSON.stringify({ en: 'Settings', de: 'Einstellungen', tr: 'Ayarlar' }[language])}`,
        `${theme}/${language} language`,
        5000,
      );
      for (const destination of destinations) {
        await clickTestId(`nav-${destination}`);
        await checkNavigation(theme, language, destination, 'transition');
      }
    }
    if (theme !== themes[themes.length - 1]) {
      await clickTestId('nav-settings');
      await clickTestId('language-en');
      await waitForExpression(
        `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label') === 'Settings'`,
        'English for theme selection',
        5000,
      );
    }
  }
  await evaluate(`document.querySelector('[data-testid="nav-settings"]').focus()`);
  await page.command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
  });
  await page.command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
  });
  const keyboard = await checkNavigation('digital-workspace', 'tr', 'dashboard', 'keyboard arrow');
  const focus = await evaluate(`(() => {
    const node = document.querySelector('[data-testid="nav-dashboard"]');
    return { focused: document.activeElement === node, focusVisible: node.matches(':focus-visible'),
      outlineWidth: getComputedStyle(node).outlineWidth };
  })()`);
  keyboard.focus = focus;
  if (!focus.focused || !focus.focusVisible || parseFloat(focus.outlineWidth) < 2) {
    keyboard.pass = false;
    result.navigationSmoke.failures.push({ keyboardFocus: focus });
  }
  await clickTestId('nav-notes');
  await clickTestId('new-notebook');
  await inputTestId('note-create-input', 'Notebook Grüße – Çağrı');
  await clickTestId('note-create-save');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-notebook"]')`,
    'synthetic notebook',
    5000,
  );
  await clickTestId('open-notebook');
  await checkNavigation('digital-workspace', 'tr', 'notes', 'nested notebook');
  await clickTestId('new-section');
  await inputTestId('note-create-input', 'Section Straße – Şule');
  await clickTestId('note-create-save');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-section"]')`,
    'synthetic section',
    5000,
  );
  await clickTestId('open-section');
  await checkNavigation('digital-workspace', 'tr', 'notes', 'nested section');
  const fixture = {
    task: 'Task Grüße – Çağrı İpek',
    notebook: 'Notebook Grüße – Çağrı',
    section: 'Section Straße – Şule',
    page: 'Page Ä Ö Ü – İ ı ğ ç',
    body: 'Grüße Straße Ä Ö Ü ß | Çağrı İpek Şule ı ğ ç',
  };
  await clickTestId('new-page');
  await inputTestId('note-create-input', fixture.page);
  await clickTestId('note-create-save');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-page"]')`,
    'synthetic page',
    5000,
  );
  await clickTestId('open-page');
  await clickTestId('open-editor');
  await waitForExpression(
    `!!document.querySelector('[data-testid="note-text"]')`,
    'synthetic editor',
    5000,
  );
  await inputTestId('note-text', fixture.body);
  await waitForExpression(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Kaydedildi'`,
    'synthetic note saved',
    8000,
  );
  await clickTestId('nav-tasks');
  await inputTestId('inline-task-entry', fixture.task);
  await clickTestId('task-create');
  await waitForExpression(
    `document.body.innerText.includes(${JSON.stringify(fixture.task)})`,
    'synthetic task',
    5000,
  );
  result.content.fixture = fixture;
  for (const destination of destinations) {
    const route = destination === 'dashboard' ? base : `${base}${destination}`;
    await page.command('Page.navigate', { url: route });
    await checkNavigation('digital-workspace', 'tr', destination, 'direct route');
    await page.command('Page.reload');
    await sleep(1000);
    await checkNavigation('digital-workspace', 'tr', destination, 'reload');
  }
  result.navigationSmoke.status = result.navigationSmoke.failures.length ? 'FAIL' : 'PASS';
  record(stage, {
    status: result.navigationSmoke.status,
    checks: result.navigationSmoke.checks.length,
  });

  stage = 'focused-web-checks';
  assert(result.navigationSmoke.status === 'PASS', 'Navigation regression failed');
  result.documentLanguage.checks = result.navigationSmoke.checks.map((row) => ({
    context: row.context,
    theme: row.theme,
    language: row.language,
    destination: row.destination,
    actual: row.actual.language,
    pass: row.actual.language === row.language,
  }));
  await checkContent('after direct-route reloads', 'tr');
  for (const language of ['en', 'de', 'tr']) {
    await clickTestId('nav-settings');
    await waitForExpression(
      `!!document.querySelector('[data-testid="language-${language}"]')`,
      `runtime ${language} choice`,
      5000,
    );
    await clickTestId(`language-${language}`);
    await waitForExpression(
      `document.documentElement.lang === '${language}'`,
      `runtime ${language} document`,
      5000,
    );
    const snapshot = await navSnapshot();
    result.documentLanguage.checks.push({
      context: 'runtime switch',
      language,
      actual: snapshot.language,
      settingsName: snapshot.tabs.find((tab) => tab.id === 'settings')?.label,
      pass: snapshot.language === language,
    });
    await checkContent(`runtime ${language}`, language);
  }

  await waitForExpression(`!!navigator.serviceWorker?.controller`, 'service worker control', 10000);
  result.offline.before =
    await evaluate(`(async () => ({ controller: !!navigator.serviceWorker.controller,
    cacheNames: (await caches.keys()).filter((name) => name.startsWith('planora-shell-')) }))()`);
  assert(
    result.offline.before.controller && result.offline.before.cacheNames.length > 0,
    `Offline shell not ready: ${JSON.stringify(result.offline.before)}`,
  );
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  result.offline.favicon = await evaluate(`(async () => {
    const response = await fetch('/favicon.ico');
    const blob = await response.blob();
    const image = await createImageBitmap(blob);
    return { status: response.status, type: blob.type, width: image.width, height: image.height };
  })()`);
  assert(
    result.offline.favicon.status === 200 &&
      result.offline.favicon.width === 192 &&
      result.offline.favicon.height === 192,
    `Offline favicon failed: ${JSON.stringify(result.offline.favicon)}`,
  );
  await clickTestId('nav-settings');
  await clickTestId('language-de');
  await waitForExpression(
    `document.documentElement.lang === 'de'`,
    'offline German document',
    5000,
  );
  result.offline.destinationLanguages = [];
  for (const destination of destinations) {
    await clickTestId(`nav-${destination}`);
    await waitForExpression(
      `document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected') === 'true'`,
      `offline ${destination}`,
      5000,
    );
    const snapshot = await navSnapshot();
    result.offline.destinationLanguages.push({
      destination,
      lang: snapshot.language,
      selected: snapshot.tabs.filter((tab) => tab.selected === 'true').map((tab) => tab.id),
    });
    assert(snapshot.language === 'de', `Offline ${destination} document language mismatch`);
  }
  await checkContent('offline German', 'de');
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await page.command('Page.reload');
  await sleep(1000);
  await waitForExpression(
    `document.documentElement.lang === 'de' && !!document.querySelector('[data-testid="nav-settings"]')`,
    'reloaded German document',
    10000,
  );
  result.documentLanguage.checks.push({
    context: 'same-profile reload',
    language: 'de',
    actual: await evaluate('document.documentElement.lang'),
    pass: true,
  });
  await checkContent('online reload after offline switch', 'de');

  stage = 'same-profile-browser-restart';
  page.close();
  browser.close();
  chrome.kill();
  await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), sleep(3000)]);
  result.restart.firstProcessStopped = chrome.exitCode !== null || chrome.signalCode !== null;
  assert(result.restart.firstProcessStopped, 'First Chrome process did not stop');
  if (fs.existsSync(portFile)) fs.rmSync(portFile);
  await sleep(400);
  const restartArgs = [
    '--headless=new',
    '--enable-automation',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    'about:blank',
  ];
  chrome = spawn(chromePath, restartArgs, {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  result.restart.rootPid = chrome.pid ?? null;
  let restartStderr = '';
  chrome.stderr.on('data', (chunk) => {
    restartStderr = sanitize(restartStderr + String(chunk));
  });
  chrome.stdout.on('data', () => undefined);
  chrome.on('exit', (code, signal) => {
    result.restart.exitCode = code;
    result.restart.exitSignal = signal;
  });
  assert(result.restart.rootPid, 'Restarted Chrome process did not receive a PID');
  await waitFor(() => fs.existsSync(portFile), 'restart DevToolsActivePort', 12000);
  const [restartPort, restartEndpoint] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  const restartBase = `http://127.0.0.1:${Number(restartPort)}`;
  const restartVersion = await waitFor(
    async () => {
      try {
        const response = await fetchBounded(`${restartBase}/json/version`);
        return response.ok ? response.json() : false;
      } catch {
        return false;
      }
    },
    'restart CDP',
    5000,
  );
  assert(
    new URL(restartVersion.webSocketDebuggerUrl).pathname === restartEndpoint,
    'Restart CDP endpoint mismatch',
  );
  browser = new CdpConnection(restartVersion.webSocketDebuggerUrl, 'restart-browser');
  await browser.open();
  const restartCommandLine = await browser.command('Browser.getBrowserCommandLine');
  result.restart.profileVerified = restartCommandLine.arguments.some(
    (arg) => arg.toLowerCase() === `--user-data-dir=${profile}`.toLowerCase(),
  );
  assert(result.restart.profileVerified, 'Restarted browser is not the same disposable profile');
  const restartTargetResponse = await fetchBounded(`${restartBase}/json/new?about:blank`, {
    method: 'PUT',
  });
  assert(restartTargetResponse.ok, 'Restart blank target failed');
  const restartTarget = await restartTargetResponse.json();
  page = new CdpConnection(restartTarget.webSocketDebuggerUrl, 'restart-page');
  await page.open();
  await page.command('Page.enable');
  await page.command('Runtime.enable');
  await page.command('Log.enable');
  await page.command('Network.enable');
  await page.command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.command('Page.navigate', { url: base });
  await waitForExpression(
    `document.documentElement.lang === 'de' && !!document.querySelector('[data-testid="nav-dashboard"]')`,
    'restarted German app',
    15000,
  );
  result.restart.documentLanguage = await evaluate('document.documentElement.lang');
  result.restart.chromeStderr = restartStderr;
  await checkContent('same-profile browser restart', 'de');
  result.restart.contentPreserved = true;
  result.focused.status = 'PASS';
  record(stage, {
    status: result.focused.status,
    documentLanguage: result.restart.documentLanguage,
    contentChecks: result.content.checks.length,
    navigationChecks: result.navigationSmoke.checks.length,
  });
} catch (error) {
  result.failingStage = stage;
  result.error = sanitize(error?.stack ?? error);
  if (stage === 'navigation-semantic-smoke') {
    result.navigationSmoke.status = 'FAIL';
    result.navigationSmoke.failures.push(sanitize(error?.stack ?? error));
  } else if (stage === 'focused-web-checks' || stage === 'same-profile-browser-restart') {
    result.focused.status = 'FAIL';
    result.focused.error = sanitize(error?.stack ?? error);
  } else {
    result.status = 'BLOCKED';
  }
} finally {
  page?.close();
  browser?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), sleep(3000)]);
  }
  result.cleanup.chromeStopped = !chrome || chrome.exitCode !== null || chrome.signalCode !== null;
  if (server && server.exitCode === null) {
    server.kill();
    await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(3000)]);
  }
  result.cleanup.serverStopped = !server || server.exitCode !== null || server.signalCode !== null;
  const tempRoot = fs.realpathSync(os.tmpdir());
  const resolvedProfile = fs.realpathSync(profile);
  if (
    path.dirname(resolvedProfile) === tempRoot &&
    path.basename(resolvedProfile).startsWith('planora-phase7a13-')
  ) {
    try {
      fs.rmSync(resolvedProfile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      result.cleanup.profileRemoved = true;
    } catch (error) {
      result.cleanup.profileError = sanitize(error);
    }
  }
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(output, await prettier.format(JSON.stringify(result), { parser: 'json' }));
  process.stdout.write(
    `${result.status}: ${result.failingStage ?? 'single-matrix-cell'}; ${output}\n`,
  );
  if (
    result.status !== 'PENDING_VISUAL_REVIEW' ||
    result.navigationSmoke.status !== 'PASS' ||
    result.focused.status !== 'PASS'
  )
    process.exitCode = 1;
}
