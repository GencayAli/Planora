// Installed Web acceptance with a disposable profile and synthetic UI records only.
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const output = path.join(root, 'verification/phase7a/browser-results.json');
const screenshots = path.join(root, 'verification/phase7a/screenshots');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'planora-phase7a-ui-'));
const webPort = 47472;
const cdpPort = 9447;
const base = `http://127.0.0.1:${webPort}`;
const cdpBase = `http://127.0.0.1:${cdpPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stderr.on('data', (data) => {
  serverLog += String(data).slice(0, 1000);
});
let chrome;
let socket;
let page;
const result = {
  phase: '7A',
  startedAt: new Date().toISOString(),
  profile: 'disposable',
  combinations: [],
  screenshots: [],
  checks: {},
  errors: [],
};

function assert(value, message) {
  if (!value) throw new Error(message);
}
async function waitHttp(url, attempts = 30) {
  for (let index = 0; index < attempts; index++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      /* startup */
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
}
async function connect(url) {
  socket = new WebSocket(url);
  await Promise.race([
    new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    }),
    pause(8000).then(() => {
      throw new Error('CDP WebSocket connection timed out');
    }),
  ]);
  let nextId = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (!pending.has(message.id)) return;
    const [resolve, reject, timer] = pending.get(message.id);
    clearTimeout(timer);
    pending.delete(message.id);
    if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
    else resolve(message);
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP command timed out: ${method}`));
        }, 8000);
        pending.set(id, [resolve, reject, timer]);
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function evaluate(expression) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.result.exceptionDetails)
    throw new Error(`Browser expression failed: ${expression.slice(0, 100)}`);
  return reply.result.result.value;
}
async function until(expression, label, attempts = 120) {
  for (let index = 0; index < attempts; index++) {
    const value = await evaluate(expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function launch() {
  process.stdout.write('Launching disposable Chrome...\n');
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      'about:blank',
    ],
    { cwd: root, windowsHide: true, stdio: 'ignore' },
  );
  await waitHttp(`${cdpBase}/json/version`, 15);
  process.stdout.write('CDP ready.\n');
  const target = await (
    await fetch(`${cdpBase}/json/new?about:blank`, {
      method: 'PUT',
      signal: AbortSignal.timeout(8000),
    })
  ).json();
  page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Network.enable');
  await page.command('Page.navigate', { url: base });
  await until(`!!document.querySelector('[data-testid="nav-settings"]')`, 'active app');
}
async function closeChrome() {
  socket?.close();
  socket = undefined;
  if (chrome?.exitCode === null) {
    chrome.kill();
    await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), pause(3000)]);
  }
  chrome = undefined;
  await pause(500);
}
async function click(id) {
  assert(
    await evaluate(
      `(() => { const node=document.querySelector('[data-testid=${JSON.stringify(id)}]'); if(!node) return false; node.click(); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function input(id, value) {
  assert(
    await evaluate(
      `(() => { const node=document.querySelector('[data-testid=${JSON.stringify(id)}]'); if(!node) return false; const proto=node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)}); node.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
    ),
    `Missing input ${id}`,
  );
}
async function selectLanguage(language) {
  await click('nav-settings');
  await until(
    `!!document.querySelector('[data-testid="language-${language}"]')`,
    `language ${language}`,
  );
  await click(`language-${language}`);
  await until(
    `document.querySelector('[data-testid="language-${language}"]')?.getAttribute('aria-checked')==='true' || document.querySelector('[data-testid="language-${language}"]')?.getAttribute('aria-selected')==='true'`,
    `selected language ${language}`,
  );
}
async function selectTheme(theme) {
  await click('nav-settings');
  await click(`design-${theme}`);
  await until(
    `document.querySelector('[data-testid="design-${theme}"]')?.getAttribute('aria-checked')==='true' || document.querySelector('[data-testid="design-${theme}"]')?.getAttribute('aria-selected')==='true'`,
    `selected theme ${theme}`,
  );
}
async function viewport(width, height) {
  await page.command('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await pause(80);
}
async function capture(name) {
  fs.mkdirSync(screenshots, { recursive: true });
  const reply = await page.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const relative = `screenshots/${name}.png`;
  fs.writeFileSync(
    path.join(root, 'verification/phase7a', relative),
    Buffer.from(reply.result.data, 'base64'),
  );
  result.screenshots.push(relative);
}
const themes = ['modern-minimal', 'elegant-planner', 'digital-workspace'];
const languages = { en: 'Settings', de: 'Einstellungen', tr: 'Ayarlar' };
const screens = ['dashboard', 'calendar', 'notes', 'tasks', 'settings'];
const sizes = [
  [360, 640],
  [390, 844],
  [768, 1024],
  [1280, 800],
  [1920, 1080],
];
try {
  process.stdout.write(`Waiting for local export at ${base}...\n`);
  await waitHttp(base);
  process.stdout.write('Local export ready.\n');
  await launch();
  for (const theme of themes) {
    process.stdout.write(`Theme ${theme}\n`);
    await selectTheme(theme);
    for (const language of Object.keys(languages)) {
      process.stdout.write(`  Language ${language}\n`);
      await selectLanguage(language);
      const navLabel = await evaluate(
        `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label')`,
      );
      assert(
        navLabel === languages[language],
        `${theme}/${language}: navigation label ${navLabel}`,
      );
      for (const [width, height] of sizes) {
        await viewport(width, height);
        for (const screen of screens) {
          await click(`nav-${screen}`);
          await until(
            `document.querySelector('[data-testid="nav-${screen}"]')?.getAttribute('aria-selected')==='true'`,
            `${theme}/${language}/${screen} selection`,
          );
          const measurement = await evaluate(`(() => ({
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            navVisible: (() => { const r=document.querySelector('[data-testid="nav-${screen}"]').getBoundingClientRect(); return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth+1; })(),
            heading: !!document.querySelector('[data-testid="calendar-page-heading"]'),
            languageChoices: !!document.querySelector('[data-testid="language-tr"]')
          }))()`);
          const row = { theme, language, width, height, screen, ...measurement };
          result.combinations.push(row);
          if (
            measurement.scrollWidth > width + 1 ||
            measurement.bodyWidth > width + 1 ||
            !measurement.navVisible
          )
            result.errors.push({ kind: 'layout', ...row });
          if (screen === 'calendar' && !measurement.heading)
            result.errors.push({ kind: 'calendar-heading', ...row });
          if (screen === 'settings' && !measurement.languageChoices)
            result.errors.push({ kind: 'language-control', ...row });
        }
        if (language === 'tr') {
          await click('nav-settings');
          await capture(`${theme}-${width}x${height}-tr-settings`);
        }
      }
    }
  }
  await viewport(390, 844);
  await selectTheme('modern-minimal');
  await selectLanguage('en');
  await click('nav-tasks');
  await until(`!!document.querySelector('[data-testid="inline-task-entry"]')`, 'task input');
  await input('inline-task-entry', 'Calendar');
  await click('task-create');
  await until(`document.body.innerText.includes('Calendar')`, 'synthetic task');
  await selectLanguage('de');
  await click('nav-tasks');
  result.checks.userContentAfterLanguageSwitch = await evaluate(
    `document.body.innerText.includes('Calendar') && document.querySelector('[data-testid="nav-calendar"]')?.getAttribute('aria-label')==='Kalender'`,
  );
  await selectTheme('digital-workspace');
  await click('nav-tasks');
  result.checks.userContentAfterThemeSwitch = await evaluate(
    `document.body.innerText.includes('Calendar')`,
  );
  await click('nav-settings');
  await page.command('Page.reload', { ignoreCache: true });
  await until(
    `document.querySelector('[data-testid="language-de"]')?.getAttribute('aria-checked')==='true' || document.querySelector('[data-testid="language-de"]')?.getAttribute('aria-selected')==='true'`,
    'language after reload',
  );
  result.checks.reload = true;
  const focus = await evaluate(
    `(() => { document.querySelector('[data-testid="language-en"]').focus(); return document.activeElement?.getAttribute('data-testid'); })()`,
  );
  result.checks.focusableLanguage = focus === 'language-en';
  result.checks.focusOutline = await evaluate(
    `getComputedStyle(document.querySelector('[data-testid="language-en"]')).outlineStyle`,
  );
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
  result.checks.tabFromEnglish = await evaluate(
    `document.activeElement?.getAttribute('data-testid')`,
  );
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await click('language-tr');
  await until(
    `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label')==='Ayarlar'`,
    'offline language switch',
  );
  result.checks.offlineSwitch = true;
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await closeChrome();
  await launch();
  await click('nav-settings');
  await until(
    `document.querySelector('[data-testid="nav-settings"]')?.getAttribute('aria-label')==='Ayarlar'`,
    'language after browser restart',
  );
  result.checks.restart = true;
  result.checks.all =
    result.combinations.length ===
      themes.length * Object.keys(languages).length * sizes.length * screens.length &&
    result.errors.length === 0 &&
    result.checks.userContentAfterLanguageSwitch &&
    result.checks.userContentAfterThemeSwitch &&
    result.checks.reload &&
    result.checks.offlineSwitch &&
    result.checks.restart;
} catch (error) {
  result.errors.push({
    kind: 'exception',
    message: String(error),
    serverLog: serverLog.slice(0, 1000),
  });
} finally {
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  await closeChrome();
  server.kill();
  const tempRoot = path.resolve(os.tmpdir()) + path.sep;
  if (path.resolve(profile).startsWith(tempRoot)) {
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      /* Windows may retain a short-lived Chrome handle. */
    }
  }
}
process.stdout.write(
  `${result.checks.all ? 'PASS' : 'FAIL'}: ${result.combinations.length} combinations, ${result.errors.length} errors; ${output}\n`,
);
if (!result.checks.all) process.exitCode = 1;
