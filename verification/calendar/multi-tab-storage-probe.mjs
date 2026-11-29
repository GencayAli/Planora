// Drives two actual temporary Planora route tabs with disposable Chrome CDP.
import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9243);
const action = process.argv[2] || 'release';
const base = 'http://127.0.0.1:47184/storage-verification';
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let nextId = 0;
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
      const id = ++nextId;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function evaluate(client, expression) {
  const reply = await client.command('Runtime.evaluate', { expression, returnByValue: true });
  return reply.result?.result?.value;
}
async function state(client) {
  return evaluate(
    client,
    "({lock:window.__b1bState??null,gate:document.querySelector('[data-testid=ownership-state]')?.textContent??null,dom:document.querySelector('[data-testid=storage-probe-result]')?.textContent??null})",
  );
}
async function until(client, predicate, limit = 60) {
  let value;
  for (let i = 0; i < limit; i += 1) {
    value = await state(client);
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return value;
}
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ownerTarget = list.find(
  (item) => item.type === 'page' && item.url.includes('mode=tab-owner'),
);
if (!ownerTarget) throw new Error('owner tab unavailable');
const owner = await connect(ownerTarget.webSocketDebuggerUrl);
await owner.command('Runtime.enable');
const ownerHolding = await until(owner, (value) =>
  ['holding', 'error'].includes(value?.lock?.status),
);
if (ownerHolding?.lock?.status !== 'holding') {
  console.log(JSON.stringify({ result: 'FAIL', phase: 'owner', ownerHolding }));
  owner.socket.close();
  process.exit(0);
}
const waiterTarget = await (
  await fetch(
    `http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${base}?mode=tab-waiter`)}`,
    {
      method: 'PUT',
    },
  )
).json();
const waiter = await connect(waiterTarget.webSocketDebuggerUrl);
await waiter.command('Runtime.enable');
const waiterBefore = await until(
  waiter,
  (value) =>
    value?.gate === 'waiting' ||
    value?.lock?.status === 'waiting' ||
    value?.lock?.status === 'error',
);
if (action === 'close') {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await connect(version.webSocketDebuggerUrl);
  await browser.command('Target.closeTarget', { targetId: ownerTarget.id });
  browser.socket.close();
} else {
  await evaluate(owner, 'window.__b1bRelease();true');
}
const waiterAfter = await until(
  waiter,
  (value) =>
    ['released', 'error'].includes(value?.lock?.status) ||
    ['PASS', 'FAIL'].includes(JSON.parse(value?.dom || '{}').result),
);
let ownerAfter = null;
if (action !== 'close') ownerAfter = await state(owner);
console.log(JSON.stringify({ action, ownerHolding, waiterBefore, ownerAfter, waiterAfter }));
owner.socket.close();
waiter.socket.close();
