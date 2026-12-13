// Verification only. Staged Phase 7A browser matrix, with human review left pending.
import { spawn, spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import WebSocket from 'ws';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const visibleChrome = process.argv.includes('--visible-chrome');
const focused15 = process.argv.includes('--focused-7a15');
const paperOnly15 = focused15 && process.argv.includes('--paper-only');
const formalRetest15 = process.argv.includes('--formal-retest-7a15');
const targeted16 = process.argv.includes('--targeted-7a1');
const expandedAcceptance = process.argv.includes('--expanded-acceptance');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const artifactPrefix = expandedAcceptance
  ? 'expanded-acceptance'
  : targeted16
    ? 'targeted-7a1'
    : focused15
      ? 'focused-7a15'
      : formalRetest15
        ? 'formal-retest-7a15'
        : 'matrix-7a14';
const output = path.join(root, `verification/phase7a/${artifactPrefix}-result-${runId}.json`);
const screenshots = path.join(root, `verification/phase7a/${artifactPrefix}-${runId}`);
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'planora-phase7a14-'));
const portFile = path.join(profile, 'DevToolsActivePort');
const startedAt = Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = {
  phase: expandedAcceptance
    ? '7A-1 delegated objective acceptance'
    : targeted16
      ? '7A-1 targeted remediation'
      : focused15 || formalRetest15
        ? '7A-1.5'
        : '7A-1.4',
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
  buildIdentity:
    fs.readFileSync(path.join(root, 'dist/sw.js'), 'utf8').match(/planora-shell-[a-f0-9]+/)?.[0] ??
    null,
  plan: { pilot: [], mandatory: [], spotChecks: [], supplementary: [] },
  cells: [],
  defects: [],
  stageResults: [],
  assertionTotals: { passed: 0, failed: 0, unverified: 0 },
  navigationSmoke: { status: 'NOT_RUN', checks: [], failures: [] },
  favicon: {},
  documentLanguage: { checks: [] },
  content: {},
  offline: {},
  restart: {},
  focused: { status: 'NOT_RUN' },
  targeted: { status: 'NOT_RUN', cells: [], taskTransitions: [], startup: [] },
  expanded: { status: 'NOT_RUN', checks: [], measurements: [], screenshots: [] },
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
  const taskCount = await evaluate(
    `document.querySelectorAll('[data-testid^="task-"][role="checkbox"]').length`,
  );
  const taskTitle = await evaluate(
    `document.querySelector('[data-testid^="task-"][role="checkbox"]')?.getAttribute('aria-label')`,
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
  const notebookCount = await evaluate(
    `document.querySelector('[data-testid="open-notebook"]')?.parentElement?.querySelectorAll(':scope > [role="button"]').length ?? 0`,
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
  const sectionCount = await evaluate(
    `[...document.querySelector('[data-testid="open-section"]')?.parentElement?.children ?? []].filter(node => node.getAttribute('role') === 'button' && node.getAttribute('data-testid') !== 'new-section').length`,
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
  const pageCount = await evaluate(
    `[...document.querySelector('[data-testid="open-page"]')?.parentElement?.children ?? []].filter(node => node.getAttribute('role') === 'button' && node.getAttribute('data-testid') !== 'new-page').length`,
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
    counts: { task: taskCount, notebook: notebookCount, section: sectionCount, page: pageCount },
    taskTitle,
    noteText: note.value,
    noteMatches: note.value === fixture.body,
    saved: note.status === expectedSaved,
    documentLanguage: note.lang,
    pass:
      taskVisible &&
      taskTitle === fixture.task &&
      notebookVisible &&
      sectionVisible &&
      pageVisible &&
      [taskCount, notebookCount, sectionCount, pageCount].every((count) => count === 1) &&
      note.value === fixture.body &&
      note.status === expectedSaved &&
      note.lang === language,
  };
  result.content.checks ??= [];
  result.content.checks.push(row);
  assert(row.pass, `Synthetic content changed: ${JSON.stringify(row)}`);
  return row;
}

const themes = ['modern-minimal', 'elegant-planner', 'digital-workspace'];
const languages = ['en', 'de', 'tr'];
const sizes = [
  [360, 640],
  [390, 844],
  [768, 1024],
  [1280, 800],
  [1920, 1080],
];
const destinations = ['dashboard', 'calendar', 'notes', 'tasks', 'settings'];
const mandatorySizes = new Set(['390x844', '1280x800']);
const spotDefinitions = [
  ['360x640', 'dashboard', 'modern-minimal', 'de'],
  ['360x640', 'calendar', 'elegant-planner', 'tr'],
  ['360x640', 'notes', 'digital-workspace', 'de'],
  ['360x640', 'tasks', 'modern-minimal', 'tr'],
  ['360x640', 'settings', 'elegant-planner', 'en'],
  ['768x1024', 'dashboard', 'digital-workspace', 'en'],
  ['768x1024', 'calendar', 'modern-minimal', 'de'],
  ['768x1024', 'notes', 'elegant-planner', 'tr'],
  ['768x1024', 'tasks', 'digital-workspace', 'de'],
  ['768x1024', 'settings', 'modern-minimal', 'tr'],
  ['1920x1080', 'dashboard', 'elegant-planner', 'tr'],
  ['1920x1080', 'calendar', 'digital-workspace', 'en'],
  ['1920x1080', 'notes', 'modern-minimal', 'de'],
  ['1920x1080', 'tasks', 'elegant-planner', 'de'],
  ['1920x1080', 'settings', 'digital-workspace', 'tr'],
];
const spotKey = new Set(
  spotDefinitions.map(
    ([size, destination, theme, language]) => `${theme}/${language}/${size}/${destination}`,
  ),
);
const cellId = (theme, language, size, destination) =>
  `${theme}/${language}/${size}/${destination}`;
const priorCellId = cellId('modern-minimal', 'en', '1280x800', 'dashboard');
const priorResultPath = 'verification/phase7a/one-cell-7a13-result-2026-12-04T23-55-47-357Z.json';
const priorResult = JSON.parse(fs.readFileSync(path.join(root, priorResultPath), 'utf8'));
const priorBuild = priorResult.offline?.before?.cacheNames?.find((name) =>
  name.startsWith('planora-shell-'),
);
const priorAccepted =
  priorResult.status === 'PASS' &&
  priorResult.cell?.status === 'PASS' &&
  priorBuild === result.buildIdentity;

for (const theme of themes)
  for (const language of languages)
    for (const [width, height] of sizes)
      for (const destination of destinations) {
        const size = `${width}x${height}`;
        const id = cellId(theme, language, size, destination);
        const tier = mandatorySizes.has(size)
          ? 'mandatory'
          : spotKey.has(id)
            ? 'spot'
            : 'supplementary';
        const cell = { id, theme, language, width, height, destination, tier, status: 'UNTESTED' };
        if (id === priorCellId && priorAccepted) {
          cell.status = 'PASS';
          cell.buildIdentity = result.buildIdentity;
          cell.evidence = {
            result: priorResultPath,
            screenshot: `verification/phase7a/${priorResult.cell.screenshot}`,
            source: 'Phase 7A-1.3 accepted cell',
          };
        }
        result.cells.push(cell);
      }
const findCell = (id) => result.cells.find((cell) => cell.id === id);
result.plan.mandatory = result.cells
  .filter((cell) => cell.tier === 'mandatory')
  .map((cell) => cell.id);
result.plan.spotChecks = spotDefinitions.map(([size, destination, theme, language]) =>
  cellId(theme, language, size, destination),
);
result.plan.supplementary = result.cells
  .filter((cell) => cell.tier === 'supplementary')
  .map((cell) => cell.id);
result.plan.pilot = themes.flatMap((theme, themeIndex) =>
  languages.flatMap((language, languageIndex) =>
    [
      [390, 844],
      [1280, 800],
    ].map(([width, height], sizeIndex) => {
      const destination =
        destinations[(themeIndex + languageIndex + sizeIndex + 1) % destinations.length];
      return cellId(theme, language, `${width}x${height}`, destination);
    }),
  ),
);
assert(
  result.cells.length === 225 &&
    result.plan.mandatory.length === 90 &&
    result.plan.spotChecks.length === 15 &&
    result.plan.supplementary.length === 120 &&
    result.plan.pilot.length === 18,
  'Matrix plan does not match 225/90/15/120/18',
);

const fixture = {
  appointment: 'Calendar Grüße – Çağrı',
  task: 'Task Straße – İpek',
  notebook: 'Notebook Grüße – Şule',
  section: 'Section München – Çağrı',
  page: 'Page Ä Ö Ü – İ ı ğ ç',
  body: 'Calendar Tasks Notes | Grüße Straße Ä Ö Ü ß | Çağrı İpek Şule ı ğ ç',
};
result.content.fixture = fixture;
const fingerprint = createHash('sha256')
  .update(Object.values(fixture).join('\u0000'))
  .digest('hex');
result.content.fixtureDefinitionFingerprint = fingerprint;
let activeTheme = 'modern-minimal';
let activeLanguage = 'en';
const verifiedPairs = new Set();

async function setTheme(theme) {
  if (activeTheme === theme) return;
  await setLanguage('en');
  await clickTestId('nav-settings');
  await waitForExpression(
    `!!document.querySelector('[data-testid="design-${theme}"]')`,
    `theme ${theme} choice`,
    5000,
  );
  await clickTestId(`design-${theme}`);
  await waitForExpression(
    theme === 'elegant-planner'
      ? `document.body.innerText.includes('THE PERSONAL PLANNER')`
      : theme === 'digital-workspace'
        ? `document.body.innerText.includes('WORKSPACE / SETTINGS')`
        : `!document.body.innerText.includes('THE PERSONAL PLANNER') && !document.body.innerText.includes('WORKSPACE / SETTINGS')`,
    `theme ${theme}`,
    5000,
  );
  activeTheme = theme;
}
async function setLanguage(language) {
  if (activeLanguage === language) return;
  await clickTestId('nav-settings');
  await waitForExpression(
    `!!document.querySelector('[data-testid="language-${language}"]')`,
    `language ${language} choice`,
    5000,
  );
  await clickTestId(`language-${language}`);
  await waitForExpression(
    `document.documentElement.lang === '${language}' &&
    document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label') === ${JSON.stringify({ en: 'Settings', de: 'Einstellungen', tr: 'Ayarlar' }[language])}`,
    `language ${language}`,
    5000,
  );
  activeLanguage = language;
}
async function verifyFixture(context) {
  const notes = await checkContent(context, activeLanguage);
  await clickTestId('nav-calendar');
  await waitForExpression(
    `document.body.innerText.includes(${JSON.stringify(fixture.appointment)})`,
    `${context} appointment`,
    5000,
  );
  const appointmentCount = await evaluate(
    `document.querySelectorAll('[data-testid^="appointment-row-"]').length`,
  );
  const observed = {
    appointment: appointmentCount === 1,
    task: notes.taskVisible,
    notebook: notes.notebookVisible,
    section: notes.sectionVisible,
    page: notes.pageVisible,
    note: notes.noteMatches,
  };
  const counts = { appointment: appointmentCount, ...notes.counts };
  const observedFingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        appointment: observed.appointment ? fixture.appointment : null,
        task: notes.taskTitle,
        notebook: observed.notebook ? fixture.notebook : null,
        section: observed.section ? fixture.section : null,
        page: observed.page ? fixture.page : null,
        body: notes.noteText,
        counts,
      }),
    )
    .digest('hex');
  result.content.baselineObservedFingerprint ??= observedFingerprint;
  const row = {
    context,
    theme: activeTheme,
    language: activeLanguage,
    counts,
    fingerprint: observedFingerprint,
    observed,
    pass:
      Object.values(observed).every(Boolean) &&
      Object.values(counts).every((count) => count === 1) &&
      observedFingerprint === result.content.baselineObservedFingerprint,
  };
  result.content.verifications ??= [];
  result.content.verifications.push(row);
  assert(row.pass, `DATA_INTEGRITY: synthetic fixture changed at ${context}`);
}

async function createFixture() {
  await clickTestId('nav-calendar');
  await clickTestId('new-appointment');
  await waitForExpression(
    `!!document.querySelector('[data-testid="appointment-title"]')`,
    'appointment form',
    5000,
  );
  await inputTestId('appointment-title', fixture.appointment);
  await inputTestId('appointment-start', '13:00');
  await inputTestId('appointment-end', '13:30');
  result.content.appointmentDate = await evaluate(
    `document.querySelector('[data-testid="appointment-date"]')?.value`,
  );
  await clickTestId('appointment-save');
  await waitForExpression(
    `document.body.innerText.includes(${JSON.stringify(fixture.appointment)})`,
    'synthetic appointment',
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
  await clickTestId('nav-notes');
  await clickTestId('new-notebook');
  await inputTestId('note-create-input', fixture.notebook);
  await clickTestId('note-create-save');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-notebook"]')`,
    'synthetic notebook',
    5000,
  );
  await clickTestId('open-notebook');
  await clickTestId('new-section');
  await inputTestId('note-create-input', fixture.section);
  await clickTestId('note-create-save');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-section"]')`,
    'synthetic section',
    5000,
  );
  await clickTestId('open-section');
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
    'note editor',
    5000,
  );
  await inputTestId('note-text', fixture.body);
  await waitForExpression(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
    'synthetic note Saved',
    8000,
  );
  await verifyFixture('baseline');
}

async function keyboardFocus(destination) {
  await evaluate(`document.querySelector('[data-testid="nav-${destination}"]').focus()`);
  const initial = await navSnapshot();
  const index = destinations.indexOf(destination);
  const next = destinations[(index + 1) % destinations.length];
  const transitions = [];
  for (const [key, code] of [
    ['ArrowRight', 39],
    ['ArrowLeft', 37],
  ]) {
    await page.command('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code: key,
      windowsVirtualKeyCode: code,
    });
    await page.command('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code: key,
      windowsVirtualKeyCode: code,
    });
    const expected = key === 'ArrowRight' ? next : destination;
    let selectedInTime = true;
    try {
      await waitForExpression(
        `document.querySelector('[data-testid="nav-${expected}"]')?.getAttribute('aria-selected') === 'true'`,
        `${destination} ${key}`,
        1500,
      );
    } catch {
      selectedInTime = false;
    }
    const snapshot = await navSnapshot();
    transitions.push({
      key,
      expected,
      selectedInTime,
      selected: snapshot.tabs.find((tab) => tab.selected === 'true')?.id ?? null,
      focused: snapshot.tabs.find((tab) => tab.focused)?.id ?? null,
    });
  }
  return evaluate(`(() => {
    const node = document.querySelector('[data-testid="nav-${destination}"]');
    return { focused: document.activeElement === node, visible: node.matches(':focus-visible'),
      outline: getComputedStyle(node).outlineWidth };
  })()`).then((final) => ({
    ...final,
    initialFocused: initial.tabs.find((tab) => tab.focused)?.id ?? null,
    transitions,
    passedTransitions: transitions.every(
      (row) => row.selectedInTime && row.selected === row.expected && row.focused === row.expected,
    ),
  }));
}

async function waitForNavigationLayout(theme, width) {
  const phone = theme === 'modern-minimal' ? width < 1100 : width < 720;
  const direction = phone ? 'row' : 'column';
  await waitForExpression(
    `(() => { const parent = document.querySelector('[data-testid="nav-dashboard"]')?.parentElement;
      return !!parent && getComputedStyle(parent).flexDirection === '${direction}'; })()`,
    `${theme} ${width}px navigation layout`,
    5000,
  );
}

async function measureCell(destination, language) {
  return evaluate(`(() => {
    const target = document.querySelector('[data-testid="${
      {
        dashboard: 'today-calendar-link',
        calendar: 'new-appointment',
        notes: 'new-notebook',
        tasks: 'task-create',
        settings: 'language-en',
      }[destination]
    }"]');
    const nav = document.querySelector('[data-testid="nav-${destination}"]');
    const rect = (node) => { if (!node) return null; const r = node.getBoundingClientRect();
      return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom }; };
    const weekday = document.querySelector('[data-testid="calendar-weekday-header"]');
    const locale = ${JSON.stringify({ en: 'en-US', de: 'de-DE', tr: 'tr-TR' }[language])};
    const expectedDays = Array.from({length:7}, (_, i) => new Intl.DateTimeFormat(locale,
      {weekday:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2024,0,i+1))));
    const actualDays = weekday ? [...weekday.children].map((node) => node.textContent) : null;
    const clippedText = [...document.querySelectorAll('[data-testid^="nav-"]')]
      .filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'hidden')
      .map((node) => node.getAttribute('data-testid'));
    const midwordNavWraps = [...document.querySelectorAll('[data-testid^="nav-"]')]
      .filter((tab) => tab.getAttribute('aria-label') && !/\\s/.test(tab.getAttribute('aria-label')))
      .flatMap((tab) => {
        const label = tab.getAttribute('aria-label');
        const text = [...tab.querySelectorAll('*')].find((node) =>
          node.children.length === 0 &&
          node.innerText?.trim().replaceAll(String.fromCharCode(173), '') === label);
        if (!text?.firstChild) return [];
        const range = document.createRange();
        range.selectNodeContents(text.firstChild);
        return range.getClientRects().length > 1 &&
          !text.textContent.includes(String.fromCharCode(173)) ? [label] : [];
      });
    return {
      innerWidth: innerWidth, innerHeight: innerHeight,
      rootWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth,
      rootHeight: document.documentElement.scrollHeight, bodyHeight: document.body.scrollHeight,
      nav: rect(nav), primary: rect(target), primaryLabel: target?.getAttribute('aria-label') ?? target?.innerText,
      hasTarget: !!target, clippedText, midwordNavWraps, actualDays, expectedDays,
      scrollContainers: [...document.querySelectorAll('*')].filter((node) => {
        const overflow = getComputedStyle(node).overflowY;
        return (overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight + 1;
      }).length,
    };
  })()`);
}

async function executeCell(cell, group) {
  if (cell.status !== 'UNTESTED') return;
  const begun = Date.now();
  const before = {
    console: result.browserErrors.console.length,
    exceptions: result.browserErrors.exceptions.length,
    loading: result.browserErrors.loading.length,
    crashes: result.browserErrors.crashes.length,
  };
  cell.group = group;
  cell.buildIdentity = result.buildIdentity;
  cell.expected = {
    navigation:
      'Five catalog names, one selected tab, four inactive tabs, tablist and panel relationship',
    documentLanguage: cell.language,
    target: 'Destination navigation and primary action at least 44x44 CSS px',
    layout: 'No unintended horizontal document overflow, clipped labels, or unreachable actions',
    calendar: cell.destination === 'calendar' ? 'Seven locale weekday labels' : 'not applicable',
    errors: 'No console/resource error or JavaScript exception',
    human: [
      'Screenshot readability and visual identity',
      'Language quality where applicable',
      'Screen-reader and keyboard experience',
      'Zoom, contrast, reduced motion where applicable',
    ],
  };
  try {
    await setTheme(cell.theme);
    await setLanguage(cell.language);
    const pair = `${cell.theme}/${cell.language}`;
    if (!verifiedPairs.has(pair)) {
      await verifyFixture(`first visit ${pair}`);
      verifiedPairs.add(pair);
    }
    await page.command('Emulation.setDeviceMetricsOverride', {
      width: cell.width,
      height: cell.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await waitForExpression(
      `innerWidth === ${cell.width} && innerHeight === ${cell.height}`,
      `${cell.id} viewport`,
      5000,
    );
    await waitForNavigationLayout(cell.theme, cell.width);
    await clickTestId(`nav-${cell.destination}`);
    const nav = await checkNavigation(
      cell.theme,
      cell.language,
      cell.destination,
      `matrix ${cell.id}`,
    );
    const measure = await measureCell(cell.destination, cell.language);
    const focus = await keyboardFocus(cell.destination);
    await clickTestId(`nav-${cell.destination}`);
    await waitForExpression(
      `document.querySelector('[data-testid="nav-${cell.destination}"]')?.getAttribute('aria-selected') === 'true'`,
      `${cell.id} restored destination`,
      5000,
    );
    const consoleErrors = result.browserErrors.console.slice(before.console);
    const jsExceptions = result.browserErrors.exceptions.slice(before.exceptions);
    const resourceErrors = result.browserErrors.loading.slice(before.loading);
    const crashes = result.browserErrors.crashes.slice(before.crashes);
    const primaryLabels = {
      en: {
        dashboard: 'Calendar',
        calendar: ['Add appointment', 'New appointment'],
        notes: 'New notebook',
        tasks: 'Add task',
        settings: 'English',
      },
      de: {
        dashboard: 'Kalender',
        calendar: ['Termin hinzufügen', 'Neuer Termin'],
        notes: 'Neues Notizbuch',
        tasks: 'Aufgabe hinzufügen',
        settings: 'English',
      },
      tr: {
        dashboard: 'Takvim',
        calendar: ['Etkinlik ekle', 'Yeni etkinlik'],
        notes: 'Yeni defter',
        tasks: 'Görev ekle',
        settings: 'English',
      },
    };
    const expectedLabel = primaryLabels[cell.language][cell.destination];
    const digitalCalendarLabels = {
      en: 'Open calendar',
      de: 'Kalender öffnen',
      tr: 'Takvimi aç',
    };
    const labels =
      cell.theme === 'digital-workspace' && cell.destination === 'dashboard'
        ? [digitalCalendarLabels[cell.language]]
        : Array.isArray(expectedLabel)
          ? expectedLabel
          : [expectedLabel];
    const labelOk = labels.some((label) => measure.primaryLabel?.includes(label));
    const assertions = {
      appReady: nav.actual.tabs.length === 5 && !!measure.hasTarget,
      localizedNavigation: nav.pass,
      documentLanguage: nav.actual.language === cell.language,
      localizedPrimaryLabel: labelOk,
      navigationAndPrimaryTargets44: [measure.nav, measure.primary].every(
        (r) => r && r.width >= 44 && r.height >= 44,
      ),
      keyboardFocus:
        focus.initialFocused === cell.destination &&
        focus.passedTransitions &&
        focus.focused &&
        focus.visible &&
        parseFloat(focus.outline) >= 2,
      noHorizontalOverflow:
        measure.rootWidth <= cell.width + 1 && measure.bodyWidth <= cell.width + 1,
      noClippingIndicator:
        measure.clippedText.length === 0 &&
        measure.midwordNavWraps.length === 0 &&
        measure.nav?.x >= -1 &&
        measure.nav?.right <= cell.width + 1 &&
        (cell.theme !== 'elegant-planner' ||
          cell.width >= 720 ||
          (measure.nav?.x >= 5 && measure.nav?.right <= cell.width - 5)),
      verticalScrollAvailable:
        measure.rootHeight >= cell.height ||
        measure.bodyHeight >= cell.height ||
        measure.scrollContainers > 0,
      calendarWeekdays:
        cell.destination !== 'calendar' ||
        JSON.stringify(measure.actualDays) ===
          JSON.stringify(
            cell.theme === 'elegant-planner'
              ? measure.expectedDays.map((day) => day.slice(0, 1))
              : measure.expectedDays,
          ),
      noConsoleErrors: consoleErrors.length === 0,
      noJsExceptions: jsExceptions.length === 0,
      noResourceErrors: resourceErrors.length === 0,
      noTargetCrash: crashes.length === 0,
      noFaviconError: ![...consoleErrors, ...resourceErrors].some((error) =>
        error.includes('favicon.ico'),
      ),
    };
    cell.assertions = assertions;
    cell.measurement = measure;
    cell.focus = focus;
    cell.browserErrors = { consoleErrors, jsExceptions, resourceErrors, crashes };
    cell.screenshot = path
      .relative(root, path.join(screenshots, `${cell.id.replaceAll('/', '__')}.png`))
      .replaceAll('\\', '/');
    const captured = await page.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    fs.writeFileSync(path.join(root, cell.screenshot), Buffer.from(captured.data, 'base64'));
    const values = Object.values(assertions);
    result.assertionTotals.passed += values.filter(Boolean).length;
    result.assertionTotals.failed += values.filter((value) => !value).length;
    cell.automatedPass = values.every(Boolean);
    cell.status = cell.automatedPass ? 'PENDING' : 'FAIL';
    cell.pending = cell.automatedPass
      ? 'Human visual, language, and assistive review not yet recorded'
      : null;
    if (!cell.automatedPass) {
      const failures = Object.entries(assertions)
        .filter(([, value]) => !value)
        .map(([name]) => name);
      result.defects.push({
        id: `AUTO-${String(result.defects.length + 1).padStart(3, '0')}`,
        severity: 'pending triage',
        cellId: cell.id,
        failures,
        expected: cell.expected,
        actual: { measurement: measure, browserErrors: cell.browserErrors },
        screenshot: cell.screenshot,
        suspectedComponent: 'pending triage',
        rootCause: 'UNKNOWN',
        reproduction: `Select ${cell.theme}, ${cell.language}, ${cell.width}x${cell.height}, ${cell.destination}`,
      });
    }
  } catch (error) {
    cell.status = 'BLOCKED';
    cell.error = sanitize(error?.stack ?? error);
    try {
      const blockedShot = path.join(screenshots, `${cell.id.replaceAll('/', '__')}-blocked.png`);
      const captured = await page.command('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });
      fs.writeFileSync(blockedShot, Buffer.from(captured.data, 'base64'));
      cell.screenshot = path.relative(root, blockedShot).replaceAll('\\', '/');
    } catch (captureError) {
      cell.screenshotError = sanitize(captureError);
    }
  } finally {
    cell.durationMs = Date.now() - begun;
  }
}

async function runGroup(name, ids) {
  const begun = Date.now();
  const before = {
    pending: result.cells.filter((cell) => cell.status === 'PENDING').length,
    failed: result.cells.filter((cell) => cell.status === 'FAIL').length,
    blocked: result.cells.filter((cell) => cell.status === 'BLOCKED').length,
  };
  for (const [index, id] of ids.entries()) {
    await executeCell(findCell(id), name);
    if ((index + 1) % 10 === 0 || index + 1 === ids.length)
      process.stdout.write(`${name}: ${index + 1}/${ids.length}\n`);
    const cell = findCell(id);
    if (cell.status === 'BLOCKED' && cell.error.includes('DATA_INTEGRITY'))
      throw new Error(cell.error);
    const recurring = result.cells.filter(
      (row) =>
        row.group === name &&
        row.status === 'FAIL' &&
        row.assertions &&
        Object.keys(row.assertions).some(
          (key) => !row.assertions[key] && cell.assertions && cell.assertions[key] === false,
        ),
    ).length;
    if (recurring >= 3) {
      result.stageResults.push({
        stage: name,
        stoppedAt: id,
        reason: 'Recurring automated failure in three cells',
      });
      return false;
    }
    if (result.cells.filter((row) => row.group === name && row.status === 'BLOCKED').length >= 3) {
      result.stageResults.push({ stage: name, stoppedAt: id, reason: 'Three blocked cells' });
      return false;
    }
  }
  result.stageResults.push({
    stage: name,
    durationMs: Date.now() - begun,
    pending: result.cells.filter((cell) => cell.status === 'PENDING').length - before.pending,
    failed: result.cells.filter((cell) => cell.status === 'FAIL').length - before.failed,
    blocked: result.cells.filter((cell) => cell.status === 'BLOCKED').length - before.blocked,
  });
  return true;
}

async function probeOwnerFindings() {
  const findings = [
    {
      id: 'OWNER-DE-WORDING-DATE',
      status: 'UNVERIFIED',
      requirement: 'Native German wording and date quality',
    },
    { id: 'OWNER-TR-WORDING', status: 'UNVERIFIED', requirement: 'Native Turkish wording quality' },
    {
      id: 'OWNER-CALENDAR-FIELD-LABEL',
      status: 'UNVERIFIED',
      requirement: 'Human clarity of Calendar field labels',
    },
    {
      id: 'OWNER-NOTES-BACK-LABEL',
      status: 'UNVERIFIED',
      requirement: 'Human clarity of Notes back-navigation label',
    },
    {
      id: 'OWNER-DISABLED-TOOLS',
      status: 'UNVERIFIED',
      requirement: 'Human explanation and assistive announcement for disabled drawing controls',
    },
  ];
  await setTheme('modern-minimal');
  await setLanguage('en');
  await page.command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await checkContent('owner finding grid probe', 'en');
  await clickTestId('tools-menu');
  await clickTestId('paper-grid');
  const geometry = await waitFor(
    async () => {
      const value = await paperGeometry();
      return paperPass('grid', value) ? value : false;
    },
    'owner grid width probe',
    3000,
  ).catch(async () => paperGeometry());
  const grid = {
    canvas: geometry.canvas,
    pattern: geometry.pattern,
    verticalCount: geometry.vertical.length,
    firstVertical: geometry.vertical[0]?.left ?? null,
    lastVertical: geometry.vertical.at(-1)?.left ?? null,
    uncoveredWidth:
      geometry.pattern && geometry.vertical.length
        ? geometry.pattern.width - geometry.vertical.at(-1).left
        : null,
  };
  const pass = paperPass('grid', geometry);
  const gridShot = path.join(screenshots, 'owner-grid-paper-1280x800.png');
  const capture = await page.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  fs.writeFileSync(gridShot, Buffer.from(capture.data, 'base64'));
  const finding = {
    id: 'OWNER-GRID-PAPER',
    status: pass ? 'PASS' : 'FAIL',
    grid,
    screenshot: path.relative(root, gridShot).replaceAll('\\', '/'),
    expected: 'Grid lines cover the full Notes editor width',
    actual: pass
      ? 'Measured pattern and grid lines cover the editor at desktop width'
      : 'Grid geometry did not satisfy the measured width and spacing checks',
  };
  result.ownerFindings = [finding, ...findings];
  if (!pass) result.defects.push(finding);
  return finding;
}

async function paperGeometry() {
  return evaluate(`(() => {
    const input = document.querySelector('[data-testid="note-text"]');
    const canvas = input?.parentElement;
    const pattern = document.querySelector('[data-testid="paper-pattern"]');
    const box = (node) => { if (!node) return null; const r = node.getBoundingClientRect();
      return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom }; };
    const base = pattern?.getBoundingClientRect();
    const horizontal = [...document.querySelectorAll('[data-testid="paper-horizontal-line"]')]
      .map((node) => { const r=node.getBoundingClientRect(); return {top:r.top-base.top,
        left:r.left-base.left,right:r.right-base.left,width:r.width}; });
    const vertical = [...document.querySelectorAll('[data-testid="paper-vertical-line"]')]
      .map((node) => { const r=node.getBoundingClientRect(); return {left:r.left-base.left,
        top:r.top-base.top,bottom:r.bottom-base.top,height:r.height}; });
    input?.focus(); input?.setSelectionRange(0, Math.min(5, input.value.length));
    return { canvas:box(canvas), pattern:box(pattern), horizontal, vertical,
      pointerEvents: pattern ? getComputedStyle(pattern).pointerEvents : null,
      text:input?.value, selectionWorks:document.activeElement===input && input.selectionEnd>0,
      rootWidth:document.documentElement.scrollWidth, bodyWidth:document.body.scrollWidth,
      viewportWidth:innerWidth, scrollHeight:document.documentElement.scrollHeight,
      viewportHeight:innerHeight };
  })()`);
}

function paperPass(style, geometry) {
  const { pattern, horizontal, vertical } = geometry;
  const spacing = (values) =>
    values.every((value, index) => index === 0 || Math.abs(value - values[index - 1] - 30) <= 1);
  const horizontalOk =
    pattern &&
    horizontal.length === Math.max(0, Math.ceil((pattern.height - 52) / 30)) &&
    (!horizontal.length ||
      (Math.abs(horizontal[0].top - 52) <= 1 &&
        pattern.height - horizontal.at(-1).top <= 30 &&
        horizontal.every((line) => Math.abs(line.width - pattern.width) <= 1) &&
        spacing(horizontal.map((line) => line.top))));
  const verticalOk =
    pattern &&
    vertical.length === Math.max(0, Math.ceil((pattern.width - 26) / 30)) &&
    (!vertical.length ||
      (Math.abs(vertical[0].left - 26) <= 1 &&
        pattern.width - vertical.at(-1).left <= 30 &&
        vertical.every((line) => Math.abs(line.height - pattern.height) <= 1) &&
        spacing(vertical.map((line) => line.left))));
  return (
    geometry.text === fixture.body &&
    geometry.selectionWorks &&
    geometry.rootWidth <= geometry.viewportWidth + 1 &&
    geometry.bodyWidth <= geometry.viewportWidth + 1 &&
    (style === 'blank'
      ? !pattern && !horizontal.length && !vertical.length
      : geometry.pointerEvents === 'none' &&
        horizontalOk &&
        (style === 'lined' ? vertical.length === 0 : verticalOk))
  );
}

async function capture(name) {
  const destination = path.join(screenshots, name);
  const shot = await page.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  fs.writeFileSync(destination, Buffer.from(shot.data, 'base64'));
  return path.relative(root, destination).replaceAll('\\', '/');
}

async function scrollProbe() {
  return evaluate(`(async () => {
    const canvas = document.querySelector('[data-testid="note-text"]')?.parentElement;
    const pattern = document.querySelector('[data-testid="paper-pattern"]');
    if (!canvas || !pattern) return {pass:false, reason:'Missing editor or grid pattern'};
    const relative = () => { const c=canvas.getBoundingClientRect(), p=pattern.getBoundingClientRect();
      return {x:p.x-c.x,y:p.y-c.y}; };
    const before = relative();
    const candidates = [];
    for (let node=canvas.parentElement; node; node=node.parentElement)
      if (node.scrollHeight > node.clientHeight + 1) candidates.push(node);
    if (!candidates.includes(document.scrollingElement)) candidates.push(document.scrollingElement);
    for (const node of candidates) {
      const original=node.scrollTop;
      node.scrollTop=0;
      await new Promise(requestAnimationFrame);
      node.scrollTop=Math.min(100,node.scrollHeight-node.clientHeight);
      await new Promise(requestAnimationFrame);
      const moved=node.scrollTop>1;
      const after=relative();
      node.scrollTop=original;
      if (moved) return {pass:Math.abs(before.x-after.x)<=1 && Math.abs(before.y-after.y)<=1,
        moved:true, before, after, candidate:node===document.scrollingElement?'document':node.tagName};
    }
    return {pass:document.documentElement.scrollHeight<=innerHeight+1,
      moved:false, reason:'No scrollable area at this viewport', before};
  })()`);
}

async function runFocusedPaper() {
  const rows = [];
  const heightProbes = [];
  const scrollProbes = [];
  const restorations = [];
  const viewportOrder = [
    [1280, 800],
    [360, 640],
    [1920, 1080],
    [390, 844],
    [768, 1024],
  ];
  for (const theme of themes) {
    await setTheme(theme);
    await setLanguage('en');
    await checkContent(`7A15 paper ${theme}`, 'en');
    const gridPresentBeforeSwitch = await evaluate(
      `document.querySelectorAll('[data-testid="paper-vertical-line"]').length > 0`,
    );
    restorations.push({
      theme,
      expectedGrid: theme !== themes[0],
      gridPresent: gridPresentBeforeSwitch,
      pass: gridPresentBeforeSwitch === (theme !== themes[0]),
    });
    if (!(await evaluate(`!!document.querySelector('[data-testid="paper-grid"]')`)))
      await clickTestId('tools-menu');
    for (const [width, height] of viewportOrder) {
      await page.command('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await waitForExpression(
        `innerWidth === ${width} && innerHeight === ${height}`,
        `${theme} ${width}x${height} viewport`,
        5000,
      );
      for (const style of ['blank', 'lined', 'grid']) {
        await clickTestId(`paper-${style}`);
        const geometry = await waitFor(
          async () => {
            const value = await paperGeometry();
            return paperPass(style, value) ? value : false;
          },
          `${theme} ${width}x${height} ${style} geometry`,
          3000,
        ).catch(async () => paperGeometry());
        const row = {
          id: `${theme}/en/${width}x${height}/${style}`,
          theme,
          width,
          height,
          style,
          geometry,
          pass: paperPass(style, geometry),
          screenshot: await capture(`${theme}__${width}x${height}__${style}.png`),
        };
        rows.push(row);
      }
      scrollProbes.push({ theme, width, height, ...(await scrollProbe()) });
      if (width === 1280) {
        const before = rows.at(-1).geometry;
        await evaluate(
          `document.querySelector('[data-testid="note-text"]').parentElement.style.minHeight='740px'`,
        );
        const grown = await waitFor(
          async () => {
            const value = await paperGeometry();
            return value.pattern?.height >= before.pattern.height + 100 && paperPass('grid', value)
              ? value
              : false;
          },
          `${theme} height growth`,
          3000,
        ).catch(async () => paperGeometry());
        heightProbes.push({
          theme,
          beforeHeight: before.pattern.height,
          grownHeight: grown.pattern?.height ?? null,
          pass: paperPass('grid', grown) && grown.pattern.height >= before.pattern.height + 100,
          horizontalCount: grown.horizontal.length,
          verticalCount: grown.vertical.length,
          screenshot: await capture(`${theme}__height-grown.png`),
        });
        await evaluate(
          `document.querySelector('[data-testid="note-text"]').parentElement.style.minHeight=''`,
        );
      }
    }
    await verifyFixture(`7A15 paper after ${theme}`);
  }
  result.focused.paper = {
    rows,
    heightProbes,
    scrollProbes,
    restorations,
    pass:
      rows.length === 45 &&
      rows.every((row) => row.pass) &&
      heightProbes.every((row) => row.pass) &&
      scrollProbes.every((row) => row.pass) &&
      restorations.every((row) => row.pass),
  };
  record('focused-paper', {
    checks: rows.length,
    passed: rows.filter((row) => row.pass).length,
    heightProbes,
    scrollFailures: scrollProbes.filter((row) => !row.pass),
    restorations,
  });
}

async function pressKey(key, code) {
  for (const type of ['keyDown', 'keyUp'])
    await page.command('Input.dispatchKeyEvent', {
      type,
      key,
      code: key,
      windowsVirtualKeyCode: code,
    });
}

async function runFocusedNavigation() {
  const failures = [];
  const repetitions = 8;
  let sequences = 0;
  let transitions = 0;
  for (const theme of themes) {
    await setTheme(theme);
    for (const language of languages) {
      await setLanguage(language);
      for (const [width, height] of [
        [390, 844],
        [1280, 800],
      ]) {
        await page.command('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await waitForExpression(
          `innerWidth === ${width} && innerHeight === ${height}`,
          `${theme}/${language}/${width}x${height} focus viewport`,
          5000,
        );
        await waitForNavigationLayout(theme, width);
        for (const destination of destinations) {
          for (let repetition = 0; repetition < repetitions; repetition++) {
            await clickTestId(`nav-${destination}`);
            await waitForExpression(
              `document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected') === 'true'`,
              `${destination} selected before focus`,
              3000,
            );
            await evaluate(`(() => {
              window.__planoraFocusTrace = [];
              if (!window.__planoraFocusInstalled) {
                for (const type of ['keydown','focusin','focusout'])
                  document.addEventListener(type, (event) => window.__planoraFocusTrace.push({
                    type, key:event.key ?? null,
                    target:event.target?.getAttribute?.('data-testid') ?? event.target?.tagName,
                    active:document.activeElement?.getAttribute?.('data-testid') ?? document.activeElement?.tagName,
                  }), true);
                window.__planoraFocusInstalled = true;
              }
              document.querySelector('[data-testid="nav-${destination}"]').focus();
            })()`);
            const before = await navSnapshot();
            const next =
              destinations[(destinations.indexOf(destination) + 1) % destinations.length];
            await pressKey('ArrowRight', 39);
            transitions++;
            const rightSelected = await waitForExpression(
              `document.querySelector('[data-testid="nav-${next}"]')?.getAttribute('aria-selected') === 'true'`,
              `${destination} ArrowRight selected`,
              1000,
            )
              .then(() => true)
              .catch(() => false);
            const afterRight = await navSnapshot();
            await pressKey('ArrowLeft', 37);
            transitions++;
            const leftSelected = await waitForExpression(
              `document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected') === 'true'`,
              `${destination} ArrowLeft selected`,
              1000,
            )
              .then(() => true)
              .catch(() => false);
            const afterLeft = await navSnapshot();
            sequences++;
            const selected = (snapshot) => snapshot.tabs.find((tab) => tab.selected === 'true')?.id;
            const focused = (snapshot) => snapshot.tabs.find((tab) => tab.focused)?.id;
            const pass =
              focused(before) === destination &&
              rightSelected &&
              leftSelected &&
              selected(afterRight) === next &&
              focused(afterRight) === next &&
              selected(afterLeft) === destination &&
              focused(afterLeft) === destination;
            if (!pass) {
              const details = await evaluate(`({ trace:window.__planoraFocusTrace,
                active:document.activeElement?.outerHTML?.slice(0,700) ?? null })`);
              failures.push({
                theme,
                language,
                width,
                height,
                destination,
                repetition,
                before,
                afterRight,
                afterLeft,
                rightSelected,
                leftSelected,
                details,
                screenshot:
                  failures.length < 5
                    ? await capture(`focus-failure-${failures.length + 1}.png`)
                    : null,
              });
            }
          }
        }
      }
    }
  }
  result.focused.navigation = {
    repetitionsPerCombination: repetitions,
    sequences,
    transitions,
    failures,
    pass: failures.length === 0,
  };
  record('focused-navigation', { sequences, transitions, failures: failures.length });
  const directRoutes = [];
  for (const destination of destinations) {
    const route = destination === 'dashboard' ? '' : destination;
    await page.command('Page.navigate', { url: `${result.origin}${route}` });
    await waitForExpression(
      `document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected') === 'true'`,
      `${destination} direct route`,
      10000,
    );
    const snapshot = await navSnapshot();
    directRoutes.push({
      destination,
      route: `/${route}`,
      selected: snapshot.tabs.find((tab) => tab.selected === 'true')?.id,
      focused: snapshot.tabs.find((tab) => tab.focused)?.id,
      language: snapshot.language,
      pass:
        snapshot.tabs.find((tab) => tab.selected === 'true')?.id === destination &&
        snapshot.language === activeLanguage,
    });
  }
  await evaluate('window.__phase7aReloadMarker = true');
  await page.command('Page.reload');
  await waitForExpression(
    `window.__phase7aReloadMarker !== true && document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-selected') === 'true' && document.documentElement.lang === '${activeLanguage}'`,
    'Settings reload selected and language restored',
    10000,
  );
  result.focused.directRoutes = {
    rows: directRoutes,
    reload: { destination: 'settings', language: await evaluate('document.documentElement.lang') },
    pass:
      directRoutes.every((row) => row.pass) &&
      (await evaluate('document.documentElement.lang')) === activeLanguage,
  };
}

async function runFocusedOffline() {
  await waitForExpression(
    `navigator.serviceWorker?.ready.then(() => true)`,
    'service worker ready',
    10000,
  );
  await page.command('Page.reload');
  await waitForExpression(
    `!!navigator.serviceWorker?.controller && !!document.querySelector('[data-testid="nav-dashboard"]')`,
    'service worker control after reload',
    10000,
  );
  const cacheNames = await evaluate(`caches.keys()`);
  const shellCache = cacheNames.find((name) => name.startsWith('planora-shell-'));
  assert(shellCache === result.buildIdentity, 'Offline shell build identity mismatch');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  try {
    await page.command('Page.navigate', { url: `${result.origin}notes` });
    await waitForExpression(
      `document.querySelector('[data-testid="nav-notes"]')?.getAttribute('aria-selected') === 'true'`,
      'offline Notes navigation',
      10000,
    );
    await verifyFixture('7A15 offline paper build');
    result.focused.offline = {
      status: 'PASS',
      shellCache,
      contentFingerprint: result.content.verifications.at(-1).fingerprint,
      screenshot: await capture('offline-notes-content.png'),
    };
  } finally {
    await page.command('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
  }
  record('focused-offline', { status: result.focused.offline.status, shellCache });
}

async function restartDisposableChrome(language) {
  const previousPid = chrome.pid;
  page.close();
  browser.close();
  chrome.kill();
  await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), sleep(5000)]);
  assert(chrome.exitCode !== null || chrome.signalCode !== null, 'Disposable Chrome did not stop');
  fs.rmSync(portFile, { force: true });
  const args = [
    ...(visibleChrome ? [] : ['--headless=new']),
    '--enable-automation',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    'about:blank',
  ];
  chrome = spawn(chromePath, args, {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert(chrome.pid, 'Restarted Chrome did not receive a PID');
  chrome.stdout.on('data', (chunk) => appendOutput('stdout', chunk));
  chrome.stderr.on('data', (chunk) => appendOutput('stderr', chunk));
  chrome.on('exit', (code, signal) => {
    result.chrome.exitCode = code;
    result.chrome.exitSignal = signal;
    result.chrome.exitAt = Date.now() - startedAt;
  });
  result.chrome.rootPid = chrome.pid;
  result.chrome.exitCode = null;
  result.chrome.exitSignal = null;
  await waitFor(() => fs.existsSync(portFile), 'restarted Chrome port file', 12000);
  const [portString, endpointPath] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  const port = Number(portString);
  assert(
    Number.isInteger(port) && endpointPath?.startsWith('/devtools/browser/'),
    'Restarted Chrome CDP endpoint',
  );
  const response = await waitFor(
    async () => {
      try {
        const reply = await fetchBounded(`http://127.0.0.1:${port}/json/version`);
        return reply.ok ? reply : false;
      } catch {
        return false;
      }
    },
    'restarted Chrome CDP response',
    5000,
  );
  const version = await response.json();
  assert(
    new URL(version.webSocketDebuggerUrl).pathname === endpointPath,
    'Restarted Chrome CDP path',
  );
  browser = new CdpConnection(version.webSocketDebuggerUrl, 'browser');
  await browser.open();
  const commandLine = await browser.command('Browser.getBrowserCommandLine');
  assert(
    commandLine.arguments.some(
      (arg) => arg.toLowerCase() === `--user-data-dir=${profile}`.toLowerCase(),
    ),
    'Restarted Chrome did not use disposable profile',
  );
  const targetResponse = await fetchBounded(`http://127.0.0.1:${port}/json/new?about:blank`, {
    method: 'PUT',
  });
  assert(targetResponse.ok, 'Restarted Chrome target creation');
  const target = await targetResponse.json();
  page = new CdpConnection(target.webSocketDebuggerUrl, 'page');
  await page.open();
  for (const method of [
    'Page.enable',
    'Runtime.enable',
    'Log.enable',
    'Network.enable',
    'Inspector.enable',
  ])
    await page.command(method);
  await page.command('Page.navigate', { url: result.origin });
  await waitForExpression(
    `document.documentElement.lang === '${language}' && !!document.querySelector('[data-testid="nav-dashboard"]') && !!document.querySelector('[data-testid="nav-tasks"]')`,
    `${language} browser restart`,
    15000,
  );
  result.targeted.startup.push({
    language,
    action: 'browser restart',
    documentLanguage: await evaluate('document.documentElement.lang'),
    previousPid,
    restartedPid: chrome.pid,
    status: 'PASS',
  });
  await verifyFixture(`${language} browser restart`);
}

async function runTargeted7a1() {
  const expectedLabels = {
    en: ['Title', 'Start date', 'Start time', 'End time', 'End date', 'Time zone'],
    de: ['Titel', 'Startdatum', 'Startzeit', 'Endzeit', 'Enddatum', 'Zeitzone'],
    tr: [
      'Başlık',
      'Başlangıç tarihi',
      'Başlangıç saati',
      'Bitiş saati',
      'Bitiş tarihi',
      'Saat dilimi',
    ],
  };
  const fields = [
    'appointment-title',
    'appointment-date',
    'appointment-start',
    'appointment-end',
    'appointment-end-date',
    'appointment-zone',
  ];
  const sizes = [
    [360, 640],
    [390, 844],
    [1280, 800],
  ];
  const taskCounts = {
    en: ['1 open task', 'No open tasks'],
    de: ['1 offene Aufgabe', 'Keine offenen Aufgaben'],
    tr: ['1 tamamlanmamış görev', 'Tamamlanmamış görev yok'],
  };
  await clickTestId('nav-tasks');
  const taskId = await evaluate(
    `document.querySelector('[data-testid^="edit-task-"]')?.dataset.testid?.slice(10)`,
  );
  assert(taskId, 'Synthetic task row missing');
  await clickTestId(`edit-task-${taskId}`);
  await inputTestId(`task-due-${taskId}`, '2020-01-02');
  await clickTestId('save-task-edit');
  await waitForExpression(
    `!!document.querySelector('[data-testid="edit-task-${taskId}"]')`,
    'synthetic overdue task saved',
    5000,
  );

  for (const theme of themes) {
    for (const language of languages) {
      await setTheme(theme);
      await setLanguage(language);
      await page.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await waitForExpression(
        'innerWidth === 390 && innerHeight === 844',
        'task transition viewport',
        5000,
      );
      await waitForNavigationLayout(theme, 390);
      await clickTestId('nav-tasks');
      await clickTestId('task-status-all');
      const active = await evaluate(
        `document.querySelector('[data-testid="edit-task-${taskId}"]')?.innerText`,
      );
      const overdue = { en: 'Overdue', de: 'Überfällig', tr: 'Gecikmiş' }[language];
      if (theme !== 'modern-minimal')
        assert(active?.includes(overdue), `${theme}/${language} active overdue missing`);
      assert(
        await evaluate(
          `document.body.innerText.includes(${JSON.stringify(taskCounts[language][0])})`,
        ),
        `${theme}/${language} initial task count`,
      );
      const activeShot = await capture(`task-${theme}-${language}-active.png`);
      await clickTestId(`task-${taskId}`);
      await waitForExpression(
        `document.querySelector('[data-testid="task-${taskId}"]')?.innerText.includes('✓')`,
        `${theme}/${language} completion`,
        5000,
      );
      const completed = await evaluate(`(() => {
        const row = document.querySelector('[data-testid="edit-task-${taskId}"]');
        const title = [...row.querySelectorAll('*')].find((node) => node.textContent === ${JSON.stringify(fixture.task)} && !node.children.length);
        return {text: row.innerText, strike: title ? getComputedStyle(title).textDecorationLine : null};
      })()`);
      assert(completed.strike?.includes('line-through'), `${theme}/${language} strike missing`);
      if (theme !== 'modern-minimal')
        assert(
          completed.text.includes('2020') && !completed.text.includes(overdue),
          `${theme}/${language} completed date/status`,
        );
      assert(
        await evaluate(
          `document.body.innerText.includes(${JSON.stringify(taskCounts[language][1])})`,
        ),
        `${theme}/${language} completed task count`,
      );
      const completedShot = await capture(`task-${theme}-${language}-completed.png`);
      await clickTestId('nav-dashboard');
      assert(
        !(await evaluate(`document.body.innerText.includes(${JSON.stringify(fixture.task)})`)),
        `${theme}/${language} Today still shows complete task`,
      );
      await clickTestId('nav-tasks');
      await clickTestId(`task-${taskId}`);
      await waitForExpression(
        `!document.querySelector('[data-testid="task-${taskId}"]')?.innerText.includes('✓')`,
        `${theme}/${language} reopen`,
        5000,
      );
      const reopened = await evaluate(
        `document.querySelector('[data-testid="edit-task-${taskId}"]')?.innerText`,
      );
      if (theme !== 'modern-minimal')
        assert(reopened?.includes(overdue), `${theme}/${language} overdue not restored`);
      assert(
        await evaluate(
          `document.body.innerText.includes(${JSON.stringify(taskCounts[language][0])})`,
        ),
        `${theme}/${language} reopened task count`,
      );
      result.targeted.taskTransitions.push({
        theme,
        language,
        activeShot,
        completedShot,
        status: 'PASS',
      });
      await clickTestId('nav-dashboard');
      assert(
        await evaluate(`document.body.innerText.includes(${JSON.stringify(fixture.task)})`),
        `${theme}/${language} Today missing reopened task`,
      );

      for (const [width, height] of sizes) {
        await page.command('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await waitForExpression(
          `innerWidth === ${width} && innerHeight === ${height}`,
          'targeted viewport',
          5000,
        );
        await waitForNavigationLayout(theme, width);
        await clickTestId('nav-calendar');
        await clickTestId('new-appointment');
        await waitForExpression(
          `!!document.querySelector('[data-testid="appointment-zone"]')`,
          'appointment form',
          5000,
        );
        const before = await evaluate(`(() => {
          const ids = ${JSON.stringify(fields)};
          return {
            fields: ids.map((id) => {
              const input = document.querySelector('[data-testid="' + id + '"]');
              const label = document.getElementById(input?.getAttribute('aria-labelledby'));
              const rect = label?.getBoundingClientRect();
              return {id, label: label?.innerText, accessibleName: input?.getAttribute('aria-label'), association: !!label,
                left: rect?.left, right: rect?.right, inputValue: input?.value};
            }),
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth,
          };
        })()`);
        result.targeted.lastProbe = { theme, language, width, before };
        assert(
          before.fields.every(
            (field, index) =>
              field.association &&
              field.label === expectedLabels[language][index] &&
              field.accessibleName === expectedLabels[language][index] &&
              field.left >= -1 &&
              field.right <= width + 1,
          ),
          `${theme}/${language}/${width} localized label or association`,
        );
        assert(
          before.documentWidth <= width + 1,
          `${theme}/${language}/${width} horizontal overflow`,
        );
        assert(/^\d{4}-\d{2}-\d{2}$/.test(before.fields[1].inputValue), 'ISO start date contract');
        let keyboardOrder = null;
        if (width === 360) {
          keyboardOrder = ['appointment-title'];
          await evaluate(`document.querySelector('[data-testid="appointment-title"]')?.focus()`);
          for (const id of fields.slice(1)) {
            await page.command('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: 'Tab',
              code: 'Tab',
              windowsVirtualKeyCode: 9,
            });
            await page.command('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: 'Tab',
              code: 'Tab',
              windowsVirtualKeyCode: 9,
            });
            const focused = await evaluate('document.activeElement?.dataset.testid');
            keyboardOrder.push(focused);
            assert(
              focused === id,
              `${theme}/${language} form tab order expected ${id}, found ${focused}`,
            );
          }
        }
        await inputTestId('appointment-title', 'Synthetic draft only');
        await inputTestId('appointment-end-date', before.fields[1].inputValue);
        await clickTestId('appointment-details-toggle');
        assert(
          await evaluate(
            `document.getElementById('appointment-zone-label')?.innerText === ${JSON.stringify(expectedLabels[language][5])}`,
          ),
          `${theme}/${language}/${width} populated label disappeared`,
        );
        let topShot = null;
        let bottomShot = null;
        if (width !== 390) {
          await evaluate(
            `document.getElementById('appointment-title-label')?.scrollIntoView({block:'start'})`,
          );
          topShot = await capture(`calendar-form-${theme}-${language}-${width}-top.png`);
          if (width === 360) {
            await evaluate(
              `document.querySelector('[data-testid="appointment-zone"]')?.scrollIntoView({block:'center'})`,
            );
            bottomShot = await capture(`calendar-form-${theme}-${language}-${width}-bottom.png`);
          }
        }
        result.targeted.cells.push({
          theme,
          language,
          width,
          height,
          labels: before.fields,
          keyboardOrder,
          topShot,
          bottomShot,
          status: 'PASS',
        });
        await clickTestId('appointment-cancel');
        record('targeted-form', { theme, language, width, status: 'PASS' });
      }
    }
  }

  for (const language of languages) {
    await setLanguage(language);
    await evaluate('window.__phase7aReloadMarker = true');
    await page.command('Page.reload');
    await waitForExpression(
      `window.__phase7aReloadMarker !== true && document.documentElement.lang === '${language}' && !!document.querySelector('[data-testid="nav-dashboard"]') && !!document.querySelector('[data-testid="nav-tasks"]')`,
      `${language} preference reload`,
      10000,
    );
    result.targeted.startup.push({
      language,
      action: 'reload',
      documentLanguage: await evaluate('document.documentElement.lang'),
      status: 'PASS',
    });
    await verifyFixture(`${language} startup reload`);
  }
  await runFocusedOffline();
  for (const language of languages) {
    await setLanguage(language);
    await restartDisposableChrome(language);
  }
  result.targeted.status = 'AUTOMATED_PASS_HUMAN_REVIEW_PENDING';
}

async function runExpandedAcceptance() {
  const checks = result.expanded.checks;
  const add = (name, pass, actual) => {
    checks.push({ name, status: pass ? 'AUTOMATED PASS' : 'FAIL', actual });
    assert(pass, `${name}: ${JSON.stringify(actual)}`);
  };
  const findRowId = async (prefix, title) =>
    evaluate(`(() => [...document.querySelectorAll('[data-testid^=${JSON.stringify(prefix)}]')]
      .find(node => node.innerText?.includes(${JSON.stringify(title)}))?.getAttribute('data-testid'))()`);
  const reloadAndWait = async (destination) => {
    await evaluate('window.__expandedReloadMarker = true');
    await page.command('Page.reload');
    await waitForExpression(
      `window.__expandedReloadMarker !== true && !!document.querySelector('[data-testid="nav-${destination}"]')`,
      `${destination} reload settled`,
    );
  };

  await clickTestId('nav-calendar');
  await clickTestId('new-appointment');
  await inputTestId('appointment-title', 'Acceptance calendar extra');
  await inputTestId('appointment-start', '15:00');
  await inputTestId('appointment-end', '15:30');
  await clickTestId('appointment-save');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance calendar extra')`,
    'extra appointment created',
  );
  let appointmentId = await findRowId('appointment-row-', 'Acceptance calendar extra');
  add('calendar create', !!appointmentId, { appointmentId });
  await clickTestId(appointmentId);
  await waitForExpression(
    `!!document.querySelector('[data-testid="appointment-detail-edit"]')`,
    'appointment detail opened',
  );
  await clickTestId('appointment-detail-edit');
  await inputTestId('appointment-title', 'Acceptance calendar edited');
  await inputTestId('appointment-start', '16:00');
  await inputTestId('appointment-end', '16:30');
  await clickTestId('appointment-save');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance calendar edited')`,
    'appointment edit saved',
  );
  await reloadAndWait('calendar');
  await clickTestId('nav-calendar');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance calendar edited')`,
    'edited appointment persisted',
  );
  appointmentId = await findRowId('appointment-row-', 'Acceptance calendar edited');
  add('calendar edit and reload persistence', !!appointmentId, { appointmentId });
  await clickTestId(appointmentId);
  await waitForExpression(
    `!!document.querySelector('[data-testid="appointment-detail-delete"]')`,
    'edited appointment detail opened',
  );
  const detail = await evaluate(
    `document.querySelector('[data-testid="appointment-detail"]')?.innerText`,
  );
  add('calendar edited time', detail?.includes('16:00') && detail?.includes('16:30'), detail);
  await clickTestId('appointment-detail-delete');
  await clickTestId('appointment-detail-delete');
  await waitForExpression(
    `!document.body.innerText.includes('Acceptance calendar edited')`,
    'extra appointment deleted',
  );
  add('calendar delete', true, { extraRemoved: true });

  await clickTestId('nav-tasks');
  await clickTestId('task-status-all');
  await inputTestId('inline-task-entry', 'Acceptance task extra');
  await clickTestId('task-create');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance task extra')`,
    'extra task created',
  );
  let taskRowId = await findRowId('edit-task-', 'Acceptance task extra');
  add('task create', !!taskRowId, { taskRowId });
  await clickTestId(taskRowId);
  const taskId = taskRowId.slice('edit-task-'.length);
  await inputTestId(`task-edit-${taskId}`, 'Acceptance task edited');
  await inputTestId(`task-description-${taskId}`, 'Synthetic task detail');
  await inputTestId(`task-due-${taskId}`, '2020-01-02');
  await clickTestId('save-task-edit');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance task edited')`,
    'extra task edit saved',
  );
  await reloadAndWait('tasks');
  await clickTestId('nav-tasks');
  await clickTestId('task-status-all');
  await waitForExpression(
    `document.body.innerText.includes('Acceptance task edited')`,
    'edited task persisted after reload',
  );
  taskRowId = await findRowId('edit-task-', 'Acceptance task edited');
  add('task edit and reload persistence', !!taskRowId, { taskRowId });
  await clickTestId(`task-${taskId}`);
  await waitForExpression(
    `document.querySelector('[data-testid="task-${taskId}"]')?.innerText.includes('✓')`,
    'extra task completed',
  );
  await clickTestId(`task-${taskId}`);
  await waitForExpression(
    `!document.querySelector('[data-testid="task-${taskId}"]')?.innerText.includes('✓')`,
    'extra task reopened',
  );
  add('task complete and reopen', true, { taskId });
  await clickTestId(taskRowId);
  await clickTestId(`task-delete-${taskId}`);
  await clickTestId(`task-delete-${taskId}`);
  await waitForExpression(
    `!document.body.innerText.includes('Acceptance task edited')`,
    'extra task deleted',
  );
  add('task delete', true, { extraRemoved: true });

  for (const [filter, expected] of [
    ['work', true],
    ['personal', false],
    ['all', true],
  ]) {
    await clickTestId(`task-filter-${filter}`);
    const actual = await evaluate(`(() => ({
      selected: document.querySelector('[data-testid="task-filter-${filter}"]')?.getAttribute('aria-selected'),
      checked: document.querySelector('[data-testid="task-filter-${filter}"]')?.getAttribute('aria-checked'),
      html: document.querySelector('[data-testid="task-filter-${filter}"]')?.outerHTML.slice(0, 900),
      fixture: document.body.innerText.includes(${JSON.stringify(fixture.task)})
    }))()`);
    add(`task filter ${filter}`, actual.fixture === expected, actual);
  }
  for (const [status, expected] of [
    ['active', true],
    ['completed', false],
    ['all', true],
  ]) {
    await clickTestId(`task-status-${status}`);
    const visible = await evaluate(
      `document.body.innerText.includes(${JSON.stringify(fixture.task)})`,
    );
    add(`task status ${status}`, visible === expected, { visible });
  }
  await clickTestId('task-status-all');
  const taskRadioGroups = await evaluate(`(() =>
    [...document.querySelectorAll('[role="radiogroup"]')]
      .filter(group => group.querySelector('[data-testid^="task-"]'))
      .map(group => ({
        label: group.getAttribute('aria-label'),
        radios: [...group.querySelectorAll('[role="radio"]')].map(node => ({
          id: node.getAttribute('data-testid'),
          checked: node.getAttribute('aria-checked'),
          tabIndex: node.tabIndex,
          border: getComputedStyle(node).borderBottomColor,
          height: node.getBoundingClientRect().height
        }))
      }))
  )()`);
  add(
    'task radio groups and checked state',
    taskRadioGroups.length >= 3 &&
      taskRadioGroups.every(
        (group) =>
          !!group.label &&
          group.radios.filter((radio) => radio.checked === 'true').length === 1 &&
          group.radios.every(
            (radio) => radio.height >= 44 && radio.tabIndex === (radio.checked === 'true' ? 0 : -1),
          ),
      ),
    taskRadioGroups,
  );
  await evaluate(`document.querySelector('[data-testid="task-filter-all"]').focus()`);
  await pressKey('ArrowRight', 39);
  const keyboardFilter = await evaluate(`({
    focused: document.activeElement?.getAttribute('data-testid'),
    checked: document.querySelector('[data-testid="task-filter-work"]')?.getAttribute('aria-checked')
  })`);
  add(
    'task filter arrow-key selection',
    keyboardFilter.focused === 'task-filter-work' && keyboardFilter.checked === 'true',
    keyboardFilter,
  );
  await clickTestId('task-filter-all');
  try {
    const ax = await page.command('Accessibility.getFullAXTree');
    result.expanded.accessibilityTree = ax.nodes
      .filter((node) => node.role?.value === 'radio')
      .map((node) => ({
        name: node.name?.value,
        properties: node.properties?.map((property) => ({
          name: property.name,
          value: property.value?.value,
        })),
      }));
    result.expanded.semanticFindings = [];
    if (
      result.expanded.accessibilityTree.length > 0 &&
      result.expanded.accessibilityTree.every((node) =>
        node.properties?.some(
          (property) => property.name === 'checked' && String(property.value) === 'false',
        ),
      )
    ) {
      result.expanded.semanticFindings.push({
        id: 'AX-01',
        status: 'FAIL',
        detail:
          'Selected task-filter radio controls expose checked=false in the accessibility tree.',
      });
    }
  } catch (error) {
    result.expanded.accessibilityTreeError = sanitize(error);
  }

  await clickTestId('nav-notes');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-notebook"]')`,
    'notebook loaded',
  );
  await clickTestId('open-notebook');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-section"]')`,
    'section loaded',
  );
  await clickTestId('open-section');
  await waitForExpression(`!!document.querySelector('[data-testid="open-page"]')`, 'page loaded');
  await clickTestId('open-page');
  await waitForExpression(`!!document.querySelector('[data-testid="open-editor"]')`, 'page opened');
  await clickTestId('open-editor');
  await waitForExpression(`!!document.querySelector('[data-testid="note-text"]')`, 'editor opened');
  const changedNote = `${fixture.body} | Autosave acceptance`;
  await inputTestId('note-text', changedNote);
  await waitForExpression(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
    'note autosave',
  );
  await reloadAndWait('notes');
  await clickTestId('nav-notes');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-notebook"]')`,
    'notebook reloaded',
  );
  await clickTestId('open-notebook');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-section"]')`,
    'section reloaded',
  );
  await clickTestId('open-section');
  await waitForExpression(`!!document.querySelector('[data-testid="open-page"]')`, 'page reloaded');
  await clickTestId('open-page');
  await waitForExpression(
    `!!document.querySelector('[data-testid="open-editor"]')`,
    'page reopened',
  );
  await clickTestId('open-editor');
  await waitForExpression(
    `!!document.querySelector('[data-testid="note-text"]')`,
    'editor reopened',
  );
  const persistedNote = await evaluate(
    `document.querySelector('[data-testid="note-text"]')?.value`,
  );
  add('note autosave and reload persistence', persistedNote === changedNote, { persistedNote });
  await inputTestId('note-text', fixture.body);
  await waitForExpression(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
    'note restored',
  );

  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  try {
    await reloadAndWait('notes');
    await clickTestId('nav-notes');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-notebook"]')`,
      'offline notebook',
    );
    await clickTestId('open-notebook');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-section"]')`,
      'offline section',
    );
    await clickTestId('open-section');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-page"]')`,
      'offline page',
    );
    await clickTestId('open-page');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-editor"]')`,
      'offline page open',
    );
    await clickTestId('open-editor');
    await waitForExpression(
      `!!document.querySelector('[data-testid="note-text"]')`,
      'offline editor',
    );
    const offlineNote = `${fixture.body} | Offline acceptance`;
    await inputTestId('note-text', offlineNote);
    await waitForExpression(
      `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
      'offline note Saved',
    );
    await reloadAndWait('notes');
    await clickTestId('nav-notes');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-notebook"]')`,
      'offline notebook reload',
    );
    await clickTestId('open-notebook');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-section"]')`,
      'offline section reload',
    );
    await clickTestId('open-section');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-page"]')`,
      'offline page reload',
    );
    await clickTestId('open-page');
    await waitForExpression(
      `!!document.querySelector('[data-testid="open-editor"]')`,
      'offline page reopen',
    );
    await clickTestId('open-editor');
    await waitForExpression(
      `!!document.querySelector('[data-testid="note-text"]')`,
      'offline editor reopen',
    );
    const observed = await evaluate(`document.querySelector('[data-testid="note-text"]')?.value`);
    add('offline note save and reload', observed === offlineNote, { observed });
    await inputTestId('note-text', fixture.body);
    await waitForExpression(
      `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
      'offline note restored',
    );
  } finally {
    await page.command('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
  }

  for (const theme of themes) {
    for (const language of languages) {
      await setTheme(theme);
      await setLanguage(language);
      await clickTestId('nav-dashboard');
      await waitForExpression(
        `document.body.innerText.includes(${JSON.stringify(fixture.task)})`,
        `Today fixture ${theme}/${language}`,
      );
      const before = await evaluate(`(() => {
        const toggle = [...document.querySelectorAll('[role="button"]')].find(node => !node.dataset.testid && node.innerText?.trim());
        return { text: toggle?.innerText,
          taskVisible: document.body.innerText.includes(${JSON.stringify(fixture.task)}) };
      })()`);
      await evaluate(`(() => {
        const toggle = [...document.querySelectorAll('[role="button"]')].find(node => !node.dataset.testid && node.innerText?.trim());
        toggle?.click();
      })()`);
      const after = await evaluate(`(() => {
        const toggle = [...document.querySelectorAll('[role="button"]')].find(node => !node.dataset.testid && node.innerText?.trim());
        return {text: toggle?.innerText};
      })()`);
      add(
        `Today expand ${theme}/${language}`,
        before.taskVisible && !!before.text && !!after.text && before.text !== after.text,
        { before, after },
      );
      await clickTestId('nav-settings');
      const settings = await evaluate(`(() => ({
        lang: document.documentElement.lang,
        selectedLanguage: document.querySelector('[data-testid="language-${language}"]')?.getAttribute('aria-selected'),
        selectedTheme: document.querySelector('[data-testid="design-${theme}"]')?.getAttribute('aria-selected'),
        languageHtml: document.querySelector('[data-testid="language-${language}"]')?.outerHTML.slice(0, 900),
        themeHtml: document.querySelector('[data-testid="design-${theme}"]')?.outerHTML.slice(0, 900)
      }))()`);
      add(`Settings ${theme}/${language}`, settings.lang === language, settings);
      for (const width of [360, 1280]) {
        await page.command('Emulation.setDeviceMetricsOverride', {
          width,
          height: width === 360 ? 640 : 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await waitForNavigationLayout(theme, width);
        await clickTestId('nav-tasks');
        await clickTestId('task-filter-all');
        await clickTestId('task-status-active');
        const radioState = await evaluate(`(() => {
          const group = prefix => {
            const first = document.querySelector('[data-testid^="' + prefix + '-"]');
            const parent = first?.closest('[role="radiogroup"]');
            return {label:parent?.getAttribute('aria-label'),
              checked:[...parent?.querySelectorAll('[role="radio"]') ?? []]
                .filter(node => node.getAttribute('aria-checked') === 'true')
                .map(node => node.getAttribute('data-testid'))};
          };
          return {profile:group('task-filter'), status:group('task-status'),
            scrollWidth:document.documentElement.scrollWidth};
        })()`);
        add(
          `Task radio groups ${theme}/${language}/${width}`,
          !!radioState.profile.label &&
            !!radioState.status.label &&
            JSON.stringify(radioState.profile.checked) === '["task-filter-all"]' &&
            JSON.stringify(radioState.status.checked) === '["task-status-active"]' &&
            radioState.scrollWidth <= width + 1,
          radioState,
        );
        await clickTestId('task-filter-work');
        await clickTestId('task-status-completed');
        const changedRadios = await evaluate(`({
          profile:document.querySelector('[data-testid="task-filter-work"]')?.getAttribute('aria-checked'),
          status:document.querySelector('[data-testid="task-status-completed"]')?.getAttribute('aria-checked')
        })`);
        add(
          `Task pointer selection ${theme}/${language}/${width}`,
          changedRadios.profile === 'true' && changedRadios.status === 'true',
          changedRadios,
        );
        if (width === 360) {
          const tree = await page.command('Accessibility.getFullAXTree');
          const checked = tree.nodes
            .filter((node) => node.role?.value === 'radio')
            .slice(0, 6)
            .map((node) => node.properties?.find((prop) => prop.name === 'checked')?.value?.value);
          add(
            `Task accessibility tree ${theme}/${language}`,
            JSON.stringify(checked) ===
              JSON.stringify(['false', 'true', 'false', 'false', 'true', 'false']),
            checked,
          );
          await evaluate(`document.querySelector('[data-testid="task-filter-work"]').focus()`);
          await pressKey('ArrowRight', 39);
          const keyboard = await evaluate(`({
            focus:document.activeElement?.getAttribute('data-testid'),
            checked:document.querySelector('[data-testid="task-filter-personal"]')?.getAttribute('aria-checked'),
            outline:getComputedStyle(document.activeElement).outlineWidth
          })`);
          add(
            `Task keyboard selection ${theme}/${language}`,
            keyboard.focus === 'task-filter-personal' &&
              keyboard.checked === 'true' &&
              parseFloat(keyboard.outline) >= 2,
            keyboard,
          );
        }
        await clickTestId('task-filter-all');
        await clickTestId('task-status-active');
      }
      await page.command('Emulation.clearDeviceMetricsOverride');
    }
  }

  for (const theme of themes) {
    await setTheme(theme);
    await setLanguage('en');
    for (const destination of destinations) {
      await page.command('Emulation.setDeviceMetricsOverride', {
        width: 640,
        height: 400,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await clickTestId(`nav-${destination}`);
      const layout = await evaluate(`({
        width: innerWidth, height: innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        selected: document.querySelector('[data-testid="nav-${destination}"]')?.getAttribute('aria-selected')
      })`);
      add(
        `200%-effective layout ${theme}/${destination}`,
        layout.width === 640 &&
          layout.height === 400 &&
          layout.scrollWidth <= 641 &&
          layout.selected === 'true',
        layout,
      );
      if (destination === 'calendar' || destination === 'tasks')
        result.expanded.screenshots.push(
          await capture(`effective-zoom-${theme}-${destination}.png`),
        );
    }
  }
  await page.command('Emulation.clearDeviceMetricsOverride');
  await page.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const motion = await evaluate(`(() => {
    const nav = document.querySelector('[data-testid="nav-settings"]');
    const style = getComputedStyle(nav);
    return { requested: matchMedia('(prefers-reduced-motion: reduce)').matches,
      transition: style.transitionDuration, animation: style.animationDuration };
  })()`);
  const durationMs = (value) =>
    value.trim().endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000;
  add(
    'reduced motion browser emulation',
    motion.requested &&
      motion.transition.split(',').every((value) => durationMs(value) <= 0.01) &&
      motion.animation.split(',').every((value) => durationMs(value) <= 0.01),
    motion,
  );
  await page.command('Emulation.setEmulatedMedia', { features: [] });

  await page.command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const contrastTargets = {
    dashboard: 'today-calendar-link',
    calendar: 'appointment-title-label',
    notes: 'note-text',
    tasks: 'task-filter-all',
    settings: 'language-en',
  };
  for (const theme of themes) {
    await setTheme(theme);
    await setLanguage('en');
    for (const destination of destinations) {
      await clickTestId(`nav-${destination}`);
      if (destination === 'calendar') await clickTestId('new-appointment');
      if (destination === 'notes') {
        await waitForExpression(
          `!!document.querySelector('[data-testid="open-notebook"]')`,
          'contrast notebook',
        );
        await clickTestId('open-notebook');
        await waitForExpression(
          `!!document.querySelector('[data-testid="open-section"]')`,
          'contrast section',
        );
        await clickTestId('open-section');
        await waitForExpression(
          `!!document.querySelector('[data-testid="open-page"]')`,
          'contrast page',
        );
        await clickTestId('open-page');
        await waitForExpression(
          `!!document.querySelector('[data-testid="open-editor"]')`,
          'contrast page open',
        );
        await clickTestId('open-editor');
      }
      const target = contrastTargets[destination];
      const selector = destination === 'calendar' ? `#${target}` : `[data-testid="${target}"]`;
      await waitForExpression(
        `!!document.querySelector(${JSON.stringify(selector)})`,
        `contrast target ${theme}/${destination}`,
      );
      const measurement = await evaluate(`(() => {
        const container = document.querySelector(${JSON.stringify(selector)});
        const leaves = [...container.querySelectorAll('*')].filter(node =>
          node.children.length === 0 && node.innerText?.trim());
        const leaf = leaves[0] ?? container;
        const parse = (value) => {
          const parts = value.match(/[\\d.]+/g)?.map(Number) ?? [];
          return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
        };
        const blend = (below, above) => above.slice(0, 3).map((channel, index) =>
          channel * above[3] + below[index] * (1 - above[3]));
        const chain = [];
        for (let node = leaf; node; node = node.parentElement) chain.unshift(node);
        let background = [255, 255, 255];
        for (const node of chain) background = blend(background, parse(getComputedStyle(node).backgroundColor));
        const style = getComputedStyle(leaf);
        const foreground = blend(background, parse(style.color));
        const luminance = (rgb) => rgb.map(value => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
        const light = Math.max(luminance(foreground), luminance(background));
        const dark = Math.min(luminance(foreground), luminance(background));
        const ratio = (light + 0.05) / (dark + 0.05);
        const fontSize = parseFloat(style.fontSize);
        const weight = parseFloat(style.fontWeight) || (style.fontWeight === 'bold' ? 700 : 400);
        const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        return { text: leaf.innerText?.trim() || leaf.value, foreground, background, fontSize, weight,
          ratio: Math.round(ratio * 100) / 100, threshold: large ? 3 : 4.5,
          pass: ratio >= (large ? 3 : 4.5) };
      })()`);
      result.expanded.measurements.push({ theme, destination, target, ...measurement });
      if (destination === 'calendar') await clickTestId('appointment-cancel');
    }
  }

  result.expanded.germanVisual = [];
  for (const [theme, width, height, destination] of [
    ['digital-workspace', 360, 640, 'notes'],
    ['digital-workspace', 390, 844, 'calendar'],
    ['elegant-planner', 360, 640, 'notes'],
    ['elegant-planner', 390, 844, 'tasks'],
    ['modern-minimal', 390, 844, 'calendar'],
  ]) {
    await setTheme(theme);
    await setLanguage('de');
    await page.command('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await waitForExpression(
      `innerWidth === ${width} && innerHeight === ${height}`,
      `German probe viewport ${theme}`,
    );
    await waitForNavigationLayout(theme, width);
    await clickTestId(`nav-${destination}`);
    const geometry = await evaluate(`(() => {
      const box = (node) => {
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return {x:rect.x,y:rect.y,width:rect.width,height:rect.height,right:rect.right};
      };
      const nav = document.querySelector('[data-testid="nav-settings"]');
      const label = [...nav.querySelectorAll('*')].find(node =>
        node.children.length === 0 &&
        node.innerText?.replaceAll(String.fromCharCode(173), '').includes('Einstellungen'));
      const range = document.createRange();
      if (label?.firstChild) range.selectNodeContents(label.firstChild);
      const lines = [...range.getClientRects()].map(rect =>
        ({x:rect.x,y:rect.y,width:rect.width,height:rect.height,right:rect.right}));
      const labels = [...document.querySelectorAll('[data-testid^="nav-"]')].map(tab => {
        const text = [...tab.querySelectorAll('*')].find(node =>
          node.children.length === 0 &&
          node.innerText?.trim().replaceAll(String.fromCharCode(173), '') === tab.getAttribute('aria-label'));
        const textRange = document.createRange();
        if (text?.firstChild) textRange.selectNodeContents(text.firstChild);
        return {name:tab.getAttribute('aria-label'), lines:textRange.getClientRects().length,
          discretionaryBreak:!!text?.textContent?.includes(String.fromCharCode(173))};
      });
      const header = document.querySelector('[data-testid="calendar-weekday-header"]');
      const weekdays = [...header?.children ?? []].map(node => ({text:node.innerText,box:box(node)}));
      return {nav:box(nav),label:box(label),lines,labels,
        settingsSoftHyphen:!!label?.textContent?.includes(String.fromCharCode(173)),
        wordBreak:label ? getComputedStyle(label).wordBreak : null,
        overflowWrap:label ? getComputedStyle(label).overflowWrap : null,
        weekdays};
    })()`);
    result.expanded.germanVisual.push({
      theme,
      width,
      height,
      destination,
      geometry,
      screenshot: await capture(`german-probe-${theme}-${width}-${destination}.png`),
    });
    if (theme !== 'modern-minimal')
      add(
        `German Settings phone navigation ${theme}/${width}`,
        (geometry.lines.length === 1 ||
          (geometry.lines.length === 2 && geometry.settingsSoftHyphen)) &&
          geometry.labels.every(
            (row) =>
              row.lines === 1 ||
              (row.name === 'Einstellungen' && row.lines === 2 && row.discretionaryBreak),
          ) &&
          geometry.nav?.width >= 90 &&
          geometry.label?.right <= geometry.nav?.right + 1 &&
          geometry.nav?.height >= 44,
        geometry,
      );
  }

  await setTheme('modern-minimal');
  await setLanguage('en');
  await verifyFixture('after expanded objective acceptance');
  result.expanded.status =
    result.expanded.measurements.every((row) => row.pass) &&
    result.expanded.semanticFindings?.length === 0
      ? 'AUTOMATED PASS'
      : 'ISSUES_RECORDED';
}

try {
  stage = 'A.chrome-process';
  assert(fs.existsSync(chromePath), 'Chrome executable not found');
  assert(result.buildIdentity, 'Production Web export lacks a shell build identity');
  fs.mkdirSync(screenshots, { recursive: true });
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
    ...(visibleChrome ? [] : ['--headless=new']),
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
  record(stage, { pid: result.chrome.rootPid, version: result.chrome.fileVersion });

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
    'CDP endpoint does not match disposable profile port file',
  );
  record(stage, { port, endpointFromProfile: true });

  stage = 'C.cdp-connect';
  browser = new CdpConnection(endpointVersion.webSocketDebuggerUrl, 'browser');
  await browser.open();
  result.cdp.connected = true;
  result.chrome.cdpVersion = (await browser.command('Browser.getVersion')).product;
  const commandLine = await browser.command('Browser.getBrowserCommandLine');
  result.cdp.owned = commandLine.arguments.some(
    (arg) => arg.toLowerCase() === `--user-data-dir=${profile}`.toLowerCase(),
  );
  assert(result.cdp.owned, 'CDP browser does not report intended disposable profile');
  record(stage, { product: result.chrome.cdpVersion, profileVerified: true });

  stage = 'D.blank-navigation';
  const targetResponse = await fetchBounded(`${cdpBase}/json/new?about:blank`, { method: 'PUT' });
  assert(targetResponse.ok, `Blank target HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  page = new CdpConnection(target.webSocketDebuggerUrl, 'page');
  await page.open();
  for (const method of [
    'Page.enable',
    'Runtime.enable',
    'Log.enable',
    'Network.enable',
    'Inspector.enable',
  ])
    await page.command(method);
  const blank = await page.command('Page.navigate', { url: 'about:blank' });
  assert(!blank.errorText, `Blank navigation: ${blank.errorText}`);
  await waitForExpression(`location.href === 'about:blank'`, 'blank document', 5000);
  record(stage, { url: 'about:blank' });

  stage = 'E.local-origin';
  const serverPort = 47474;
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
  const html = await localResponse.text();
  assert(html.includes('id="root"'), 'Local export lacks app root');
  result.origin = base;
  record(stage, { url: base, status: localResponse.status, buildIdentity: result.buildIdentity });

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
  record(stage, { url: base });

  stage = 'G.app-initialization';
  await waitForExpression(
    `!!document.querySelector('[data-testid="nav-dashboard"]')`,
    'active app nav',
    15000,
  );
  record(stage, { ready: true });
  if (targeted16 || expandedAcceptance) {
    const freshLanguage = await evaluate('document.documentElement.lang');
    const freshSettings = await evaluate(
      `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label')`,
    );
    assert(
      freshLanguage === 'en' && freshSettings === 'Settings',
      'Fresh profile startup language mismatch',
    );
    result.targeted.startup.push({
      language: 'en',
      action: 'fresh profile',
      documentLanguage: freshLanguage,
      status: 'PASS',
    });
  }

  stage = 'synthetic-baseline';
  await createFixture();
  record(stage, {
    counts: result.content.verifications[0].counts,
    observedFingerprint: result.content.verifications[0].fingerprint,
  });

  if (expandedAcceptance) {
    result.cells = [];
    result.plan = {};
    stage = 'expanded-acceptance';
    await runExpandedAcceptance();
    result.status = result.expanded.status;
  } else if (targeted16) {
    result.cells = [];
    result.plan = {};
    stage = 'targeted-7a1';
    await runTargeted7a1();
    stage = 'synthetic-final';
    await verifyFixture('after targeted remediation probes');
    result.status = result.targeted.status;
  } else if (focused15) {
    result.cells = [];
    result.plan = {};
    stage = 'focused-paper';
    await runFocusedPaper();
    if (!paperOnly15) {
      stage = 'focused-navigation';
      await runFocusedNavigation();
    }
    stage = 'focused-offline';
    await runFocusedOffline();
    stage = 'synthetic-final';
    await verifyFixture('after 7A15 focused regression');
    result.focused.status =
      result.focused.paper.pass &&
      result.focused.offline.status === 'PASS' &&
      (paperOnly15 || (result.focused.navigation.pass && result.focused.directRoutes.pass))
        ? 'AUTOMATED_PASS_HUMAN_REVIEW_PENDING'
        : 'ISSUES_RECORDED';
    result.status = result.focused.status;
  } else if (formalRetest15) {
    stage = 'formal-retest';
    const retestIds = [
      'modern-minimal/en/1280x800/dashboard',
      'modern-minimal/en/1280x800/notes',
      'modern-minimal/en/390x844/notes',
    ];
    await runGroup('formal-retest', retestIds);
    result.plan = { formalRetest: retestIds };
    stage = 'synthetic-final';
    await verifyFixture('after 7A15 formal retest');
    result.status = retestIds.some((id) => ['FAIL', 'BLOCKED'].includes(findCell(id).status))
      ? 'ISSUES_RECORDED'
      : 'AUTOMATION_COMPLETE_HUMAN_REVIEW_PENDING';
  } else {
    stage = 'A.pilot';
    const pilotStable = await runGroup('pilot', result.plan.pilot);
    if (pilotStable) {
      stage = 'B.mandatory';
      const mandatoryStable = await runGroup('mandatory', result.plan.mandatory);
      if (mandatoryStable) {
        stage = 'C.spot-checks';
        const spotsStable = await runGroup('spot', result.plan.spotChecks);
        if (spotsStable) {
          stage = 'owner-finding-probe';
          const gridFinding = await probeOwnerFindings();
          record(stage, { grid: gridFinding.grid, status: gridFinding.status });
          if (result.defects.length === 0) {
            stage = 'D.supplementary';
            await runGroup('supplementary', result.plan.supplementary);
          } else {
            result.stageResults.push({
              stage: 'supplementary',
              status: 'NOT_RUN',
              reason: 'Confirmed visual Notes editor defect; Stage D conditional gate not met',
            });
          }
        }
      }
    }
    stage = 'synthetic-final';
    await verifyFixture('after matrix execution');
    result.status =
      result.defects.length > 0 ||
      result.cells.some((cell) => cell.status === 'FAIL' || cell.status === 'BLOCKED')
        ? 'ISSUES_RECORDED'
        : 'AUTOMATION_COMPLETE_HUMAN_REVIEW_PENDING';
  }
  record(stage, {
    counts: result.content.verifications.at(-1).counts,
    observedFingerprint: result.content.verifications.at(-1).fingerprint,
  });
} catch (error) {
  result.failingStage = stage;
  result.error = sanitize(error?.stack ?? error);
  result.status =
    stage === 'A.chrome-process' ||
    stage.startsWith('B.cdp') ||
    stage.startsWith('C.cdp') ||
    stage.startsWith('D.blank') ||
    stage.startsWith('E.local') ||
    stage.startsWith('F.planora') ||
    stage.startsWith('G.app')
      ? 'BLOCKED'
      : 'STOPPED';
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
    path.basename(resolvedProfile).startsWith('planora-phase7a14-')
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
    focused15
      ? `${result.status}: ${result.focused.paper?.rows.length ?? 0} paper checks, ${result.focused.navigation?.sequences ?? 0} focus sequences; ${output}\n`
      : `${result.status}: ${result.cells.filter((cell) => cell.status !== 'UNTESTED').length} unique cells; ${output}\n`,
  );
  if (result.status === 'BLOCKED' || result.status === 'STOPPED') process.exitCode = 1;
}
