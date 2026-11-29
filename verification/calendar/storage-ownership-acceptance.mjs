// Drives the real exported app in a disposable Chrome profile; never reads browser storage.
import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9250);
const base = `http://127.0.0.1:${process.env.PLANORA_WEB_PORT || 47184}/`;
const mode = process.argv[2] || 'primary';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  return {
    socket,
    command(method, params = {}) {
      return new Promise((resolve) => {
        const next = ++id;
        pending.set(next, resolve);
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}

async function evaluate(client, expression) {
  const reply = await client.command('Runtime.evaluate', { expression, returnByValue: true });
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}

async function observe(client) {
  return evaluate(
    client,
    `({waiting:document.body?.innerText?.includes('This tab is waiting to protect your data.')??false,
      unavailable:document.body?.innerText?.includes('Planora storage is unavailable.')??false,
      storageFailure:document.body?.innerText?.includes('Planora storage could not be opened.')??false,
      app:!!document.querySelector('[data-testid="nav-settings"]'),
      settingsOptions:!!document.querySelector('[data-testid="design-digital-workspace"]'),
      selected:document.body?.innerText?.includes('WORKSPACE / SETTINGS')??false,
      designError:document.body?.innerText?.includes('Could not save your design preference.')??false,
      workerCount:window.__b1cWorkers??null})`,
  );
}

async function until(client, predicate, label) {
  let value;
  for (let i = 0; i < 100; i += 1) {
    value = await observe(client);
    if (predicate(value)) return value;
    await pause(100);
  }
  throw new Error(`${label}: ${JSON.stringify(value)}`);
}

async function page(target) {
  const client = await connect(target.webSocketDebuggerUrl);
  await client.command('Runtime.enable');
  await client.command('Page.enable');
  return client;
}

async function newPage(injection = '') {
  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const client = await page(target);
  await client.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__b1cWorkers=0;
      const OriginalWorker=window.Worker;
      window.Worker=class extends OriginalWorker {
        constructor(...args){window.__b1cWorkers+=1;super(...args);}
      };
      ${injection}`,
  });
  await client.command('Page.navigate', { url: base });
  return { target, client };
}

async function closeTab(target) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await connect(version.webSocketDebuggerUrl);
  await browser.command('Target.closeTarget', { targetId: target.id });
  browser.socket.close();
}

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
let ownerTarget = list.find(
  (item) =>
    item.type === 'page' && item.url === (mode === 'storage-failure' ? 'about:blank' : base),
);
if (!ownerTarget) throw new Error('initial app tab unavailable');
let owner = await page(ownerTarget);
const evidence = { mode };

if (mode === 'storage-failure') {
  await owner.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.Worker=class { constructor(){throw new Error('synthetic worker failure');} };`,
  });
  await owner.command('Page.navigate', { url: base });
}

if (mode === 'primary') {
  evidence.oneTab = await until(owner, (state) => state.app, 'single tab startup');
  await evaluate(owner, `document.querySelector('[data-testid="nav-settings"]').click()`);
  await until(owner, (state) => state.settingsOptions, 'settings route');
  await evaluate(
    owner,
    `document.querySelector('[data-testid="design-digital-workspace"]').click()`,
  );
  evidence.designSelected = await until(owner, (state) => state.selected, 'design selection');

  const waiter = await newPage();
  evidence.waiting = await until(waiter.client, (state) => state.waiting, 'second tab waiting');
  if (evidence.waiting.workerCount !== 0 || evidence.waiting.app) {
    throw new Error(`waiting tab opened SQLite: ${JSON.stringify(evidence.waiting)}`);
  }
  await closeTab(ownerTarget);
  owner.socket.close();
  owner = waiter.client;
  ownerTarget = waiter.target;
  evidence.handoff = await until(owner, (state) => state.app, 'ownership handoff');
  await evaluate(owner, `document.querySelector('[data-testid="nav-settings"]').click()`);
  evidence.handoffDesign = await until(
    owner,
    (state) => state.selected,
    'handoff design persistence',
  );

  await owner.command('Page.reload', { ignoreCache: true });
  await until(owner, (state) => state.app, 'reload');
  await evaluate(owner, `document.querySelector('[data-testid="nav-settings"]').click()`);
  evidence.reloadDesign = await until(
    owner,
    (state) => state.selected,
    'reload design persistence',
  );

  for (let cycle = 1; cycle <= 5; cycle += 1) {
    const next = await newPage();
    const waiting = await until(next.client, (state) => state.waiting, `cycle ${cycle} waiting`);
    if (waiting.workerCount !== 0 || waiting.app) throw new Error(`cycle ${cycle} opened SQLite`);
    await closeTab(ownerTarget);
    owner.socket.close();
    owner = next.client;
    ownerTarget = next.target;
    const acquired = await until(owner, (state) => state.app, `cycle ${cycle} handoff`);
    evidence[`cycle${cycle}`] = { waiting, acquired };
  }

  const unavailable = await newPage(
    `Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});`,
  );
  evidence.unavailable = await until(
    unavailable.client,
    (state) => state.unavailable,
    'Web Locks unavailable',
  );
  if (evidence.unavailable.workerCount !== 0 || evidence.unavailable.app) {
    throw new Error('unsupported Web Locks opened SQLite');
  }
  await closeTab(unavailable.target);
  unavailable.client.socket.close();

  const rejected = await newPage(
    `Object.defineProperty(navigator,'locks',{configurable:true,value:{request:()=>Promise.reject(new Error('synthetic lock rejection'))}});`,
  );
  evidence.rejected = await until(rejected.client, (state) => state.unavailable, 'lock rejection');
  if (evidence.rejected.workerCount !== 0 || evidence.rejected.app) {
    throw new Error('rejected lock opened SQLite');
  }
  await closeTab(rejected.target);
  rejected.client.socket.close();
} else if (mode === 'restart' || mode === 'offline') {
  if (mode === 'offline') {
    await owner.command('Network.enable');
    await owner.command('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await owner.command('Page.reload', { ignoreCache: false });
  }
  await until(owner, (state) => state.app, `${mode} startup`);
  await evaluate(owner, `document.querySelector('[data-testid="nav-settings"]').click()`);
  evidence.selected = await until(owner, (state) => state.selected, `${mode} Settings persistence`);
} else if (mode === 'storage-failure') {
  evidence.failure = await until(
    owner,
    (state) => state.storageFailure,
    'synthetic worker failure',
  );
  if (evidence.failure.app) throw new Error('storage failure exposed app');
} else {
  throw new Error(`unknown mode: ${mode}`);
}

console.log(JSON.stringify({ result: 'PASS', ...evidence }));
owner.socket.close();
