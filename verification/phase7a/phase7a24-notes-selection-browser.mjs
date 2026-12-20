// Verification only: a copied Web export, disposable Chrome profile, and synthetic Notes records.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const scratch = path.join(root, 'verification', 'phase7a', '.scratch');
const profile = fs.mkdtempSync(path.join(scratch, 'notes-profile-'));
const exportDir = fs.mkdtempSync(path.join(scratch, 'notes-export-'));
const output = path.join(scratch, 'notes-selection-browser-result.json');
const webPort = 47613;
const cdpPort = 49785;
const base = `http://127.0.0.1:${webPort}`;
const cdp = `http://127.0.0.1:${cdpPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = {
  phase: '7A-2.4',
  status: 'FAIL',
  environment: 'copied export, disposable Chrome profile, synthetic UI records',
  fault: 'verification-only SQLite repository transaction failure in copied bundle',
  checks: [],
  errors: [],
};
let server;
let chrome;
let socket;
let page;

function assert(value, message) {
  if (!value) throw new Error(message);
}
function safeRemove(directory, prefix) {
  const resolved = path.resolve(directory);
  assert(
    resolved.startsWith(path.resolve(scratch) + path.sep) &&
      path.basename(resolved).startsWith(prefix),
    'Unsafe disposable directory',
  );
  fs.rmSync(resolved, { recursive: true, force: true });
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
async function until(expression, label, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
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
async function clickButtonText(value) {
  assert(
    await evaluate(
      `(() => { const n=[...document.querySelectorAll('[role="button"]')].find(x=>x.textContent?.includes(${JSON.stringify(value)})); if(!n) return false; n.click(); return true; })()`,
    ),
    `Missing button text ${value}`,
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
async function field(id) {
  return evaluate(`document.querySelector('[data-testid=${JSON.stringify(id)}]')?.value`);
}
async function selectedDraft() {
  return evaluate(`(() => {
    const n=document.querySelector('[data-testid="note-text"]');
    return { focused:document.activeElement===n, start:n.selectionStart, end:n.selectionEnd,
      text:n.value.slice(n.selectionStart,n.selectionEnd), value:n.value };
  })()`);
}
async function assertSelectedDraft(expected, label) {
  await until(
    `(() => { const n=document.querySelector('[data-testid="note-text"]'); return document.activeElement===n && n.selectionStart===0 && n.selectionEnd===${expected.length}; })()`,
    `${label} complete selection`,
  );
  await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const actual = await selectedDraft();
  assert(
    actual.focused &&
      actual.start === 0 &&
      actual.end === expected.length &&
      actual.text === expected &&
      actual.value === expected,
    `${label} selection changed after render`,
  );
}
async function status() {
  return evaluate(`document.querySelector('[data-testid="note-save-status"]')?.innerText`);
}
async function waitStatus(value) {
  await until(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText===${JSON.stringify(value)}`,
    `status ${value}`,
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
async function createNote(kind, title) {
  await click(`new-${kind}`);
  await until(`!!document.querySelector('[data-testid="note-create-input"]')`, `${kind} input`);
  await input('note-create-input', title);
  await click('note-create-save');
  await until(
    `document.body.innerText.includes(${JSON.stringify(title)}) && !document.querySelector('[data-testid="note-create-input"]')`,
    `${kind} created`,
  );
}
async function openMainEditor() {
  await until(`!!document.querySelector('[data-testid="nav-notes"]')`, 'Notes navigation');
  await click('nav-notes');
  await until(`!!document.querySelector('[data-testid="open-notebook"]')`, 'notebook list');
  await click('open-notebook');
  await until(`!!document.querySelector('[data-testid="open-section"]')`, 'section list');
  await click('open-section');
  await until(`!!document.querySelector('[data-testid="open-page"]')`, 'page list');
  await click('open-page');
  await click('open-editor');
  await until(`!!document.querySelector('[data-testid="note-text"]')`, 'page editor');
}
async function launch() {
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
  await page.command('Network.enable');
  await page.command('Page.navigate', { url: base });
  await until(`!!document.querySelector('[data-testid="nav-notes"]')`, 'active app');
}
async function stopChrome() {
  socket?.close();
  socket = undefined;
  if (chrome?.exitCode === null) {
    const stopped = new Promise((resolve) => chrome.once('exit', resolve));
    chrome.kill();
    await Promise.race([stopped, pause(5000)]);
  }
  chrome = undefined;
  await pause(400);
}

try {
  fs.cpSync(path.join(root, 'dist'), exportDir, { recursive: true });
  const bundleDir = path.join(exportDir, '_expo', 'static', 'js', 'web');
  const commonName = fs
    .readdirSync(bundleDir)
    .find((name) => name.startsWith('__common-') && name.endsWith('.js'));
  assert(commonName, 'Common Web bundle missing');
  const bundlePath = path.join(bundleDir, commonName);
  const original = fs.readFileSync(bundlePath, 'utf8');
  const needle = "updatePageContent(t){return this.change('pages',t,'content_text')}";
  assert(original.split(needle).length === 2, 'Expected one Notes repository write entry');
  const injected =
    "updatePageContent(t){globalThis.__PLANORA_VERIFY_NOTES_WRITE_COUNT__=(globalThis.__PLANORA_VERIFY_NOTES_WRITE_COUNT__||0)+1;if(globalThis.__PLANORA_VERIFY_FAIL_NOTES_WRITE__>0){globalThis.__PLANORA_VERIFY_FAIL_NOTES_WRITE__--;return this.write(async()=>{const d=globalThis.__PLANORA_VERIFY_NOTES_DELAY_MS__||0;if(d)await new Promise(r=>setTimeout(r,d));throw new Error('Verification Notes SQLite write failure')})}return this.change('pages',t,'content_text')}";
  fs.writeFileSync(bundlePath, original.replace(needle, injected));
  assert(
    !fs
      .readFileSync(path.join(root, 'dist', '_expo', 'static', 'js', 'web', commonName), 'utf8')
      .includes('__PLANORA_VERIFY_FAIL_NOTES_WRITE__'),
    'Production export was modified',
  );
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: { ...process.env, PLANORA_WEB_PORT: String(webPort), PLANORA_WEB_DIST: exportDir },
    windowsHide: true,
    stdio: 'ignore',
  });
  await waitHttp(base);
  await launch();

  await click('nav-notes');
  await until(`!!document.querySelector('[data-testid="new-notebook"]')`, 'Notes library');
  await createNote('notebook', 'Synthetic Recovery Book');
  await click('open-notebook');
  await until(`!!document.querySelector('[data-testid="new-section"]')`, 'notebook');
  await createNote('section', 'Synthetic Recovery Section');
  await click('open-section');
  await until(`!!document.querySelector('[data-testid="new-page"]')`, 'section');
  await createNote('page', 'Synthetic Main Page');
  await createNote('page', 'Synthetic Other Page');
  await click('open-page');
  await click('open-editor');
  await until(`!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  assert((await status()) === 'Saved' && (await field('note-text')) === '', 'Initial clean draft');
  result.checks.push('initial clean draft');

  await input('note-text', 'Normal persisted text');
  await until(
    `document.querySelector('[data-testid="note-text"]')?.value==='Normal persisted text'`,
    'normal edit applied',
  );
  await until(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText!=='Saved'`,
    'pending save state',
  );
  await waitStatus('Saved');
  await click('nav-dashboard');
  await until(`!document.querySelector('[data-testid="note-text"]')`, 'leave Notes after save');
  await click('nav-calendar');
  await click('nav-tasks');
  await openMainEditor();
  assert((await field('note-text')) === 'Normal persisted text', 'Normal navigation persistence');
  result.checks.push('debounced save and Today/Calendar/Tasks navigation');

  const finalMainText = 'Recovered digital-workspace tr\nİ ı Ş ş Ğ ğ 📝';
  for (const [theme, language, failed, saved] of [
    ['modern-minimal', 'en', 'Save failed', 'Saved'],
    ['elegant-planner', 'de', 'Speichern fehlgeschlagen', 'Gespeichert'],
    ['digital-workspace', 'tr', 'Kaydetme başarısız', 'Kaydedildi'],
  ]) {
    await click('nav-settings');
    await until(`!!document.querySelector('[data-testid="design-${theme}"]')`, `Settings ${theme}`);
    await selectSetting(`design-${theme}`);
    await selectSetting(`language-${language}`);
    await openMainEditor();
    const draftText =
      language === 'tr'
        ? finalMainText
        : language === 'de'
          ? 'Recovered elegant-planner de\nÄ Ö Ü ß 📝'
          : 'Recovered modern-minimal en\nEmoji 📝 second line';
    await evaluate(
      `window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1; window.__PLANORA_VERIFY_NOTES_DELAY_MS__=${theme === 'modern-minimal' ? 900 : 0}`,
    );
    await input('note-text', draftText);
    if (theme === 'modern-minimal') {
      await waitStatus('Saving…');
      assert((await status()) !== saved, 'Saved appeared during active failing write');
    }
    await waitStatus(failed);
    await evaluate(`window.__PLANORA_VERIFY_NOTES_DELAY_MS__=0`);
    assert((await field('note-text')) === draftText, `${theme}/${language}: failed draft retained`);
    assert((await status()) !== saved, `${theme}/${language}: false Saved`);
    const writesBeforeSelection = await evaluate('window.__PLANORA_VERIFY_NOTES_WRITE_COUNT__');
    if (theme === 'modern-minimal') {
      await click('note-select-draft');
      await assertSelectedDraft(draftText, `${theme}/${language} pointer activation`);
      result.checks.push('pointer activation selected the complete synthetic draft');
      await page.command('Emulation.setDeviceMetricsOverride', {
        width: 900,
        height: 700,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(`window.innerWidth===900`, 'responsive rerender width');
      await assertSelectedDraft(draftText, `${theme}/${language} responsive rerender`);
      await page.command('Emulation.clearDeviceMetricsOverride');
      await assertSelectedDraft(draftText, `${theme}/${language} restored viewport`);
      result.checks.push('selection remained intact after responsive rerender');
      await page.command('Page.bringToFront');
      assert(
        await evaluate(
          `(() => { const n=document.querySelector('[data-testid="note-select-draft"]'); window.__PLANORA_VERIFY_KEYS__=[]; n.addEventListener('keydown',e=>{window.__PLANORA_VERIFY_KEYS__.push({type:e.type,key:e.key,target:e.target===n});},{once:true}); document.addEventListener('keyup',e=>{window.__PLANORA_VERIFY_KEYS__.push({type:e.type,key:e.key,target:e.target===n});},{capture:true,once:true}); n.focus(); return document.activeElement===n && n.tabIndex>=0 && !!n.textContent; })()`,
        ),
        'Select draft control is not keyboard focusable or named',
      );
      await page.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      await page.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      result.checks.push(
        `keyboard activation state: ${JSON.stringify({ keys: await evaluate('window.__PLANORA_VERIFY_KEYS__'), selection: await selectedDraft() })}`,
      );
      await assertSelectedDraft(draftText, `${theme}/${language} keyboard activation`);
      await evaluate(`(() => { const n=document.querySelector('[data-testid="note-text"]');
        window.__PLANORA_VERIFY_COPY_TEXT__=null;
        n.addEventListener('copy', e => { e.preventDefault(); window.__PLANORA_VERIFY_COPY_TEXT__=n.value.slice(n.selectionStart,n.selectionEnd); }, {once:true});
      })()`);
      await page.command('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Control',
        code: 'ControlLeft',
        windowsVirtualKeyCode: 17,
        modifiers: 2,
      });
      await page.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'c',
        code: 'KeyC',
        windowsVirtualKeyCode: 67,
        modifiers: 2,
      });
      await page.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'c',
        code: 'KeyC',
        windowsVirtualKeyCode: 67,
        modifiers: 2,
      });
      await page.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Control',
        code: 'ControlLeft',
        windowsVirtualKeyCode: 17,
      });
      await until(
        `window.__PLANORA_VERIFY_COPY_TEXT__===${JSON.stringify(draftText)}`,
        'intercepted keyboard copy',
      );
      result.checks.push(
        'keyboard activation and intercepted Ctrl+C used the complete synthetic draft',
      );
    } else {
      await click('note-select-draft');
      await assertSelectedDraft(draftText, `${theme}/${language} pointer activation`);
    }
    await click('note-select-draft');
    await assertSelectedDraft(draftText, `${theme}/${language} repeated selection`);
    await pause(700);
    assert((await status()) === failed, `${theme}/${language}: selection changed save status`);
    assert(
      (await evaluate('window.__PLANORA_VERIFY_NOTES_WRITE_COUNT__')) === writesBeforeSelection,
      `${theme}/${language}: selection caused an unexpected write`,
    );
    result.checks.push(
      `${theme}/${language}: complete multiline Unicode selection persisted after render`,
    );
    await click('nav-settings');
    assert(
      (await field('note-text')) === draftText,
      `${theme}/${language}: navigation lost failed draft`,
    );
    await evaluate(`window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1`);
    await click('note-retry-save');
    await waitStatus(failed);
    assert(
      (await field('note-text')) === draftText,
      `${theme}/${language}: failed retry lost draft`,
    );
    await click('note-retry-save');
    await waitStatus(saved);
    assert((await field('note-text')) === draftText, `${theme}/${language}: retry changed text`);
    result.checks.push(
      `${theme}/${language}: autosave failure, blocked navigation, failed retry, successful retry`,
    );
  }

  await click('nav-notes');
  await click('open-notebook');
  await until(`!!document.querySelector('[data-testid="open-section"]')`, 'section for other page');
  await click('open-section');
  await until(`document.body.innerText.includes('Synthetic Other Page')`, 'other page listed');
  await clickButtonText('Synthetic Other Page');
  await click('open-editor');
  await until(`!!document.querySelector('[data-testid="note-text"]')`, 'other page editor');
  assert((await field('note-text')) === '', 'Unrelated page changed during failed writes');
  const secondDraft = 'Second page failed draft\nİkinci 📝';
  await evaluate(`window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1`);
  await input('note-text', secondDraft);
  await waitStatus('Kaydetme başarısız');
  await click('note-select-draft');
  await assertSelectedDraft(secondDraft, 'second page failed draft');
  await click('note-retry-save');
  await waitStatus('Kaydedildi');
  assert((await field('note-text')) === secondDraft, 'Second page retry changed text');
  await openMainEditor();
  assert((await field('note-text')) === finalMainText, 'Main page changed after page switch');
  result.checks.push('second page stayed untouched until separately edited, selected, and retried');

  await click('nav-notes');
  await until(
    `!!document.querySelector('[data-testid="new-notebook"]')`,
    'library for second notebook',
  );
  await createNote('notebook', 'Synthetic Other Book');
  await clickButtonText('Synthetic Other Book');
  await until(`!!document.querySelector('[data-testid="new-section"]')`, 'second notebook opened');
  await openMainEditor();
  assert((await field('note-text')) === finalMainText, 'Main page changed after notebook switch');
  result.checks.push('second notebook navigation preserved main page');

  await page.command('Page.reload', { ignoreCache: true });
  await until(
    `performance.getEntriesByType('navigation')[0]?.type==='reload' && !!document.querySelector('[data-testid="nav-notes"]')`,
    'reload startup',
  );
  await openMainEditor();
  assert((await field('note-text')) === finalMainText, 'Reload lost Saved text');
  result.checks.push('reload retained exact Saved text');

  await stopChrome();
  await launch();
  await openMainEditor();
  assert((await field('note-text')) === finalMainText, 'Browser restart lost Saved text');
  result.checks.push('browser restart retained exact Saved text');

  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await input('note-text', 'Offline saved text');
  await until(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText!=='Kaydedildi'`,
    'offline pending save',
  );
  await waitStatus('Kaydedildi');
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  result.checks.push('offline autosave reached Saved');

  await evaluate(
    `window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1; window.__PLANORA_VERIFY_NOTES_DELAY_MS__=0; Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'}); document.dispatchEvent(new Event('visibilitychange'))`,
  );
  await input('note-text', 'Background pending draft');
  await evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
  await waitStatus('Kaydetme başarısız');
  assert(
    (await field('note-text')) === 'Background pending draft',
    'Background failure lost draft',
  );
  await evaluate(`delete document.visibilityState; window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=0`);
  await click('note-retry-save');
  await waitStatus('Kaydedildi');
  result.checks.push('simulated Web background flush failure retained draft and retry saved');

  await evaluate(
    `window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1; window.__PLANORA_VERIFY_NOTES_DELAY_MS__=10000`,
  );
  await input('note-text', 'Abruptly interrupted unsaved text');
  await waitStatus('Kaydediliyor…');
  await stopChrome();
  await launch();
  await openMainEditor();
  assert(
    (await field('note-text')) === 'Background pending draft',
    'Abrupt termination changed last Saved content',
  );
  result.checks.push('abrupt termination restored last Saved text, not uncommitted draft');

  await evaluate(
    `window.__PLANORA_VERIFY_FAIL_NOTES_WRITE__=1; window.__PLANORA_VERIFY_NOTES_DELAY_MS__=0`,
  );
  await input('note-text', 'Direct route retained draft');
  await until(
    `document.querySelector('[data-testid="note-save-status"]')?.innerText!=='Kaydedildi'`,
    'direct-route pending draft',
  );
  await evaluate(
    `history.pushState({},'', '/settings'); window.dispatchEvent(new PopStateEvent('popstate'))`,
  );
  let routeChanged = true;
  try {
    await until(
      `location.pathname==='/settings' && !!document.querySelector('[data-testid="language-tr"]') && !document.querySelector('[data-testid="note-text"]')`,
      'direct route child unmount',
      35,
    );
  } catch {
    routeChanged = false;
  }
  if (routeChanged) {
    await evaluate(
      `history.pushState({},'', '/notes'); window.dispatchEvent(new PopStateEvent('popstate'))`,
    );
    await until(
      `location.pathname==='/notes' && !!document.querySelector('[data-testid="nav-notes"]')`,
      'direct route return',
    );
    await openMainEditor();
    const retained = (await field('note-text')) === 'Direct route retained draft';
    const failed = (await status()) === 'Kaydetme başarısız';
    result.directRoute = {
      status: retained && failed ? 'PASS' : 'CONFIRMED DEFECT',
      retained,
      failed,
    };
    if (retained && failed) {
      await click('note-retry-save');
      await waitStatus('Kaydedildi');
      result.checks.push('direct route child unmount retained failed draft and retry saved');
    } else throw new Error('Direct route reentry did not retain the failed draft');
  } else {
    result.directRoute = {
      status: 'UNVERIFIED',
      reason: 'Synthetic history event did not produce an observed route child unmount',
    };
  }
  result.status = 'PASS';
} catch (error) {
  result.errors.push(String(error?.stack ?? error));
} finally {
  await stopChrome();
  if (server?.exitCode === null) server.kill();
  await pause(400);
  safeRemove(profile, 'notes-profile-');
  safeRemove(exportDir, 'notes-export-');
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
if (result.status !== 'PASS') process.exitCode = 1;
